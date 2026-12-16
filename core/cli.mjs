#!/usr/bin/env node
/**
 * WebsiteGPS core/cli.mjs
 * Zero-dependency CLI supporting 5 typed error codes and subcommands:
 *   list | match | inspect | heal-apply | compile | promote | validate | doctor | stats | env-check
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ERROR_CODES, EXIT_CODES, WebsiteGPSError, createSuccessEnvelope, normalizeError } from './errors.mjs';
import { discoverAllSites, matchUrl } from './matcher.mjs';
import { applyHealEvent, exportWorkspaceOverlays, getDefaultWorkspaceDir, isProtectedSkillPath } from './healer.mjs';
import { compileTrajectory, promoteDraftToVerified } from './compiler.mjs';
import { compileRegistry, validateSites } from './validator.mjs';
import { formatReceipt, readLedger, recordRun, summarizeStats } from './stats.mjs';
import { ENV_PROBE_PATH, evaluateEnvSignals, formatEnvReport, getEnvProbeScript } from './env_guard.mjs';
import { getRadarPath, getRadarSource, getRadarStats, hasDomHints } from './radar_loader.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const BOOLEAN_FLAGS = new Set([
  'compact',
  'full',
  'include-fingerprints',
  'selectors',
  'guide-only',
  'pretty',
  'write-registry',
  'in-place',
  'promoted-only',
  'read-only',
  'print-probe',
  'print',
  'minify',
  'path',
  'raw',
  'receipt',
  'report',
  'strict',
  'fail-on-block',
]);

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq >= 0) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (!BOOLEAN_FLAGS.has(key) && next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { command: positionals[0] || '', args: positionals.slice(1), flags };
}

function optionalStringFlag(flags, key) {
  if (flags[key] === undefined) return undefined;
  if (typeof flags[key] !== 'string' || !flags[key].trim()) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Flag --${key} requires a non-empty string value`);
  }
  return flags[key];
}

function requiredStringFlag(flags, key, usage) {
  const v = flags[key];
  if (typeof v !== 'string' || !v.trim()) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, usage || `Flag --${key} requires a non-empty string value`);
  }
  return v;
}

function paginateAndTruncate(items, flags) {
  const total = items.length;
  const offset = Math.max(0, parseInt(flags.offset || '0', 10) || 0);
  const explicitLimit = flags.limit !== undefined ? parseInt(flags.limit, 10) : null;
  const effectiveLimit = explicitLimit !== null && !Number.isNaN(explicitLimit) ? Math.max(1, explicitLimit) : null;

  let sliced = items.slice(offset);
  let truncatedNote = null;

  if (effectiveLimit !== null) {
    if (sliced.length > effectiveLimit) {
      const hidden = sliced.length - effectiveLimit;
      sliced = sliced.slice(0, effectiveLimit);
      truncatedNote = `... ${hidden} more (use --offset=${offset + effectiveLimit} --limit=${effectiveLimit})`;
    }
  } else if (sliced.length > 10) {
    // 3-tier progressive disclosure default large-list cap (>10 truncated to 5 + "... N more")
    const hidden = sliced.length - 5;
    sliced = sliced.slice(0, 5);
    truncatedNote = `... ${hidden} more (pass --limit=${total} to view all)`;
  }

  return { total, offset, returned: sliced.length, items: sliced, truncated_note: truncatedNote };
}

function loadOrBuildRegistry(sitesDir) {
  const regPath = path.join(sitesDir, 'registry.json');
  if (fs.existsSync(regPath)) {
    try {
      return JSON.parse(fs.readFileSync(regPath, 'utf8'));
    } catch {
      // Rebuild dynamically
    }
  }
  const discovered = discoverAllSites(sitesDir);
  const records = discovered.map(({ dir, site }) => {
    const capDetails = [];
    for (const c of site.capabilities || []) {
      const cp = path.join(dir, c.path);
      if (fs.existsSync(cp)) {
        try {
          capDetails.push(JSON.parse(fs.readFileSync(cp, 'utf8')));
        } catch {}
      }
    }
    return { dir, site, capDetails };
  });
  return compileRegistry(records);
}

function isInsideDir(baseDir, candidatePath) {
  const base = path.resolve(baseDir);
  const resolved = path.resolve(candidatePath);
  const rel = path.relative(base, resolved);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function checkWorkspaceWritable(workspaceDir) {
  const abs = path.resolve(workspaceDir);
  try {
    const lstat = fs.lstatSync(abs);
    if (lstat.isSymbolicLink()) {
      const targetStat = fs.statSync(abs); // throws if broken symlink
      if (!targetStat.isDirectory()) return false;
      fs.accessSync(abs, fs.constants.W_OK);
      return true;
    }
    if (!lstat.isDirectory()) return false; // regular file, not a directory
    fs.accessSync(abs, fs.constants.W_OK);
    return true;
  } catch (err) {
    if (!err || err.code !== 'ENOENT') return false;
  }
  // Walk up to nearest existing ancestor; must exist and be a writable directory
  let cur = path.dirname(abs);
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) return false; // non-existent drive/root
    cur = parent;
  }
  try {
    if (!fs.statSync(cur).isDirectory()) return false;
    fs.accessSync(cur, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function cmdList(flags) {
  const sitesDir = path.resolve(optionalStringFlag(flags, 'sites-dir') || path.join(REPO_ROOT, 'sites'));
  const reg = loadOrBuildRegistry(sitesDir);

  if (flags.site && flags.subapp) {
    const siteId = `${flags.site}/${flags.subapp}`;
    const caps = reg.tiers.capabilities.filter((c) => c.site_id === siteId);
    if (!caps.length) {
      throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `No capabilities found for ${siteId}`);
    }
    return createSuccessEnvelope({ tier: 'capabilities', site_id: siteId, ...paginateAndTruncate(caps, flags) });
  }

  if (flags.site) {
    const subs = reg.tiers.subapps.filter((s) => s.root_domain === flags.site || s.id === flags.site);
    if (!subs.length) {
      throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `No site or subapps found for "${flags.site}"`);
    }
    // Single-app flat site -> jump directly to its capabilities
    if (subs.length === 1 && !subs[0].subapp) {
      const caps = reg.tiers.capabilities.filter((c) => c.site_id === subs[0].id);
      return createSuccessEnvelope({ tier: 'capabilities', site_id: subs[0].id, ...paginateAndTruncate(caps, flags) });
    }
    return createSuccessEnvelope({ tier: 'subapps', root_domain: flags.site, ...paginateAndTruncate(subs, flags) });
  }

  const sites = reg.tiers.sites;
  return createSuccessEnvelope({
    tier: 'sites',
    summary: reg.summary,
    ...paginateAndTruncate(sites, flags),
  });
}

const MATCH_USAGE =
  'websitegps match <url> [--selectors] [--slots <a,b>] [--full] [--include-fingerprints] [--compact] [--pretty]';

const SELECTOR_DROP_KEYS = new Set([
  'description',
  'fingerprint',
  'verify_count',
  'rejected',
  'probation',
]);

function slimLocatorSpecForSelectors(def) {
  if (!def || typeof def !== 'object') return def;
  const out = {};
  for (const [k, v] of Object.entries(def)) {
    if (SELECTOR_DROP_KEYS.has(k)) continue;
    if (k === 'status' && v === 'verified') continue;
    out[k] = v;
  }
  if (def.fingerprint) {
    out.has_fingerprint = true;
  }
  return out;
}

function transformLocatorsMap(locators, mode, slotSet, foundSlots) {
  if (!locators || typeof locators !== 'object') return locators;
  const out = {};
  for (const [k, def] of Object.entries(locators)) {
    if (slotSet && !slotSet.has(k)) continue;
    if (foundSlots) foundSlots.add(k);
    if (mode === 'include-fingerprints') {
      out[k] = def;
    } else if (mode === 'full') {
      if (!def || typeof def !== 'object') {
        out[k] = def;
      } else {
        const { fingerprint, ...rest } = def;
        out[k] = fingerprint ? { ...rest, has_fingerprint: true } : rest;
      }
    } else {
      out[k] = slimLocatorSpecForSelectors(def);
    }
  }
  return out;
}

function parseSlotsFlag(flags) {
  const raw = optionalStringFlag(flags, 'slots');
  if (raw === undefined) return null;
  const slots = Array.from(
    new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  if (slots.length === 0) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Flag --slots requires at least one non-empty slot name');
  }
  return slots;
}

const DIRECT_NON_UI_STRATEGIES = new Set([
  'webmcp_native',
  'page_state',
  'page_fetch',
  'page_bridge',
]);

function hasNonEmptyConstraints(constraints) {
  if (!constraints || typeof constraints !== 'object') return false;
  if (Array.isArray(constraints)) return constraints.length > 0;
  return Object.keys(constraints).length > 0;
}

function resolveMatchedSiteDir(res, sitesDir) {
  if (res?.site?.dir && typeof res.site.dir === 'string') {
    return res.site.dir;
  }
  if (sitesDir && res?.site?.id) {
    const parts = String(res.site.id).split('/').filter(Boolean);
    if (parts.length > 0) {
      return path.join(sitesDir, ...parts);
    }
  }
  return null;
}

function computeRouteHint(res, sitesDir) {
  const siteDir = resolveMatchedSiteDir(res, sitesDir);
  const directSet = new Set();
  let hasConstraints = false;

  for (const c of res?.capabilities || []) {
    if (!c || !c.id) continue;
    let hasRunner = false;
    let hasDirectStrategy = false;

    if (siteDir && typeof c.path === 'string' && c.path.trim()) {
      const capPath = path.join(siteDir, c.path);
      if (isInsideDir(siteDir, capPath)) {
        const capDir = path.dirname(capPath);
        try {
          const runnerPath = path.join(capDir, 'runner.js');
          if (fs.existsSync(runnerPath) && fs.statSync(runnerPath).isFile()) {
            hasRunner = true;
          }
        } catch {
          // Ignore missing/unreadable runner file
        }
        try {
          if (fs.existsSync(capPath) && fs.statSync(capPath).isFile()) {
            const capObj = JSON.parse(fs.readFileSync(capPath, 'utf8'));
            if (Array.isArray(capObj?.strategies)) {
              hasDirectStrategy = capObj.strategies.some(
                (s) => s && typeof s.type === 'string' && DIRECT_NON_UI_STRATEGIES.has(s.type)
              );
            }
            if (hasNonEmptyConstraints(capObj?.constraints)) {
              hasConstraints = true;
            }
          }
        } catch {
          // Ignore missing/unreadable capability JSON
        }
      }
    }

    if (hasRunner || hasDirectStrategy) {
      directSet.add(c.id);
    }
  }

  const direct_capabilities = Array.from(directSet);
  if (direct_capabilities.length > 0) {
    return {
      strategy: 'direct_fast_path',
      read_guide: false,
      direct_capabilities,
      reason: 'Direct non-UI strategy or runner.js available; execute directly (~0 DOM tokens) before falling back to UI.',
    };
  }

  let locatorCount = 0;
  if (res?.page?.locators && typeof res.page.locators === 'object') {
    locatorCount += Object.keys(res.page.locators).length;
  }
  if (res?.page?.modes && typeof res.page.modes === 'object') {
    for (const m of Object.values(res.page.modes)) {
      if (m && typeof m === 'object' && m.locators && typeof m.locators === 'object') {
        locatorCount += Object.keys(m.locators).length;
      }
    }
  }
  if (res?.page?.overlays && typeof res.page.overlays === 'object') {
    for (const o of Object.values(res.page.overlays)) {
      if (o && typeof o === 'object' && o.locators && typeof o.locators === 'object') {
        locatorCount += Object.keys(o.locators).length;
      }
    }
  }

  const hasRootHint = Boolean(res?.page?.root_hint);
  const hasOverlays = Boolean(
    res?.page?.overlays && typeof res.page.overlays === 'object' && Object.keys(res.page.overlays).length > 0
  );
  const hasModes = Boolean(
    res?.page?.modes && typeof res.page.modes === 'object' && Object.keys(res.page.modes).length > 0
  );

  if (hasRootHint || hasOverlays || hasModes || hasConstraints || locatorCount >= 8) {
    return {
      strategy: 'guided_ui',
      read_guide: true,
      reason: 'Complex multi-step or encapsulated DOM surface; inspect capability GUIDE.md first to avoid multi-round snapshot/retry snowballing.',
    };
  }

  return {
    strategy: 'light_radar',
    read_guide: false,
    reason: 'Simple page surface; skip heavy prior docs and use dom_radar.js snapshot({ maxTokens: 800, interactiveOnly: true }) + { withDiff: true }.',
  };
}

function slimSiteForCli(site) {
  if (!site) return null;
  return {
    id: site.id,
    status: site.status,
    ...(site.locale_region ? { locale_region: site.locale_region } : {}),
    ...(hasDomHints(site.dom_hints) ? { dom_hints: site.dom_hints } : {}),
    dir: site.dir,
  };
}

function slimMatchForCli(res, flags, sitesDir, requestedSlots = null) {
  if (!res) return res;
  const route_hint = computeRouteHint(res, sitesDir);
  const slots = requestedSlots !== null ? requestedSlots : parseSlotsFlag(flags);
  if (!res.page) {
    return { ...res, route_hint, ...(slots && slots.length > 0 ? { missing_slots: slots } : {}) };
  }
  const includeFp = flags['include-fingerprints'] === true || flags['include-fingerprints'] === 'true';
  const full = flags.full === true || flags.full === 'true';
  const selectors = flags.selectors === true || flags.selectors === 'true';

  // Precedence: --include-fingerprints > --full > --selectors > compact (default)
  // Providing --slots without --full or --include-fingerprints implies --selectors.
  const mode = includeFp
    ? 'include-fingerprints'
    : full
      ? 'full'
      : selectors || (slots && slots.length > 0)
        ? 'selectors'
        : 'compact';

  if (mode === 'compact') {
    const locNames = Object.keys(res.page.locators || {});
    const modeLocNames = {};
    if (res.page.modes && typeof res.page.modes === 'object') {
      for (const [mKey, mVal] of Object.entries(res.page.modes)) {
        if (mVal && mVal.locators) modeLocNames[mKey] = Object.keys(mVal.locators);
      }
    }
    return {
      matched: res.matched,
      site: slimSiteForCli(res.site),
      locale: res.locale,
      route_hint,
      page: {
        id: res.page.id,
        kind: res.page.kind,
        root_hint: res.page.root_hint || null,
        params: res.page.params || {},
        overlayApplied: Boolean(res.page.overlayApplied),
        locator_names: locNames,
        ...(Object.keys(modeLocNames).length ? { mode_locators: modeLocNames } : {}),
      },
      capabilities: (res.capabilities || []).map((c) => ({
        id: c.id,
        status: c.status,
        path: c.path,
      })),
    };
  }

  if (mode === 'include-fingerprints' && !slots) {
    return { ...res, route_hint };
  }

  const slotSet = slots ? new Set(slots) : null;
  const foundSlots = slotSet ? new Set() : null;

  const page = { ...res.page };
  if (page.locators && typeof page.locators === 'object') {
    page.locators = transformLocatorsMap(page.locators, mode, slotSet, foundSlots);
  }
  if (page.modes && typeof page.modes === 'object') {
    const modes = {};
    for (const [mk, mv] of Object.entries(page.modes)) {
      if (!mv || typeof mv !== 'object') {
        if (!slotSet) modes[mk] = mv;
        continue;
      }
      const nextLocs = mv.locators ? transformLocatorsMap(mv.locators, mode, slotSet, foundSlots) : mv.locators;
      if (slotSet && (!nextLocs || Object.keys(nextLocs).length === 0)) {
        continue;
      }
      if (mode === 'selectors') {
        const { description: _desc, ...restMode } = mv;
        modes[mk] = mv.locators ? { ...restMode, locators: nextLocs } : restMode;
      } else {
        modes[mk] = mv.locators ? { ...mv, locators: nextLocs } : mv;
      }
    }
    page.modes = modes;
  }
  if (page.overlays && typeof page.overlays === 'object') {
    const overlays = {};
    for (const [ok, ov] of Object.entries(page.overlays)) {
      if (!ov || typeof ov !== 'object') {
        if (!slotSet) overlays[ok] = ov;
        continue;
      }
      const nextLocs = ov.locators ? transformLocatorsMap(ov.locators, mode, slotSet, foundSlots) : ov.locators;
      if (slotSet && (!nextLocs || Object.keys(nextLocs).length === 0)) {
        continue;
      }
      if (mode === 'selectors') {
        const { description: _desc, ...restOv } = ov;
        if (restOv.detect_locator && typeof restOv.detect_locator === 'object') {
          restOv.detect_locator = slimLocatorSpecForSelectors(restOv.detect_locator);
        }
        overlays[ok] = ov.locators ? { ...restOv, locators: nextLocs } : restOv;
      } else {
        overlays[ok] = ov.locators ? { ...ov, locators: nextLocs } : ov;
      }
    }
    page.overlays = overlays;
  }
  if (slotSet) {
    const missing = slots.filter((s) => !foundSlots.has(s));
    if (missing.length > 0) {
      page.missing_slots = missing;
    }
  }
  if (mode === 'selectors') {
    const slimPage = {
      id: page.id,
      kind: page.kind,
      ...(page.root_hint ? { root_hint: page.root_hint } : {}),
      params: page.params || {},
      overlayApplied: Boolean(page.overlayApplied),
      locators: page.locators || {},
      ...(page.modes && Object.keys(page.modes).length ? { modes: page.modes } : {}),
      ...(page.overlays && Object.keys(page.overlays).length ? { overlays: page.overlays } : {}),
      ...(page.missing_slots ? { missing_slots: page.missing_slots } : {}),
    };
    return {
      matched: res.matched,
      site: slimSiteForCli(res.site),
      locale: res.locale,
      route_hint,
      page: slimPage,
      capabilities: (res.capabilities || []).map((c) => ({
        id: c.id,
        status: c.status,
        path: c.path,
      })),
    };
  }
  return { ...res, route_hint, page };
}

function cmdMatch(args, flags) {
  const url = args[0];
  if (!url) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Usage: ${MATCH_USAGE}`);
  }
  const requestedSlots = parseSlotsFlag(flags);
  const sitesDir = path.resolve(optionalStringFlag(flags, 'sites-dir') || path.join(REPO_ROOT, 'sites'));
  const wsFlag = optionalStringFlag(flags, 'workspace');
  const workspaceDir = wsFlag ? path.resolve(wsFlag) : getDefaultWorkspaceDir();

  const res = matchUrl(url, { sitesDir, workspaceDir });
  if (res.error === 'INVALID_URL') {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, res.message);
  }
  if (res.authRedirect) {
    const authMessage = res.redirectPath
      ? `URL landed on auth redirect path (${res.redirectHost || ''}${res.redirectPath})`
      : `URL landed on auth redirect host (${res.redirectHost || url})`;
    throw new WebsiteGPSError(
      ERROR_CODES.AUTH_REQUIRED,
      authMessage,
      {
        hint: 'Please log in through your browser session before running capabilities.',
        details: res,
      }
    );
  }
  if (!res.matched) {
    throw new WebsiteGPSError(
      ERROR_CODES.EMPTY_RESULT,
      `No WebsiteGPS map matched URL: ${url}`,
      {
        hint: 'Use light_radar directly: inject core/dom_radar.js and call snapshot({ maxTokens: 800, interactiveOnly: true }) + { withDiff: true }.',
        details: res,
      }
    );
  }
  return createSuccessEnvelope(slimMatchForCli(res, flags, sitesDir, requestedSlots), {
    match_level: res.page ? 'exact' : 'stable',
  });
}

function cmdInspect(args, flags) {
  const target = args[0];
  if (!target) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Usage: websitegps inspect <site[/subapp][/capability]>');
  }
  const sitesDir = path.resolve(optionalStringFlag(flags, 'sites-dir') || path.join(REPO_ROOT, 'sites'));
  const all = discoverAllSites(sitesDir);
  const parts = target.split('/').filter(Boolean);

  // Try matching longest site.id prefix
  let foundSite = null;
  let capId = null;

  if (parts.length >= 2) {
    const two = `${parts[0]}/${parts[1]}`;
    foundSite = all.find((s) => s.site.id === two) || null;
    if (foundSite) {
      capId = parts[2] || null;
    }
  }
  if (!foundSite) {
    foundSite = all.find((s) => s.site.id === parts[0]) || null;
    if (foundSite) {
      capId = parts[1] || null;
    }
  }

  if (!foundSite) {
    throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Site not found: ${target}`);
  }

  const guideOnly = isTrueFlag(flags, 'guide-only');
  const raw = isTrueFlag(flags, 'raw');
  if (raw && !guideOnly) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, '--raw on inspect requires --guide-only');
  }
  if (!capId) {
    if (guideOnly) {
      throw new WebsiteGPSError(
        ERROR_CODES.ARGUMENT_ERROR,
        '--guide-only requires a capability target: websitegps inspect <site[/subapp]/capability> --guide-only [--raw]'
      );
    }
    return createSuccessEnvelope({ kind: 'site', site: foundSite.site });
  }

  const capMeta = (foundSite.site.capabilities || []).find((c) => c.id === capId);
  if (!capMeta) {
    throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Capability "${capId}" not found under ${foundSite.site.id}`);
  }

  const capPath = path.join(foundSite.dir, capMeta.path);
  const capObj = JSON.parse(fs.readFileSync(capPath, 'utf8'));
  const capDir = path.dirname(capPath);
  const guideRel = typeof capObj.guide === 'string' && capObj.guide.trim() ? capObj.guide : 'GUIDE.md';
  const guidePath = path.join(capDir, guideRel);
  const guide =
    isInsideDir(capDir, guidePath) && fs.existsSync(guidePath) && fs.statSync(guidePath).isFile()
      ? fs.readFileSync(guidePath, 'utf8')
      : null;

  if (guideOnly) {
    if (guide === null) {
      throw new WebsiteGPSError(
        ERROR_CODES.EMPTY_RESULT,
        `GUIDE.md not found for ${foundSite.site.id}/${capId}`
      );
    }
    return createSuccessEnvelope({
      kind: 'guide',
      site_id: foundSite.site.id,
      capability_id: capId,
      guide,
    });
  }
  const runners = Array.from(
    new Set(
      (capObj.strategies || [])
        .map((s) => (s && typeof s.runner === 'string' && s.runner.trim() ? s.runner.trim() : null))
        .filter(Boolean)
    )
  ).map((rel) => {
    const resolved = path.join(capDir, rel);
    const safe = isInsideDir(capDir, resolved);
    return {
      file: rel,
      exists: safe && fs.existsSync(resolved) && fs.statSync(resolved).isFile(),
    };
  });

  return createSuccessEnvelope({
    kind: 'capability',
    site_id: foundSite.site.id,
    capability: capObj,
    guide,
    runners,
  });
}

function cmdHealApply(flags) {
  const inputPath = requiredStringFlag(flags, 'input', 'Usage: websitegps heal-apply --input <event.json|->');

  let raw;
  try {
    raw = inputPath === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(inputPath), 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Heal input file not found: ${inputPath}`);
    }
    throw new WebsiteGPSError(ERROR_CODES.EVAL_ERROR, `Failed to read heal input: ${err.message}`, {
      body_head: String(err.message).slice(0, 240),
    });
  }

  let event;
  try {
    event = JSON.parse(raw);
  } catch (err) {
    throw new WebsiteGPSError(ERROR_CODES.EVAL_ERROR, `Invalid JSON in heal input: ${err.message}`, {
      body_head: raw.slice(0, 240),
    });
  }

  const sitesDir = path.resolve(optionalStringFlag(flags, 'sites-dir') || path.join(REPO_ROOT, 'sites'));
  const wsFlag = optionalStringFlag(flags, 'workspace');
  const workspaceDir = wsFlag ? path.resolve(wsFlag) : getDefaultWorkspaceDir();
  const inPlace = flags['in-place'] === true || flags['in-place'] === 'true';

  const result = applyHealEvent(event, { sitesDir, workspaceDir, inPlace });
  return createSuccessEnvelope(result);
}

function cmdValidate(flags) {
  const sitesDir = path.resolve(optionalStringFlag(flags, 'sites-dir') || path.join(REPO_ROOT, 'sites'));
  const allowRemovals = flags['allow-removals'] !== undefined ? parseInt(flags['allow-removals'], 10) : 0;
  if (Number.isNaN(allowRemovals) || allowRemovals < 0) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, '--allow-removals must be a non-negative integer');
  }
  const writeRegistry = flags['write-registry'] === true || flags['write-registry'] === 'true';
  const regOutFlag = optionalStringFlag(flags, 'registry-out');
  const registryPath = regOutFlag ? path.resolve(regOutFlag) : path.join(sitesDir, 'registry.json');

  const res = validateSites({
    repoRoot: REPO_ROOT,
    sitesDir,
    allowRemovals,
    writeRegistry,
    registryPath,
  });

  if (res.securityViolations.length > 0) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Validation blocked due to ${res.securityViolations.length} security/privacy violation(s)`,
      { details: res }
    );
  }
  if (!res.ok) {
    throw new WebsiteGPSError(
      ERROR_CODES.ARGUMENT_ERROR,
      `Validation failed with ${res.errors.length} error(s)`,
      { details: res }
    );
  }

  return createSuccessEnvelope({
    checkedFiles: res.checkedFiles,
    sitesCount: res.sitesCount,
    warningsCount: res.warnings.length,
    warnings: res.warnings,
    summary: res.registry.summary,
  });
}

function cmdStats(flags) {
  const wsFlag = optionalStringFlag(flags, 'workspace');
  const workspaceDir = wsFlag ? path.resolve(wsFlag) : getDefaultWorkspaceDir();
  if (flags.record !== undefined) {
    const recStr = requiredStringFlag(flags, 'record', '--record requires a JSON payload');
    let payload;
    try {
      payload = JSON.parse(recStr);
    } catch (err) {
      throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Invalid --record JSON: ${err.message}`);
    }
    const recorded = recordRun(payload, { workspaceDir });
    return createSuccessEnvelope(recorded);
  }

  const sinceRaw = optionalStringFlag(flags, 'since');
  let sinceDays;
  if (sinceRaw !== undefined) {
    sinceDays = Number(sinceRaw);
    if (!Number.isFinite(sinceDays) || sinceDays <= 0) {
      throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, '--since must be a positive number of days');
    }
  }
  const siteFilter = optionalStringFlag(flags, 'site');
  let rows = readLedger({ workspaceDir, sinceDays });
  if (siteFilter) {
    const norm = siteFilter.trim().replace(/^\/+|\/+$/g, '');
    rows = rows.filter((r) => {
      const siteKey = r.subapp ? `${r.site}/${r.subapp}` : String(r.site || '');
      return siteKey === norm || r.site === norm || siteKey.startsWith(`${norm}/`);
    });
  }
  const summary = summarizeStats(rows);
  return createSuccessEnvelope({
    ...(siteFilter ? { filter_site: siteFilter } : {}),
    ...(sinceDays !== undefined ? { filter_since_days: sinceDays } : {}),
    summary,
    receipt: formatReceipt(summary),
  });
}

function cmdCompile(flags) {
  const tracePath = requiredStringFlag(
    flags,
    'trace',
    'Usage: websitegps compile --trace <file.jsonl> [--out-dir <dir>] [--workspace <dir>] [--cap-id <id>]'
  );
  const wsFlag = optionalStringFlag(flags, 'workspace');
  const workspaceDir = wsFlag ? path.resolve(wsFlag) : getDefaultWorkspaceDir();
  const outDirFlag = optionalStringFlag(flags, 'out-dir');
  let vars = {};
  const varsFlag = optionalStringFlag(flags, 'vars');
  if (varsFlag) {
    try {
      const parsed = JSON.parse(varsFlag);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('--vars must be a JSON object');
      }
      vars = parsed;
    } catch (err) {
      throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Invalid --vars JSON: ${err.message}`);
    }
  }
  const result = compileTrajectory(path.resolve(tracePath), {
    repoRoot: REPO_ROOT,
    workspaceDir,
    outDir: outDirFlag ? path.resolve(outDirFlag) : undefined,
    rootDomain: optionalStringFlag(flags, 'root-domain'),
    subapp: optionalStringFlag(flags, 'subapp'),
    capabilityId: optionalStringFlag(flags, 'cap-id') || optionalStringFlag(flags, 'capability'),
    title: optionalStringFlag(flags, 'title'),
    description: optionalStringFlag(flags, 'description'),
    readOnly: flags['read-only'] !== undefined ? flags['read-only'] === true || flags['read-only'] === 'true' : undefined,
    writeRegistry: flags['write-registry'] === true || flags['write-registry'] === 'true',
    vars,
  });
  return createSuccessEnvelope(result);
}

function cmdPromote(flags) {
  const usage =
    'Usage: websitegps promote --site <site_id> --capability <cap_id> --replay <replay.json|-> [--sites-dir <dir>] [--write-registry]';
  const siteId = requiredStringFlag(flags, 'site', usage);
  const capabilityId =
    flags.capability !== undefined
      ? requiredStringFlag(flags, 'capability', usage)
      : requiredStringFlag(flags, 'cap-id', usage);
  const replayPath = requiredStringFlag(flags, 'replay', usage);
  let raw;
  try {
    raw = replayPath === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(replayPath), 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Replay report file not found: ${replayPath}`);
    }
    throw new WebsiteGPSError(ERROR_CODES.EVAL_ERROR, `Failed to read replay report: ${err.message}`, {
      body_head: String(err.message).slice(0, 240),
    });
  }
  let replay;
  try {
    replay = JSON.parse(raw);
  } catch (err) {
    throw new WebsiteGPSError(ERROR_CODES.EVAL_ERROR, `Invalid JSON in replay report: ${err.message}`, {
      body_head: raw.slice(0, 240),
    });
  }
  const wsFlag = optionalStringFlag(flags, 'workspace');
  const workspaceDir = wsFlag ? path.resolve(wsFlag) : getDefaultWorkspaceDir();
  const sitesDirFlag = optionalStringFlag(flags, 'sites-dir');
  const result = promoteDraftToVerified({
    repoRoot: REPO_ROOT,
    sitesDir: sitesDirFlag ? path.resolve(sitesDirFlag) : undefined,
    workspaceDir,
    siteId,
    capabilityId,
    replay,
    writeRegistry: flags['write-registry'] === true || flags['write-registry'] === 'true',
  });
  return createSuccessEnvelope(result);
}

function cmdDoctor(flags) {
  const sitesDir = path.resolve(optionalStringFlag(flags, 'sites-dir') || path.join(REPO_ROOT, 'sites'));
  const wsFlag = optionalStringFlag(flags, 'workspace');
  const workspaceDir = wsFlag ? path.resolve(wsFlag) : getDefaultWorkspaceDir();

  const nodeMajor = parseInt(process.versions.node.split('.')[0], 10);
  const sitesDirExists = fs.existsSync(sitesDir) && fs.statSync(sitesDir).isDirectory();
  const radarPath = path.join(REPO_ROOT, 'core', 'dom_radar.js');
  const radarExists = fs.existsSync(radarPath) && fs.statSync(radarPath).isFile();
  const radarBytes = radarExists ? fs.statSync(radarPath).size : 0;

  const val = sitesDirExists
    ? validateSites({ repoRoot: REPO_ROOT, sitesDir })
    : { ok: false, errors: [{ file: sitesDir, message: `Sites directory not found: ${sitesDir}` }], securityViolations: [], warnings: [], sitesCount: 0, registry: null };

  const regPath = path.join(sitesDir, 'registry.json');
  let registryInSync = false;
  if (sitesDirExists && fs.existsSync(regPath) && val.registry) {
    try {
      const diskReg = JSON.parse(fs.readFileSync(regPath, 'utf8'));
      registryInSync =
        diskReg.v === val.registry.v &&
        JSON.stringify(diskReg.summary) === JSON.stringify(val.registry.summary) &&
        JSON.stringify(diskReg.tiers) === JSON.stringify(val.registry.tiers);
    } catch {
      registryInSync = false;
    }
  } else if (sitesDirExists && val.sitesCount === 0) {
    registryInSync = true;
  }

  const workspaceProtected = isProtectedSkillPath(workspaceDir);
  const workspaceWritableOk = !workspaceProtected && checkWorkspaceWritable(workspaceDir);
  const hashClassWarnings = (val.warnings || []).filter((w) => w && w.code === 'HASH_CLASS_WARNING').length;

  const radarStats = radarExists ? getRadarStats() : null;

  const checks = {
    node_version_ok: nodeMajor >= 20,
    node_version: process.versions.node,
    sites_dir_exists: sitesDirExists,
    dom_radar_ready: radarExists && radarBytes > 0,
    dom_radar_bytes: radarBytes,
    dom_radar_minified_bytes: radarStats ? radarStats.minified_bytes : 0,
    dom_radar_minify_savings_pct: radarStats ? radarStats.savings_pct : 0,
    schemas_and_sites_valid: val.ok,
    security_violations: val.securityViolations.length,
    hash_class_warnings: hashClassWarnings,
    registry_in_sync: registryInSync,
    workspace_dir: workspaceDir,
    workspace_protected: workspaceProtected,
    workspace_writable_ok: workspaceWritableOk,
    summary: val.registry ? val.registry.summary : null,
  };

  const failedChecks = [];
  if (!checks.node_version_ok) failedChecks.push(`node=${checks.node_version}`);
  if (!checks.sites_dir_exists) failedChecks.push(`missing_sites_dir=${sitesDir}`);
  if (!checks.dom_radar_ready) failedChecks.push('dom_radar_missing');
  if (!checks.schemas_and_sites_valid) failedChecks.push(`validation_errors=${val.errors.length}`);
  if (checks.security_violations > 0) failedChecks.push(`security_violations=${checks.security_violations}`);
  if (!checks.registry_in_sync) failedChecks.push('registry_out_of_sync');
  if (checks.workspace_protected) failedChecks.push('workspace_inside_protected_skill_dir');
  else if (!checks.workspace_writable_ok) failedChecks.push('workspace_not_writable');

  if (failedChecks.length > 0) {
    const firstMsg =
      (val.securityViolations[0] && val.securityViolations[0].message) ||
      (val.errors[0] && val.errors[0].message) ||
      failedChecks.join(', ');
    const isSecurity = checks.security_violations > 0 || checks.workspace_protected;
    throw new WebsiteGPSError(
      isSecurity ? ERROR_CODES.SECURITY_BLOCK : ERROR_CODES.EVAL_ERROR,
      `WebsiteGPS doctor detected ${failedChecks.length} health issue(s): ${failedChecks.join(', ')}`,
      {
        body_head: `${failedChecks.join('; ')} | ${firstMsg}`.slice(0, 240),
        hint: !checks.registry_in_sync
          ? 'Run "npm run validate:registry" to recompile sites/registry.json.'
          : isSecurity
            ? 'Move --workspace outside protected skill directories and resolve security violations.'
            : 'Inspect error.details.checks and run "npm run validate".',
        details: { checks, errors: val.errors, securityViolations: val.securityViolations },
      }
    );
  }

  return createSuccessEnvelope({ healthy: true, checks });
}

function cmdEnvCheck(flags) {
  if (flags['print-probe']) {
    const script = getEnvProbeScript();
    return createSuccessEnvelope({
      probe_path: ENV_PROBE_PATH,
      bytes: Buffer.byteLength(script, 'utf8'),
      script,
    });
  }

  let rawSignals = null;
  if (flags.signals !== undefined) {
    const sigPath = requiredStringFlag(flags, 'signals', 'Flag --signals requires a JSON file path');
    if (!fs.existsSync(sigPath)) {
      throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Signals file not found: ${sigPath}`);
    }
    try {
      rawSignals = JSON.parse(fs.readFileSync(sigPath, 'utf8'));
    } catch (err) {
      throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Invalid JSON in --signals file: ${err.message}`);
    }
  } else if (flags['signals-json'] !== undefined) {
    const sigStr = requiredStringFlag(flags, 'signals-json', 'Flag --signals-json requires a JSON string');
    try {
      rawSignals = JSON.parse(sigStr);
    } catch (err) {
      throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Invalid JSON in --signals-json: ${err.message}`);
    }
  } else {
    throw new WebsiteGPSError(
      ERROR_CODES.ARGUMENT_ERROR,
      'Usage: websitegps env-check --signals <file.json> [--site <domain>] [--region auto|cn|global] [--strict] [--fail-on-block] [--report] | --print-probe'
    );
  }

  const sitesDir = path.resolve(optionalStringFlag(flags, 'sites-dir') || path.join(REPO_ROOT, 'sites'));
  const region = optionalStringFlag(flags, 'region') || 'auto';
  const site = optionalStringFlag(flags, 'site') || '';
  const strict = Boolean(flags.strict);
  const registry = loadOrBuildRegistry(sitesDir);
  const evaluation = evaluateEnvSignals(rawSignals, { region, site, strict, registry });
  const report = formatEnvReport(evaluation);

  if (flags['fail-on-block'] && evaluation.blocked) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Environment risk guard blocked execution (status=${evaluation.status}, critical=${evaluation.counts.critical}, high=${evaluation.counts.high})`,
      {
        body_head: report.slice(0, 240),
        hint: 'Inspect findings and resolve automation/visibility risks before running on strict sites.',
        details: { ...evaluation, report },
      }
    );
  }

  return createSuccessEnvelope({ ...evaluation, report });
}

function isTrueFlag(flags, key) {
  return flags[key] === true || flags[key] === 'true';
}

function cmdHealExport(flags) {
  const sitesDir = path.resolve(optionalStringFlag(flags, 'sites-dir') || path.join(REPO_ROOT, 'sites'));
  const wsFlag = optionalStringFlag(flags, 'workspace');
  const workspaceDir = wsFlag ? path.resolve(wsFlag) : getDefaultWorkspaceDir();
  const siteId = optionalStringFlag(flags, 'site');
  const promotedOnly = isTrueFlag(flags, 'promoted-only');
  const result = exportWorkspaceOverlays({ workspaceDir, sitesDir, siteId, promotedOnly });
  return createSuccessEnvelope(result);
}

function cmdRadar(flags) {
  const minify = isTrueFlag(flags, 'minify');
  const printSource = isTrueFlag(flags, 'print');
  const pathOnly = isTrueFlag(flags, 'path');
  const raw = isTrueFlag(flags, 'raw');
  const siteTarget = optionalStringFlag(flags, 'site');
  const usage = 'Usage: websitegps radar [--path] [--print] [--minify] [--site <site_id>] [--raw] [--pretty]';

  if (pathOnly && printSource) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Cannot combine --path and --print. ${usage}`);
  }
  if (minify && !printSource) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `--minify requires --print. ${usage}`);
  }
  if (raw && !printSource && !pathOnly) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `--raw requires --print or --path. ${usage}`);
  }
  if (pathOnly) {
    return createSuccessEnvelope({ path: getRadarPath() });
  }
  let domHints = null;
  if (siteTarget) {
    const sitesDir = path.resolve(optionalStringFlag(flags, 'sites-dir') || path.join(REPO_ROOT, 'sites'));
    const reg = loadOrBuildRegistry(sitesDir);
    const entry = (reg?.tiers?.subapps || []).find((s) => s && (s.id === siteTarget || s.root_domain === siteTarget));
    if (!entry) {
      throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Site not found: ${siteTarget}`);
    }
    if (hasDomHints(entry.dom_hints)) {
      domHints = entry.dom_hints;
    }
  }
  const stats = getRadarStats();
  if (printSource) {
    const script = getRadarSource({ minify, domHints });
    return createSuccessEnvelope({
      path: stats.path,
      minified: minify,
      bytes: Buffer.byteLength(script, 'utf8'),
      sha256: domHints ? null : (minify ? stats.minified_sha256 : stats.raw_sha256),
      ...(siteTarget ? { site: siteTarget } : {}),
      ...(domHints ? { dom_hints: domHints } : {}),
      script,
    });
  }
  return createSuccessEnvelope({
    ...stats,
    ...(siteTarget ? { site: siteTarget } : {}),
    ...(domHints ? { dom_hints: domHints } : {}),
  });
}

export function runCli(argv) {
  const { command, args, flags } = parseArgs(argv);
  const pretty = flags.pretty === true || flags.pretty === 'true';
  const serialize = (envelope) => (pretty ? JSON.stringify(envelope, null, 2) : JSON.stringify(envelope));
  try {
    let envelope;
    switch (command) {
      case 'list':
        envelope = cmdList(flags);
        break;
      case 'match':
        envelope = cmdMatch(args, flags);
        break;
      case 'inspect':
        envelope = cmdInspect(args, flags);
        break;
      case 'heal-apply':
        envelope = cmdHealApply(flags);
        break;
      case 'heal-export':
        envelope = cmdHealExport(flags);
        break;
      case 'validate':
        envelope = cmdValidate(flags);
        break;
      case 'doctor':
        envelope = cmdDoctor(flags);
        break;
      case 'stats':
        envelope = cmdStats(flags);
        break;
      case 'compile':
        envelope = cmdCompile(flags);
        break;
      case 'promote':
        envelope = cmdPromote(flags);
        break;
      case 'env-check':
        envelope = cmdEnvCheck(flags);
        break;
      case 'radar':
        envelope = cmdRadar(flags);
        break;
      case '':
      case 'help':
      case '--help':
      case '-h':
        envelope = createSuccessEnvelope({
          name: 'websitegps',
          commands: [
            'list',
            'match',
            'inspect',
            'heal-apply',
            'heal-export',
            'compile',
            'promote',
            'validate',
            'doctor',
            'stats',
            'env-check',
            'radar',
          ],
          usage: {
            match: MATCH_USAGE,
            inspect: 'websitegps inspect <site[/subapp][/capability]> [--guide-only] [--raw] [--pretty]',
            stats: 'websitegps stats [--site <domain[/subapp]>] [--since <days>] [--receipt] [--record <json>]',
            radar: 'websitegps radar [--path] [--print] [--minify] [--raw] [--pretty]',
            'heal-export': 'websitegps heal-export [--site <site_id>] [--promoted-only] [--workspace <dir>] [--pretty]',
          },
        });
        break;
      default:
        throw new WebsiteGPSError(
          ERROR_CODES.ARGUMENT_ERROR,
          `Unknown command: "${command}"`,
          { hint: 'Valid commands: list, match, inspect, heal-apply, heal-export, compile, promote, validate, doctor, stats, env-check, radar' }
        );
    }

    const output =
      isTrueFlag(flags, 'receipt') && envelope.data && envelope.data.receipt
        ? envelope.data.receipt
        : isTrueFlag(flags, 'report') && envelope.data && envelope.data.report
          ? envelope.data.report
          : (isTrueFlag(flags, 'print-probe') || isTrueFlag(flags, 'print')) &&
              isTrueFlag(flags, 'raw') &&
              envelope.data &&
              envelope.data.script
            ? envelope.data.script
            : isTrueFlag(flags, 'path') && isTrueFlag(flags, 'raw') && envelope.data && envelope.data.path
              ? envelope.data.path
              : isTrueFlag(flags, 'guide-only') && isTrueFlag(flags, 'raw') && envelope.data && typeof envelope.data.guide === 'string'
                ? envelope.data.guide
                : serialize(envelope);
    return { exitCode: EXIT_CODES.SUCCESS, envelope, output };
  } catch (rawErr) {
    const err = normalizeError(rawErr);
    const envelope = err.toEnvelope();
    return {
      exitCode: err.exitCode,
      envelope,
      output: serialize(envelope),
    };
  }
}

// Run when invoked directly as a CLI binary (resolve symlinks for POSIX npx / node_modules/.bin)
function safeRealpath(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}
const isMain =
  Boolean(process.argv[1]) && safeRealpath(process.argv[1]) === safeRealpath(fileURLToPath(import.meta.url));
if (isMain) {
  const { exitCode, output } = runCli(process.argv.slice(2));
  if (exitCode === EXIT_CODES.SUCCESS) {
    process.stdout.write(output.endsWith('\n') ? output : output + '\n');
  } else {
    process.stderr.write(output.endsWith('\n') ? output : output + '\n');
  }
  process.exit(exitCode);
}
