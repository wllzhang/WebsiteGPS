/**
 * WebsiteGPS Read-Only Shared Bridge Utilities (`core/bridge_utils.mjs`)
 *
 * Thin, zero-dependency, browser-driver-agnostic helper layer for deterministic
 * downstream CLI scripts. Eliminates copy-pasted boilerplate across business repos:
 *  - Safe WebsiteGPS skill home discovery (zero hardcoded personal paths)
 *  - Path-traversal & symlink-safe read-only asset loaders (`sites/**`, `core/**`)
 *  - Generic `loadSiteBundle()` (site.json + capability.json + shared + pages + optional runner.js)
 *  - Structured `core/cli.mjs` runner + exact exit-77 `AUTH_REQUIRED` matcher
 *  - Sensitive URL / header / JSON field redaction for safe logs
 *  - Top-level CDP script injection (`dom_radar.js`, `runner.js`, `env_probe.js`)
 *  - Native CDP `Input.dispatchMouseEvent` adapter for `core/human_motion.mjs`
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runCli } from './cli.mjs';
import { EXIT_CODES } from './errors.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SELF_GPS_HOME = path.resolve(__dirname, '..');

export const EXIT_OK = EXIT_CODES.OK;
export const EXIT_FAILURE = EXIT_CODES.EVAL_ERROR;
export const EXIT_ARGUMENT_ERROR = EXIT_CODES.ARGUMENT_ERROR;
export const EXIT_EMPTY_RESULT = EXIT_CODES.EMPTY_RESULT;
export const EXIT_AUTH_REQUIRED = EXIT_CODES.AUTH_REQUIRED;
export const EXIT_SECURITY_BLOCK = EXIT_CODES.SECURITY_BLOCK;

export const MINIMAL_CORE_FILES = Object.freeze([
  'core/cli.mjs',
  'core/dom_radar.js',
]);

export const REQUIRED_CORE_FILES = Object.freeze([
  'core/cli.mjs',
  'core/dom_radar.js',
  'core/env_guard.mjs',
  'core/env_probe.js',
  'core/human_motion.mjs',
  'core/matcher.mjs',
  'core/stats.mjs',
]);

function expandHome(rawPath, homeDir = os.homedir()) {
  const s = String(rawPath || '').trim();
  if (!s) return '';
  if (s === '~') return homeDir;
  if (s.startsWith('~/') || s.startsWith('~\\')) {
    return path.join(homeDir, s.slice(2));
  }
  return s;
}

export function isValidWebsiteGpsDir(dirPath, requiredFiles = REQUIRED_CORE_FILES) {
  if (!dirPath) return false;
  try {
    if (!fs.statSync(dirPath).isDirectory()) return false;
    const markers = Array.isArray(requiredFiles) && requiredFiles.length > 0 ? requiredFiles : MINIMAL_CORE_FILES;
    return markers.every((rel) => fs.existsSync(path.join(dirPath, ...String(rel).split('/'))));
  } catch {
    return false;
  }
}

/**
 * Locate the read-only WebsiteGPS installation directory in priority order:
 *   1. options.home / env.WEBSITEGPS_HOME
 *   2. env.SKILLS_MANAGER_ROOT/websitegps
 *   3. ~/.skills-manager/skills/websitegps (and standard agent skill dirs)
 *   4. <repoRoot>/../websitegps (when options.repoRoot is provided)
 *   5. SELF_GPS_HOME (package root of this module, unless options.allowSelfFallback === false)
 */
export function resolveWebsiteGpsHome(options = {}) {
  const env = options.env || process.env;
  const homeDir = options.homeDir || env?.HOME || env?.USERPROFILE || os.homedir();
  const requiredFiles = options.requiredFiles || REQUIRED_CORE_FILES;

  const candidates = [];
  if (options.home) candidates.push(path.resolve(expandHome(options.home, homeDir)));
  if (env && env.WEBSITEGPS_HOME && String(env.WEBSITEGPS_HOME).trim()) {
    candidates.push(path.resolve(expandHome(env.WEBSITEGPS_HOME, homeDir)));
  }
  if (env && env.SKILLS_MANAGER_ROOT && String(env.SKILLS_MANAGER_ROOT).trim()) {
    candidates.push(path.resolve(expandHome(env.SKILLS_MANAGER_ROOT, homeDir), 'websitegps'));
  }

  candidates.push(
    path.join(homeDir, '.skills-manager', 'skills', 'websitegps'),
    path.join(homeDir, '.gemini', 'config', 'skills', 'websitegps'),
    path.join(homeDir, '.codex', 'skills', 'websitegps'),
    path.join(homeDir, '.cursor', 'skills', 'websitegps'),
    path.join(homeDir, '.agents', 'skills', 'websitegps'),
  );

  if (options.repoRoot) {
    candidates.push(path.resolve(expandHome(options.repoRoot, homeDir), '..', 'websitegps'));
  }
  if (options.allowSelfFallback !== false) {
    candidates.push(SELF_GPS_HOME);
  }

  const seen = new Set();
  for (const cand of candidates) {
    const norm = path.resolve(cand);
    if (seen.has(norm)) continue;
    seen.add(norm);
    if (isValidWebsiteGpsDir(norm, requiredFiles)) {
      return norm;
    }
  }

  throw new Error(
    'Unable to locate WebsiteGPS skill directory (missing required core modules such as core/cli.mjs or core/dom_radar.js). ' +
      'Checked WEBSITEGPS_HOME, SKILLS_MANAGER_ROOT, ~/.skills-manager/skills/websitegps, and ../websitegps.',
  );
}

