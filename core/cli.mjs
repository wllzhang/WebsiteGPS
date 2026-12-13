#!/usr/bin/env node
/**
 * WebsiteGPS core/cli.mjs
 * Zero-dependency CLI supporting 5 typed error codes and subcommands:
 *   list | match | inspect | heal-apply | compile | promote | validate | doctor | stats
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ERROR_CODES, EXIT_CODES, WebsiteGPSError, createSuccessEnvelope, normalizeError } from './errors.mjs';
import { discoverAllSites, matchUrl } from './matcher.mjs';
import { applyHealEvent, getDefaultWorkspaceDir, isProtectedSkillPath } from './healer.mjs';
import { compileTrajectory, promoteDraftToVerified } from './compiler.mjs';
import { compileRegistry, validateSites } from './validator.mjs';
import { formatReceipt, readLedger, recordRun, summarizeStats } from './stats.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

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
        if (next !== undefined && !next.startsWith('--')) {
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

function cmdList(flags) {
  const sitesDir = path.resolve(flags['sites-dir'] || path.join(REPO_ROOT, 'sites'));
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

function cmdMatch(args, flags) {
  const url = args[0];
  if (!url) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Usage: websitegps match <url>');
  }
  const sitesDir = path.resolve(flags['sites-dir'] || path.join(REPO_ROOT, 'sites'));
  const workspaceDir = flags.workspace ? path.resolve(flags.workspace) : getDefaultWorkspaceDir();

  const res = matchUrl(url, { sitesDir, workspaceDir });
  if (res.error === 'INVALID_URL') {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, res.message);
  }
  if (res.authRedirect) {
    throw new WebsiteGPSError(
      ERROR_CODES.AUTH_REQUIRED,
      `URL landed on auth redirect host (${res.redirectHost || url})`,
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
      { hint: 'Inject core/dom_radar.js to explore this site with zero prior.', details: res }
    );
  }
  return createSuccessEnvelope(res, {
    match_level: res.page ? 'exact' : 'stable',
  });
}

function cmdInspect(args, flags) {
  const target = args[0];
  if (!target) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Usage: websitegps inspect <site[/subapp][/capability]>');
  }
  const sitesDir = path.resolve(flags['sites-dir'] || path.join(REPO_ROOT, 'sites'));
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

  if (!capId) {
    return createSuccessEnvelope({ kind: 'site', site: foundSite.site });
  }

  const capMeta = (foundSite.site.capabilities || []).find((c) => c.id === capId);
  if (!capMeta) {
    throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Capability "${capId}" not found under ${foundSite.site.id}`);
  }

  const capPath = path.join(foundSite.dir, capMeta.path);
  const capObj = JSON.parse(fs.readFileSync(capPath, 'utf8'));
  const capDir = path.dirname(capPath);
  const guidePath = path.join(capDir, capObj.guide || 'GUIDE.md');
  const guide = fs.existsSync(guidePath) ? fs.readFileSync(guidePath, 'utf8') : null;
  const runners = Array.from(
    new Set((capObj.strategies || []).map((s) => s && s.runner).filter(Boolean))
  ).map((rel) => ({
    file: rel,
    exists: fs.existsSync(path.join(capDir, rel)),
  }));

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
  const sitesDir = path.resolve(flags['sites-dir'] || path.join(REPO_ROOT, 'sites'));
  const allowRemovals = flags['allow-removals'] !== undefined ? parseInt(flags['allow-removals'], 10) : 0;
  if (Number.isNaN(allowRemovals) || allowRemovals < 0) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, '--allow-removals must be a non-negative integer');
  }
  const writeRegistry = flags['write-registry'] === true || flags['write-registry'] === 'true';
  const registryPath = flags['registry-out'] ? path.resolve(flags['registry-out']) : path.join(sitesDir, 'registry.json');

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
  const workspaceDir = flags.workspace ? path.resolve(flags.workspace) : getDefaultWorkspaceDir();
  if (flags.record) {
    let payload;
    try {
      payload = JSON.parse(flags.record);
    } catch (err) {
      throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Invalid --record JSON: ${err.message}`);
    }
    const recorded = recordRun(payload, { workspaceDir });
    return createSuccessEnvelope(recorded);
  }

  const rows = readLedger({ workspaceDir, sinceDays: flags.since });
  const summary = summarizeStats(rows);
  return createSuccessEnvelope({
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
  const radarPath = path.join(REPO_ROOT, 'core', 'dom_radar.js');
  const radarExists = fs.existsSync(radarPath);
  const radarBytes = radarExists ? fs.statSync(radarPath).size : 0;

  const val = validateSites({ repoRoot: REPO_ROOT, sitesDir });
  const regPath = path.join(sitesDir, 'registry.json');
  let registryInSync = false;
  if (fs.existsSync(regPath) && val.registry) {
    try {
      const diskReg = JSON.parse(fs.readFileSync(regPath, 'utf8'));
      registryInSync =
        JSON.stringify(diskReg.summary) === JSON.stringify(val.registry.summary) &&
        JSON.stringify(diskReg.tiers) === JSON.stringify(val.registry.tiers);
    } catch {
      registryInSync = false;
    }
  } else if (val.sitesCount === 0) {
    registryInSync = true;
  }

  const workspaceProtected = isProtectedSkillPath(workspaceDir);
  const checks = {
    node_version_ok: nodeMajor >= 20,
    node_version: process.versions.node,
    dom_radar_ready: radarExists && radarBytes > 0,
    dom_radar_bytes: radarBytes,
    schemas_and_sites_valid: val.ok,
    security_violations: val.securityViolations.length,
    hash_class_warnings: val.warnings.length,
    registry_in_sync: registryInSync,
    workspace_dir: workspaceDir,
    workspace_writable_ok: !workspaceProtected,
    summary: val.registry ? val.registry.summary : null,
  };

  const healthy =
    checks.node_version_ok &&
    checks.dom_radar_ready &&
    checks.schemas_and_sites_valid &&
    checks.security_violations === 0 &&
    checks.registry_in_sync &&
    checks.workspace_writable_ok;

  if (!healthy) {
    throw new WebsiteGPSError(
      checks.security_violations > 0 ? ERROR_CODES.SECURITY_BLOCK : ERROR_CODES.EVAL_ERROR,
      'WebsiteGPS doctor detected one or more health issues',
      { details: { checks, errors: val.errors, securityViolations: val.securityViolations } }
    );
  }

  return createSuccessEnvelope({ healthy: true, checks });
}

export function runCli(argv) {
  const { command, args, flags } = parseArgs(argv);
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
      case '':
      case 'help':
      case '--help':
      case '-h':
        envelope = createSuccessEnvelope({
          name: 'websitegps',
          commands: ['list', 'match', 'inspect', 'heal-apply', 'compile', 'promote', 'validate', 'doctor', 'stats'],
        });
        break;
      default:
        throw new WebsiteGPSError(
          ERROR_CODES.ARGUMENT_ERROR,
          `Unknown command: "${command}"`,
          { hint: 'Valid commands: list, match, inspect, heal-apply, compile, promote, validate, doctor, stats' }
        );
    }

    const output =
      flags.receipt && envelope.data && envelope.data.receipt
        ? envelope.data.receipt
        : JSON.stringify(envelope, null, 2);
    return { exitCode: EXIT_CODES.SUCCESS, envelope, output };
  } catch (rawErr) {
    const err = normalizeError(rawErr);
    const envelope = err.toEnvelope();
    return {
      exitCode: err.exitCode,
      envelope,
      output: JSON.stringify(envelope, null, 2),
    };
  }
}

// Run when invoked directly as a CLI binary
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const { exitCode, output } = runCli(process.argv.slice(2));
  if (exitCode === EXIT_CODES.SUCCESS) {
    process.stdout.write(output + '\n');
  } else {
    process.stderr.write(output + '\n');
  }
  process.exit(exitCode);
}