/**
 * Resolve a relative asset path strictly inside `gpsHome`, blocking traversal and symlink escapes.
 */
export function resolveSiteAssetPath(gpsHome, relPath) {
  if (!gpsHome || typeof gpsHome !== 'string') {
    throw new Error('WebsiteGPS home directory is required');
  }
  const rawRel = String(relPath || '');
  if (!rawRel || rawRel.includes('\0')) {
    throw new Error(`Illegal WebsiteGPS asset path: ${relPath}`);
  }
  if (path.isAbsolute(rawRel) || /^[a-zA-Z]:/.test(rawRel)) {
    throw new Error(`Illegal WebsiteGPS asset path (absolute path blocked): ${relPath}`);
  }
  const segments = rawRel.replace(/\\/g, '/').split('/').filter(Boolean);
  if (segments.length === 0 || segments.some((s) => s === '..')) {
    throw new Error(`Illegal WebsiteGPS asset path (traversal blocked): ${relPath}`);
  }

  const root = path.resolve(gpsHome);
  const full = path.resolve(root, ...segments);
  const rel = path.relative(root, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Illegal WebsiteGPS asset path (traversal blocked): ${relPath}`);
  }

  if (fs.existsSync(root) && fs.existsSync(full)) {
    const realRoot = fs.realpathSync(root);
    const realFull = fs.realpathSync(full);
    const realRel = path.relative(realRoot, realFull);
    if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
      throw new Error(`Illegal WebsiteGPS asset path (symlink escape blocked): ${relPath}`);
    }
  }

  return full;
}

export async function loadSiteText(gpsHome, relPath) {
  const full = resolveSiteAssetPath(gpsHome, relPath);
  return fsp.readFile(full, 'utf8');
}

export async function loadSiteJson(gpsHome, relPath) {
  const raw = await loadSiteText(gpsHome, relPath);
  return JSON.parse(raw);
}

export async function loadPageMap(gpsHome, siteSubapp, pageRelPath) {
  const normalized = String(pageRelPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const rel = normalized.startsWith('pages/')
    ? `sites/${siteSubapp}/${normalized}`
    : `sites/${siteSubapp}/pages/${normalized}`;
  return loadSiteJson(gpsHome, rel);
}

export async function loadCapabilitySpec(gpsHome, siteSubapp, capabilityId) {
  return loadSiteJson(gpsHome, `sites/${siteSubapp}/capabilities/${capabilityId}/capability.json`);
}

export async function loadCapabilityGuide(gpsHome, siteSubapp, capabilityId, guideFile = 'GUIDE.md') {
  return loadSiteText(gpsHome, `sites/${siteSubapp}/capabilities/${capabilityId}/${guideFile}`);
}

export async function loadRunnerSource(gpsHome, siteSubapp, capabilityId, runnerFile = 'runner.js') {
  return loadSiteText(gpsHome, `sites/${siteSubapp}/capabilities/${capabilityId}/${runnerFile}`);
}

/**
 * Dynamically load read-only WebsiteGPS core modules and browser scripts.
 */
export async function loadWebsiteGpsCore(gpsHome, options = {}) {
  const home = gpsHome || resolveWebsiteGpsHome(options);
  const imp = (rel) => import(pathToFileURL(resolveSiteAssetPath(home, rel)).href);
  const [matcher, envGuard, humanMotion, stats, domRadarSource, envProbeSource] = await Promise.all([
    imp('core/matcher.mjs'),
    imp('core/env_guard.mjs'),
    imp('core/human_motion.mjs'),
    imp('core/stats.mjs'),
    loadSiteText(home, 'core/dom_radar.js'),
    loadSiteText(home, 'core/env_probe.js'),
  ]);
  return {
    home,
    matcher,
    envGuard,
    humanMotion,
    stats,
    domRadarSource,
    envProbeSource,
  };
}

/**
 * Flatten locators across top-level `locators`, `modes[*].locators`, and `overlays[*].locators`,
 * inheriting `pageMap.root_hint` and preserving `rejected[]` guardrails.
 */
export function collectPageLocators(pageMap) {
  const merged = {};
  const pageRootHint = pageMap?.root_hint || null;
  const attach = (src, section) => {
    for (const [key, val] of Object.entries(src || {})) {
      if (!val || typeof val !== 'object') continue;
      merged[key] =
        pageRootHint && !val.root_hint
          ? { ...val, root_hint: pageRootHint, _section: section }
          : { ...val, _section: section };
    }
  };
  attach(pageMap?.locators, 'locators');
  for (const [mName, mEntry] of Object.entries(pageMap?.modes || {})) {
    attach(mEntry?.locators, `modes.${mName}`);
  }
  for (const [oName, oEntry] of Object.entries(pageMap?.overlays || {})) {
    attach(oEntry?.locators, `overlays.${oName}`);
  }
  return merged;
}

export function extractRejectedSelectors(locatorDef) {
  if (!locatorDef || !Array.isArray(locatorDef.rejected)) return [];
  return locatorDef.rejected
    .map((entry) => (typeof entry === 'string' ? entry : entry?.selector || entry?.reason || ''))
    .map((s) => String(s || '').trim())
    .filter(Boolean);
}

/**
 * Load a complete read-only bundle for any WebsiteGPS `<siteSubapp>` + `<capabilityId>`:
 * site.json, capability.json, shared/*.json, pages/*.json, optional runner.js,
 * flattened locators, rejected guardrails, pageFetchEndpoints, and verification metadata.
 */
export async function loadSiteBundle(siteSubapp, capabilityId, options = {}) {
  const home = options.home || resolveWebsiteGpsHome(options);
  const [siteJson, capabilityJson] = await Promise.all([
    loadSiteJson(home, `sites/${siteSubapp}/site.json`),
    loadCapabilitySpec(home, siteSubapp, capabilityId),
  ]);

  const pageFilter = Array.isArray(options.pages) && options.pages.length > 0 ? new Set(options.pages) : null;
  const pagesById = {};
  const locators = {};
  const sharedLocators = {};

  for (const sharedRel of siteJson.shared || []) {
    const sharedJson = await loadSiteJson(home, `sites/${siteSubapp}/${sharedRel}`);
    const sLocs = collectPageLocators(sharedJson);
    Object.assign(sharedLocators, sLocs);
    Object.assign(locators, sLocs);
  }

  for (const pageDecl of siteJson.pages || []) {
    if (pageFilter && !pageFilter.has(pageDecl.id)) continue;
    const pageJson = await loadPageMap(home, siteSubapp, pageDecl.path);
    const pageLocs = collectPageLocators(pageJson);
    const patterns = pageDecl.url_patterns || pageJson.url_patterns || [];
    pagesById[pageDecl.id] = {
      id: pageDecl.id,
      path: pageDecl.path,
      kind: pageDecl.kind,
      status: pageJson.status || pageDecl.status,
      root_hint: pageJson.root_hint || null,
      url_patterns: patterns,
      entry_url: patterns[0] || '',
      data: pageJson,
      locators: pageLocs,
    };
    Object.assign(locators, pageLocs);
  }

  const strategies = Array.isArray(capabilityJson.strategies) ? capabilityJson.strategies : [];
  const declaredRunnerStrat = strategies.find((s) => s && typeof s.runner === 'string' && s.runner.trim());
  const runnerFile = declaredRunnerStrat ? declaredRunnerStrat.runner : 'runner.js';
  let runnerSource = null;
  if (options.loadRunner === true || (options.loadRunner !== false && declaredRunnerStrat)) {
    const runnerFull = resolveSiteAssetPath(home, `sites/${siteSubapp}/capabilities/${capabilityId}/${runnerFile}`);
    if (fs.existsSync(runnerFull)) {
      runnerSource = await fsp.readFile(runnerFull, 'utf8');
    } else if (options.loadRunner === true) {
      throw new Error(`Declared runner not found: sites/${siteSubapp}/capabilities/${capabilityId}/${runnerFile}`);
    }
  }

  const pageFetchEndpoints = strategies
    .filter((s) => s && s.type === 'page_fetch' && s.endpoint)
    .map((s) => ({
      endpoint: String(s.endpoint),
      method: String(s.method || 'GET').toUpperCase(),
      description: String(s.description || ''),
    }));

  const slotStrategy =
    strategies.find((s) => s && s.type === (options.slotStrategyType || 'slot_workflow')) ||
    strategies.find((s) => s && s.slots && Array.isArray(s.slots.required));
  const requiredSlots = slotStrategy?.slots?.required || [];
  const optionalSlots = slotStrategy?.slots?.optional || [];
  const missingRequiredSlots = requiredSlots.filter((slot) => !locators[slot]);

  const fingerprintCount = Object.values(locators).filter((loc) => loc && loc.fingerprint).length;
  const rejectedGuardrails = {};
  for (const [k, loc] of Object.entries(locators)) {
    const rej = extractRejectedSelectors(loc);
    if (rej.length > 0) rejectedGuardrails[k] = rej;
  }

  const capabilityPageIds = Array.isArray(capabilityJson.pages)
    ? capabilityJson.pages.filter((p) => typeof p === 'string')
    : [];
  const expectedPageIds = pageFilter
    ? Array.from(pageFilter)
    : capabilityPageIds.length > 0
      ? capabilityPageIds
      : Object.keys(pagesById);
  const pageStatuses = Object.fromEntries(expectedPageIds.map((pid) => [pid, pagesById[pid]?.status || 'missing']));
  const pageUrls = Object.fromEntries(expectedPageIds.map((pid) => [pid, pagesById[pid]?.entry_url || '']));
  const allPagesVerified =
    expectedPageIds.length > 0 && expectedPageIds.every((pid) => pagesById[pid]?.status === 'verified');
  const readOnlyHint = capabilityJson?.annotations?.readOnlyHint === true;
  const nonConsequential = capabilityJson?.annotations?.consequentialHint !== true;
  const authRedirectPaths = Array.isArray(siteJson.auth_redirect_paths) ? siteJson.auth_redirect_paths : [];
  const authRedirectHosts = Array.isArray(siteJson.auth_redirect_hosts) ? siteJson.auth_redirect_hosts : [];

  const verified =
    siteJson.status === 'verified' &&
    capabilityJson.status === 'verified' &&
    allPagesVerified &&
    missingRequiredSlots.length === 0 &&
    (!options.requireReadOnly || (readOnlyHint && nonConsequential)) &&
    (!options.requireAuthRedirectPaths || authRedirectPaths.length > 0);

  return {
    siteSubapp,
    capabilityId,
    home,
    site: siteJson,
    capability: capabilityJson,
    pages: pagesById,
    pageUrls,
    pageStatuses,
    sharedLocators,
    locators,
    rejectedGuardrails,
    runnerSource,
    runnerFile: runnerSource ? runnerFile : null,
    pageFetchEndpoints,
    requiredSlots,
    optionalSlots,
    missingRequiredSlots,
    fingerprintCount,
    readOnlyHint,
    nonConsequential,
    authRedirectHosts,
    authRedirectPaths,
    verified,
  };
}

// ---------------------------------------------------------------------------
// Sensitive URL, Text & Deep Object Redaction
// ---------------------------------------------------------------------------

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'ticket',
  'code',
  'otp',
  'auth',
  'access_token',
  'refresh_token',
  'signcode',
  'secret',
  'appsecret',
  'session',
  'sessdata',
  'bili_jct',
  'cookie',
]);

const SENSITIVE_FIELD_RE =
  /^(?:token|ticket|cookie|cookies|otp|sms_otp|auth|access_token|refresh_token|secret|appsecret|appid|password|sessdata|bili_jct|signcode)$/i;

export function sanitizeUrlForLog(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    for (const k of Array.from(u.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(k.toLowerCase())) {
        u.searchParams.set(k, '[REDACTED]');
      }
    }
    return u.toString();
  } catch {
    return s.replace(/([?&](?:token|ticket|access_token|signCode|otp|code|secret|cookie)=)[^&#\s]+/gi, '$1[REDACTED]');
  }
}

export function redactSensitiveText(input) {
  let out = String(input ?? '');
  if (!out) return out;
  out = out
    .replace(/([?&](?:token|ticket|access_token|refresh_token|signCode|otp|code|secret|cookie)=)[^&#\s"']+/gi, '$1[REDACTED]')
    .replace(/((?:Bearer|Cookie|Authorization)\s*[:=]\s*)[^\r\n;"']+/gi, '$1[REDACTED]')
    .replace(/("(?:token|access_token|secret|appsecret|cookie|otp)"\s*:\s*")[^"]+(")/gi, '$1[REDACTED]$2');
  return out;
}

export function redactDeep(value) {
  if (typeof value === 'string') return redactSensitiveText(value);
  if (Array.isArray(value)) return value.map((item) => redactDeep(item));
  if (value && typeof value === 'object') {
    const cleaned = {};
    for (const [k, v] of Object.entries(value)) {
      cleaned[k] = SENSITIVE_FIELD_RE.test(k) ? '[REDACTED]' : redactDeep(v);
    }
    return cleaned;
  }
  return value;
}

// ---------------------------------------------------------------------------
// CLI Invocation & Structured URL Matching
// ---------------------------------------------------------------------------

const NODE_BINARY_RE = /^node(?:\d+(?:\.\d+)*)?(?:\.exe)?$/i;

function safeRealpath(targetPath) {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function isSameDirectory(dirA, dirB) {
  const a = safeRealpath(dirA);
  const b = safeRealpath(dirB);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * Resolve a genuine Node.js executable for subprocess CLI fallbacks.
 * Embedded browser runtimes (e.g. Ego Lite's `ego-browser nodejs`) expose the
 * browser binary (`ego.exe`) as `process.execPath`; spawning it with CLI args
 * opens browser tabs instead of executing JS. Fall back to `node` on PATH.
 */
export function resolveNodeBinary(options = {}) {
  if (options.nodeBin) return String(options.nodeBin);
  const candidate = String(options.execPath ?? process.execPath ?? '').trim();
  const baseName = candidate.split(/[\\/]/).pop() || '';
  if (candidate && NODE_BINARY_RE.test(baseName)) {
    return candidate;
  }
  return 'node';
}

export function runGpsCli(args, options = {}) {
  const home = options.home || resolveWebsiteGpsHome(options);
  const cliPath = resolveSiteAssetPath(home, 'core/cli.mjs');
  const argv = Array.isArray(args) ? args.map((v) => String(v)) : [];

  const canRunInProcess =
    options.inProcess !== false &&
    !options.spawnSyncFn &&
    !options.nodeBin &&
    !options.cwd &&
    (!options.env || options.env === process.env) &&
    isSameDirectory(home, SELF_GPS_HOME);

  if (canRunInProcess) {
    const res = runCli(argv);
    const outText = String(res.output || '');
    const isOk = res.exitCode === EXIT_OK;
    const trimmed = outText.trim();
    const isJsonOutput = trimmed.startsWith('{') || trimmed.startsWith('[');
    return {
      status: typeof res.exitCode === 'number' ? res.exitCode : 1,
      stdout: isOk ? outText : '',
      stderr: isOk ? '' : outText,
      json: isJsonOutput ? res.envelope ?? null : null,
      error: null,
    };
  }

  const nodeBin = resolveNodeBinary(options);
  const spawnFn = options.spawnSyncFn || spawnSync;
  const res = spawnFn(nodeBin, [cliPath, ...args], {
    cwd: options.cwd || home,
    env: options.env || process.env,
    encoding: 'utf8',
    timeout: options.timeoutMs ?? 20000,
    windowsHide: true,
  });
  const stdout = String(res.stdout || '');
  const stderr = String(res.stderr || '');
  let json = null;
  for (const raw of [stdout.trim(), stderr.trim()]) {
    if (raw.startsWith('{') || raw.startsWith('[')) {
      try {
        json = JSON.parse(raw);
        break;
      } catch {
        json = null;
      }
    }
  }
  return {
    status: typeof res.status === 'number' ? res.status : 1,
    stdout,
    stderr,
    json,
    error: res.error || null,
  };
}

/**
 * Match a URL using `core/cli.mjs match <url> --compact` and precisely classify
 * exit-77 `AUTH_REQUIRED`, exit-66 `EMPTY_RESULT`, and matched site/page slices.
 */
export function matchUrlWithGps(url, options = {}) {
  const args = ['match', String(url || ''), '--compact'];
  if (options.sitesDir) args.push('--sites-dir', String(options.sitesDir));
  if (options.selectors) args.push('--selectors');
  if (options.slots) args.push('--slots', Array.isArray(options.slots) ? options.slots.join(',') : String(options.slots));
  const r = runGpsCli(args, options);
  const payload = r.json || {};
  const errCode = payload?.error?.code || '';
  const isAuth =
    r.status === EXIT_AUTH_REQUIRED ||
    errCode === 'AUTH_REQUIRED' ||
    Boolean(payload?.error?.details?.authRedirect);
  if (isAuth) {
    const details = payload?.error?.details || {};
    return {
      ok: false,
      authRequired: true,
      exitCode: EXIT_AUTH_REQUIRED,
      code: 'AUTH_REQUIRED',
      url: sanitizeUrlForLog(url),
      siteId: details.site?.id || details.affectedSites?.[0] || null,
      redirectHost: details.redirectHost || null,
      redirectPath: details.redirectPath || null,
      matchedAuthPath: details.matchedAuthPath || null,
      message: payload?.error?.message || `AUTH_REQUIRED for ${sanitizeUrlForLog(url)}`,
      raw: payload,
    };
  }
  if (r.status === EXIT_EMPTY_RESULT || errCode === 'EMPTY_RESULT') {
    return {
      ok: false,
      authRequired: false,
      exitCode: EXIT_EMPTY_RESULT,
      code: 'EMPTY_RESULT',
      url: sanitizeUrlForLog(url),
      message: payload?.error?.message || `Unmapped URL: ${sanitizeUrlForLog(url)}`,
      raw: payload,
    };
  }
  if (r.status !== 0 || payload.ok === false) {
    return {
      ok: false,
      authRequired: false,
      exitCode: r.status || EXIT_FAILURE,
      code: errCode || 'EVAL_ERROR',
      url: sanitizeUrlForLog(url),
      message: payload?.error?.message || r.stderr.trim() || `WebsiteGPS match failed (exit=${r.status})`,
      raw: payload,
    };
  }
  return {
    ok: true,
    authRequired: false,
    exitCode: EXIT_OK,
    code: 'OK',
    url: sanitizeUrlForLog(url),
    siteId: payload?.data?.site?.id || null,
    siteStatus: payload?.data?.site?.status || null,
    pageId: payload?.data?.page?.id || null,
    rootHint: payload?.data?.page?.root_hint || null,
    capabilities: payload?.data?.capabilities || [],
    matchLevel: payload?.match_level || 'exact',
    raw: payload,
  };
}

// ---------------------------------------------------------------------------
// Browser-Agnostic Top-Level CDP / Evaluate Helpers & Motion Adapter
// ---------------------------------------------------------------------------

/**
 * Evaluate a script string via top-level CDP `Runtime.evaluate` (avoids nested eval CSP blocks),
 * falling back to `page.evaluate` only for non-CDP or unit-test mock drivers.
 */
export async function evalTopLevelScript(page, scriptSource, options = {}) {
  const returnByValue = Boolean(options.returnByValue);
  const awaitPromise = Boolean(options.awaitPromise);
  if (page && typeof page.cdp === 'function') {
    const res = await page.cdp('Runtime.evaluate', {
      expression: scriptSource,
      awaitPromise,
      returnByValue,
    });
    if (res && res.exceptionDetails) {
      const desc =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'CDP Runtime.evaluate exception';
      throw new Error(desc);
    }
    return returnByValue ? res?.result?.value : res;
  }
  if (page && typeof page.evaluate === 'function') {
    return page.evaluate((src) => {
      // Fallback exclusively for mock/non-CDP drivers
      // eslint-disable-next-line no-new-func
      const fn = new Function(src);
      return fn();
    }, scriptSource);
  }
  throw new Error('Page driver supports neither page.cdp nor page.evaluate');
}

export async function injectDomRadar(page, gpsHome, options = {}) {
  const already = await page.evaluate(() => Boolean(window.__gps && typeof window.__gps.audit === 'function'));
  if (already) return { injected: false, reused: true };
  const home = gpsHome || resolveWebsiteGpsHome(options);
  const src = await loadSiteText(home, 'core/dom_radar.js');
  await evalTopLevelScript(page, src, { returnByValue: false, awaitPromise: false });
  const ok = await page.evaluate(() => Boolean(window.__gps && typeof window.__gps.audit === 'function'));
  if (!ok) {
    throw new Error('Failed to inject WebsiteGPS core/dom_radar.js: window.__gps not detected');
  }
  return { injected: true, reused: false };
}

/**
 * Thin driver-agnostic wrapper over `window.__gps.settle()` (MutationObserver DOM quiet waiter).
 * Isolates high-frequency `style`/`class` noise by default and fails closed on timeout or navigation.
 */
export async function waitForDomSettle(page, options = {}) {
  const start = Date.now();
  const quietRaw = Number(options.quietMs);
  const timeoutRaw = Number(options.timeoutMs);
  const quietMs = Number.isFinite(quietRaw) ? Math.max(10, Math.min(30000, quietRaw)) : 350;
  const timeoutMs = Number.isFinite(timeoutRaw) ? Math.max(20, Math.min(120000, timeoutRaw)) : 5000;

  if (!page || (typeof page.evaluate !== 'function' && typeof page.cdp !== 'function')) {
    throw new Error('Page driver supports neither page.evaluate nor page.cdp');
  }

  const settleOpts = {
    quietMs,
    timeoutMs,
    ignoreAttributes: options.ignoreAttributes !== undefined ? options.ignoreAttributes : ['style', 'class'],
  };
  const rootHint = options.root ?? options.rootHint ?? options.root_hint;
  if (typeof rootHint === 'string' && rootHint.trim()) settleOpts.root = rootHint.trim();
  if (options.ignoreCharacterData !== undefined) settleOpts.ignoreCharacterData = Boolean(options.ignoreCharacterData);
  if (Array.isArray(options.ignoreSelectors) && options.ignoreSelectors.length > 0) {
    settleOpts.ignoreSelectors = options.ignoreSelectors.map((s) => String(s || '').trim()).filter(Boolean);
  }
  if (options.includeShadow !== undefined) settleOpts.includeShadow = Boolean(options.includeShadow);
  if (options.withDiff) settleOpts.withDiff = true;

  if (options.autoInject !== false && typeof page.evaluate === 'function') {
    const hasSettle = await page.evaluate(() => Boolean(window.__gps && typeof window.__gps.settle === 'function'));
    if (!hasSettle) {
      const gpsHome = options.gpsHome || options.home || resolveWebsiteGpsHome(options);
      await injectDomRadar(page, gpsHome, options);
    }
  }

  const hostGuardMs = timeoutMs + 2500;
  let guardTimer = null;
  const invoke = async () => {
    if (typeof page.evaluate === 'function') {
      return page.evaluate((opts) => {
        if (!window.__gps || typeof window.__gps.settle !== 'function') {
          return { settled: false, elapsedMs: 0, mutations: 0, ignoredMutations: 0, reason: 'radar_not_injected' };
        }
        return window.__gps.settle(opts);
      }, settleOpts);
    }
    const expr = `(() => {
      if (!window.__gps || typeof window.__gps.settle !== 'function') {
        return { settled: false, elapsedMs: 0, mutations: 0, ignoredMutations: 0, reason: 'radar_not_injected' };
      }
      return window.__gps.settle(${JSON.stringify(settleOpts)});
    })()`;
    return evalTopLevelScript(page, expr, { returnByValue: true, awaitPromise: true });
  };

  try {
    const res = await Promise.race([
      invoke(),
      new Promise((resolve) => {
        guardTimer = setTimeout(() => {
          resolve({
            settled: false,
            elapsedMs: Date.now() - start,
            mutations: 0,
            ignoredMutations: 0,
            reason: 'host_timeout',
          });
        }, hostGuardMs);
      }),
    ]);
    const settled = Boolean(res && res.settled);
    return {
      ok: settled,
      settled,
      elapsedMs: typeof res?.elapsedMs === 'number' ? res.elapsedMs : Date.now() - start,
      mutations: typeof res?.mutations === 'number' ? res.mutations : 0,
      ignoredMutations: typeof res?.ignoredMutations === 'number' ? res.ignoredMutations : 0,
      ...(typeof res?.observedRoots === 'number' ? { observedRoots: res.observedRoots } : {}),
      ...(res?.reason ? { reason: res.reason } : {}),
      ...(res?.diff ? { diff: res.diff } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      settled: false,
      elapsedMs: Date.now() - start,
      mutations: 0,
      ignoredMutations: 0,
      reason: 'eval_error',
      error: redactSensitiveText(err && err.message ? err.message : String(err)),
    };
  } finally {
    if (guardTimer !== null) clearTimeout(guardTimer);
  }
}

export async function injectCapabilityRunner(page, gpsHome, siteSubapp, capabilityId, options = {}) {
  const runnerKey = `${siteSubapp}/${capabilityId}`;
  const already = await page.evaluate((k) => Boolean(window.__gpsRunners && window.__gpsRunners[k]), runnerKey);
  if (already) return { runnerKey, injected: false, reused: true };
  const home = gpsHome || resolveWebsiteGpsHome(options);
  const src = await loadRunnerSource(home, siteSubapp, capabilityId, options.runnerFile || 'runner.js');
  await evalTopLevelScript(page, src, { returnByValue: false, awaitPromise: false });
  const ok = await page.evaluate((k) => Boolean(window.__gpsRunners && window.__gpsRunners[k]), runnerKey);
  if (!ok) {
    throw new Error(`Failed to inject WebsiteGPS runner: window.__gpsRunners[${runnerKey}] missing`);
  }
  return { runnerKey, injected: true, reused: false };
}

/**
 * Run non-intrusive `core/env_probe.js` + `core/env_guard.mjs#evaluateEnvSignals`
 * and return `{ signals, report, fingerprintAudit }`.
 */
export async function runPageEnvCheck(page, gpsHome, options = {}) {
  const home = gpsHome || resolveWebsiteGpsHome(options);
  const envGuard = await import(pathToFileURL(resolveSiteAssetPath(home, 'core/env_guard.mjs')).href);
  const probeSource = envGuard.getEnvProbeScript();
  const signals = await evalTopLevelScript(page, probeSource, {
    returnByValue: true,
    awaitPromise: false,
  });
  const report = envGuard.evaluateEnvSignals(signals || {}, {
    region: options.region || 'cn',
    site: options.site || '',
    strict: Boolean(options.strict),
    env: options.env || process.env,
  });

  const rawFindings = Array.isArray(report?.findings) ? report.findings : [];
  const normSeverity = (s) => {
    const lower = String(s || 'info').trim().toLowerCase();
    if (lower === 'block' || lower === 'critical') return 'critical';
    if (lower === 'warn' || lower === 'high') return 'high';
    return lower;
  };
  const findings = rawFindings.map((f) => ({
    code: f.code || f.id || 'ENV_SIGNAL',
    severity: normSeverity(f.severity || f.level),
    message: redactSensitiveText(f.message || f.detail || ''),
  }));
  const criticalCount =
    findings.filter((f) => f.severity === 'critical').length +
    (report?.status === 'block' && findings.every((f) => f.severity !== 'critical') ? 1 : 0);
  const highCount = findings.filter((f) => f.severity === 'high').length;
  const mediumCount = findings.filter((f) => f.severity === 'medium').length;
  const auditStatus = criticalCount > 0 ? 'critical' : highCount > 0 || mediumCount > 0 ? 'warn' : 'pass';

  return {
    signals: signals || {},
    report,
    fingerprintAudit: {
      status: auditStatus,
      criticalCount,
      highCount,
      mediumCount,
      findings,
    },
  };
}

/**
 * Create a native CDP `Input.dispatchMouseEvent` adapter for `core/human_motion.mjs#createMotionDriver`.
 * Falls back safely when `page.cdp` is unavailable (e.g., offline unit mocks).
 */
export function createCdpMotionAdapter(page, options = {}) {
  const hasCdp = Boolean(page && typeof page.cdp === 'function');
  const sleepFn = options.sleepFn || ((ms) => new Promise((r) => setTimeout(r, Math.max(0, Math.round(ms)))));
  let lastX = 0;
  let lastY = 0;

  return {
    sleep: sleepFn,
    async move(x, y) {
      lastX = Math.round(x);
      lastY = Math.round(y);
      if (hasCdp) {
        await page.cdp('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: lastX,
          y: lastY,
          button: 'none',
          buttons: 0,
        });
      }
    },
    async down({ button = 'left', x = lastX, y = lastY } = {}) {
      lastX = Math.round(x);
      lastY = Math.round(y);
      if (hasCdp) {
        await page.cdp('Input.dispatchMouseEvent', {
          type: 'mousePressed',
          x: lastX,
          y: lastY,
          button,
          buttons: button === 'right' ? 2 : 1,
          clickCount: 1,
        });
      }
    },
    async up({ button = 'left', x = lastX, y = lastY } = {}) {
      lastX = Math.round(x);
      lastY = Math.round(y);
      if (hasCdp) {
        await page.cdp('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          x: lastX,
          y: lastY,
          button,
          buttons: 0,
          clickCount: 1,
        });
      }
    },
    async wheel(deltaX, deltaY) {
      if (hasCdp) {
        await page.cdp('Input.dispatchMouseEvent', {
          type: 'mouseWheel',
          x: lastX || 480,
          y: lastY || 360,
          deltaX: Math.round(deltaX || 0),
          deltaY: Math.round(deltaY || 0),
        });
      } else if (page && typeof page.evaluate === 'function') {
        await page.evaluate((dy) => window.scrollBy(0, dy), Math.round(deltaY || 0));
      }
    },
  };
}

/** Drop-in alias for downstream scripts migrating from Ego Lite bridge helpers. */
export const createEgoMotionAdapter = createCdpMotionAdapter;

/**
 * Non-blocking compatibility telemetry helper writing strictly to user workspace (`~/.websitegps/`).
 * Never mutates installed skill directories and never throws into business flows.
 */
export async function recordGpsTelemetry(entry, options = {}) {
  try {
    const home = options.home || resolveWebsiteGpsHome(options);
    if (options.useCli) {
      const cliArgs = ['stats', '--record', JSON.stringify(entry)];
      if (options.workspaceDir) cliArgs.push('--workspace', options.workspaceDir);
      const r = runGpsCli(cliArgs, { ...options, home });
      return { ok: r.status === 0, result: r.json || r.stdout };
    }
    const statsMod = await import(pathToFileURL(resolveSiteAssetPath(home, 'core/stats.mjs')).href);
    const rec = statsMod.recordRun(entry, options.workspaceDir ? { workspaceDir: options.workspaceDir } : {});
    return { ok: true, result: rec };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}
