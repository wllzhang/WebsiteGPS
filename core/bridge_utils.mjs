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
 *  - Native CDP `Input.dispatchMouseEvent` / `Input.dispatchKeyEvent` / `Input.insertText` adapter for `core/human_motion.mjs`
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runCli } from './cli.mjs';
import { EXIT_CODES } from './errors.mjs';
import { stripLocaleFromUrl } from './matcher.mjs';
import { buildRadarConfigureScript, hasDomHints } from './radar_loader.mjs';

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
    localeRegion: siteJson.locale_region || null,
    multiLocale: siteJson.multi_locale === true,
    domHints: hasDomHints(siteJson.dom_hints) ? siteJson.dom_hints : null,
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

const SAME_HOST_AUTH_PATH_RE = /(?:^|\/|-|_)(login|signin|passport|sso|oauth|auth)(?:$|\/|-|_)/i;

function normalizePathForAuthRule(rawPath) {
  const trimmed = String(rawPath || '').trim().toLowerCase();
  if (!trimmed) return '';
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
}

function pathMatchesAuthRule(pathname, rule) {
  const normR = normalizePathForAuthRule(rule);
  if (!normR) return false;
  const normP = normalizePathForAuthRule(pathname || '/');
  if (normP === normR) return true;
  if (normR === '/') return normP.startsWith('/');
  return normP.startsWith(`${normR}/`);
}

function findMatchedAuthPathRule(authPaths, candidatePaths) {
  if (!Array.isArray(authPaths) || authPaths.length === 0) return null;
  for (const rule of authPaths) {
    if (typeof rule !== 'string' || !rule.trim()) continue;
    if (candidatePaths.some((p) => pathMatchesAuthRule(p, rule))) return rule;
  }
  return null;
}

/**
 * Pure-memory, zero-subprocess, site-agnostic auth-redirect detector.
 * Matches `auth_redirect_hosts` (exact or `*.subdomain` wildcard, case-insensitive)
 * and `auth_redirect_paths` (same-host path/prefix match, case-insensitive,
 * query/hash stripped, BCP-47 locale prefix aware) with 100% parity to `core/matcher.mjs`.
 *
 * Accepts either a `site.json` object, a `loadSiteBundle()` bundle, or a plain rules object
 * `{ auth_redirect_hosts?: string[], auth_redirect_paths?: string[], domains?: string[] }`.
 */
export function isAuthRedirectUrl(rawUrl, rules) {
  const noAuth = {
    authRequired: false,
    exitCode: EXIT_OK,
    reason: null,
    matchedHost: null,
    matchedPath: null,
  };
  if (!rawUrl || !rules || typeof rules !== 'object') {
    return noAuth;
  }

  const rawStr = String(rawUrl).trim();
  if (!rawStr) return noAuth;

  let parsedRaw;
  try {
    parsedRaw = new URL(rawStr);
  } catch {
    return noAuth;
  }

  let normUrlObj = parsedRaw;
  try {
    normUrlObj = stripLocaleFromUrl(rawStr).url;
  } catch {
    normUrlObj = parsedRaw;
  }

  const hostname = String(normUrlObj.hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!hostname) return noAuth;

  const siteFallback = rules.site && typeof rules.site === 'object' ? rules.site : null;
  const authHosts = Array.isArray(rules.auth_redirect_hosts)
    ? rules.auth_redirect_hosts
    : Array.isArray(rules.authRedirectHosts)
      ? rules.authRedirectHosts
      : Array.isArray(siteFallback?.auth_redirect_hosts)
        ? siteFallback.auth_redirect_hosts
        : [];
  const authPaths = Array.isArray(rules.auth_redirect_paths)
    ? rules.auth_redirect_paths
    : Array.isArray(rules.authRedirectPaths)
      ? rules.authRedirectPaths
      : Array.isArray(siteFallback?.auth_redirect_paths)
        ? siteFallback.auth_redirect_paths
        : [];
  const domains = Array.isArray(rules.domains)
    ? rules.domains
    : Array.isArray(siteFallback?.domains)
      ? siteFallback.domains
      : [];

  if (authHosts.length === 0 && authPaths.length === 0) {
    return noAuth;
  }

  const normPath = normUrlObj.pathname || '/';
  const rawPath = parsedRaw.pathname || '/';
  const candidatePaths = normPath === rawPath ? [normPath] : [normPath, rawPath];
  const hasDomains = domains.length > 0;
  const isSiteDomain = hasDomains && domains.some((d) => hostMatchesRuleSimple(hostname, d));

  if (isSiteDomain) {
    const matchedPath = findMatchedAuthPathRule(authPaths, candidatePaths);
    if (matchedPath) {
      return {
        authRequired: true,
        exitCode: EXIT_AUTH_REQUIRED,
        reason: `Matched auth_redirect_paths rule "${matchedPath}" on ${hostname}`,
        matchedHost: null,
        matchedPath,
      };
    }

    const matchedSameHostRule = authHosts.find((h) => hostMatchesRuleSimple(hostname, h)) || null;
    if (matchedSameHostRule && candidatePaths.some((p) => SAME_HOST_AUTH_PATH_RE.test(p))) {
      return {
        authRequired: true,
        exitCode: EXIT_AUTH_REQUIRED,
        reason: `Matched same-host auth_redirect_hosts rule "${matchedSameHostRule}" on auth path ${normPath}`,
        matchedHost: hostname,
        matchedPath: null,
      };
    }

    return noAuth;
  }

  const matchedHostRule = authHosts.find((h) => hostMatchesRuleSimple(hostname, h)) || null;
  if (matchedHostRule) {
    return {
      authRequired: true,
      exitCode: EXIT_AUTH_REQUIRED,
      reason: `Matched auth_redirect_hosts rule "${matchedHostRule}"`,
      matchedHost: hostname,
      matchedPath: null,
    };
  }

  if (!hasDomains) {
    const matchedPath = findMatchedAuthPathRule(authPaths, candidatePaths);
    if (matchedPath) {
      return {
        authRequired: true,
        exitCode: EXIT_AUTH_REQUIRED,
        reason: `Matched auth_redirect_paths rule "${matchedPath}"`,
        matchedHost: null,
        matchedPath,
      };
    }
  }

  return noAuth;
}

/**
 * Match a URL using `core/cli.mjs match <url> --compact` and precisely classify
 * exit-77 `AUTH_REQUIRED`, exit-66 `EMPTY_RESULT`, and matched site/page slices.
 * When `options.siteSpec` is provided, short-circuits auth-redirect URLs in pure
 * memory via `isAuthRedirectUrl` without invoking the CLI.
 */
export function matchUrlWithGps(url, options = {}) {
  if (options.siteSpec) {
    const authCheck = isAuthRedirectUrl(url, options.siteSpec);
    if (authCheck.authRequired) {
      let parsedHost = null;
      let parsedPath = null;
      try {
        const { url: normUrl } = stripLocaleFromUrl(String(url || '').trim());
        parsedHost = normUrl.hostname.toLowerCase() || null;
        parsedPath = normUrl.pathname || null;
      } catch {
        // Ignore parse failure (already validated by isAuthRedirectUrl)
      }
      const spec =
        options.siteSpec?.site && typeof options.siteSpec.site === 'object'
          ? options.siteSpec.site
          : options.siteSpec;
      const safeUrl = sanitizeUrlForLog(url);
      return {
        ok: false,
        authRequired: true,
        exitCode: EXIT_AUTH_REQUIRED,
        code: 'AUTH_REQUIRED',
        url: safeUrl,
        siteId: spec?.id || options.siteSpec?.siteSubapp || null,
        redirectHost: authCheck.matchedHost || parsedHost,
        redirectPath: authCheck.matchedPath ? parsedPath : null,
        matchedAuthPath: authCheck.matchedPath,
        message: authCheck.reason || `AUTH_REQUIRED for ${safeUrl}`,
        raw: null,
      };
    }
  }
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
    localeRegion: payload?.data?.site?.locale_region || null,
    domHints: hasDomHints(payload?.data?.site?.dom_hints) ? payload.data.site.dom_hints : null,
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

const registryCacheByHome = new Map();

function loadRegistrySync(gpsHome) {
  try {
    const regPath = resolveSiteAssetPath(gpsHome, 'sites/registry.json');
    if (!fs.existsSync(regPath)) return null;
    const st = fs.statSync(regPath);
    const prev = registryCacheByHome.get(regPath);
    if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size) {
      return prev.data;
    }
    const data = JSON.parse(fs.readFileSync(regPath, 'utf8'));
    registryCacheByHome.set(regPath, { mtimeMs: st.mtimeMs, size: st.size, data });
    return data;
  } catch {
    return null;
  }
}

function hostMatchesRuleSimple(hostname, rule) {
  const h = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  const r = String(rule || '').trim().toLowerCase().replace(/\.$/, '');
  if (!h || !r) return false;
  if (h === r) return true;
  if (r.startsWith('*.')) {
    const suffix = r.slice(1);
    return h.endsWith(suffix) || h === r.slice(2);
  }
  return false;
}

function resolveDomHintsFromRegistry(registry, { siteId = '', url = '' } = {}) {
  const entries = Array.isArray(registry?.tiers?.subapps) ? registry.tiers.subapps : [];
  if (!entries.length) return null;

  const targetSite = String(siteId || '').trim().toLowerCase();
  if (targetSite) {
    const exact = entries.find((e) => e && String(e.id || '').toLowerCase() === targetSite);
    if (exact && hasDomHints(exact.dom_hints)) return exact.dom_hints;
  }

  if (url) {
    let parsed;
    try {
      parsed = new URL(String(url));
    } catch {
      parsed = null;
    }
    if (parsed) {
      const hostname = parsed.hostname.toLowerCase();
      const pathname = parsed.pathname || '/';
      let best = null;
      for (const entry of entries) {
        if (!entry || !Array.isArray(entry.domains)) continue;
        if (!entry.domains.some((d) => hostMatchesRuleSimple(hostname, d))) continue;
        const prefixes = Array.isArray(entry.path_prefixes) && entry.path_prefixes.length ? entry.path_prefixes : ['/'];
        let bestPrefLen = -1;
        for (const pref of prefixes) {
          if (pref === '/' || pathname === pref || pathname.startsWith(pref.endsWith('/') ? pref : pref + '/')) {
            if (pref.length > bestPrefLen) bestPrefLen = pref.length;
          }
        }
        if (bestPrefLen < 0) continue;
        const score = (entry.domains.includes(hostname) ? 1000 : 0) + bestPrefLen;
        if (!best || score > best.score) best = { score, entry };
      }
      if (best && hasDomHints(best.entry.dom_hints)) {
        return best.entry.dom_hints;
      }
    }
  }
  return null;
}

async function resolveDomHintsForInjection(page, home, options = {}) {
  if (options.domHints !== undefined) {
    return hasDomHints(options.domHints) ? options.domHints : null;
  }
  if (options.dom_hints !== undefined) {
    return hasDomHints(options.dom_hints) ? options.dom_hints : null;
  }
  const fromObj =
    options.site?.dom_hints ??
    options.bundle?.site?.dom_hints ??
    options.bundle?.domHints ??
    null;
  if (hasDomHints(fromObj)) return fromObj;

  const explicitSiteId = options.siteId || options.siteSubapp || options.bundle?.siteSubapp || '';
  if (explicitSiteId) {
    const reg = loadRegistrySync(home);
    return resolveDomHintsFromRegistry(reg, { siteId: explicitSiteId });
  }

  if (options.autoConfigure !== false && page && typeof page.url === 'function') {
    let curUrl = '';
    try {
      curUrl = String((await page.url()) || '');
    } catch {
      curUrl = '';
    }
    if (curUrl && /^https?:/i.test(curUrl)) {
      const reg = loadRegistrySync(home);
      return resolveDomHintsFromRegistry(reg, { url: curUrl });
    }
  }
  return null;
}

async function applyDomHintsToPage(page, domHints) {
  if (!hasDomHints(domHints)) return false;
  if (page && typeof page.cdp === 'function') {
    await evalTopLevelScript(page, buildRadarConfigureScript(domHints), {
      returnByValue: false,
      awaitPromise: false,
    });
    return true;
  }
  if (page && typeof page.evaluate === 'function') {
    await page.evaluate((hints) => {
      if (window.__gps && typeof window.__gps.configure === 'function') {
        window.__gps.configure(hints);
      }
    }, domHints);
    return true;
  }
  return false;
}

export async function injectDomRadar(page, gpsHome, options = {}) {
  const home = gpsHome || resolveWebsiteGpsHome(options);
  const domHints = await resolveDomHintsForInjection(page, home, options);
  const already = await page.evaluate(() => Boolean(window.__gps && typeof window.__gps.audit === 'function'));
  if (already) {
    if (domHints) {
      await applyDomHintsToPage(page, domHints);
      return { injected: false, reused: true, configured: true };
    }
    return { injected: false, reused: true };
  }
  const src = await loadSiteText(home, 'core/dom_radar.js');
  await evalTopLevelScript(page, src, { returnByValue: false, awaitPromise: false });
  const ok = await page.evaluate(() => Boolean(window.__gps && typeof window.__gps.audit === 'function'));
  if (!ok) {
    throw new Error('Failed to inject WebsiteGPS core/dom_radar.js: window.__gps not detected');
  }
  if (domHints) {
    await applyDomHintsToPage(page, domHints);
    return { injected: true, reused: false, configured: true };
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
      ...(!settled ? { error: res?.reason || 'settle_failed' } : {}),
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
  const registry = options.registry ?? loadRegistrySync(home);
  const report = envGuard.evaluateEnvSignals(signals || {}, {
    region: options.region || 'auto',
    expectedRegion: options.expectedRegion || '',
    locale_region: options.locale_region || options.siteMeta?.locale_region || '',
    site: options.site || '',
    registry,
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

const CDP_MODIFIER_BITS = Object.freeze({
  alt: 1,
  control: 2,
  ctrl: 2,
  meta: 4,
  cmd: 4,
  command: 4,
  shift: 8,
});

const CDP_SPECIAL_KEYS = Object.freeze({
  Enter: Object.freeze({ key: 'Enter', code: 'Enter', vk: 13, text: '\r', unmodifiedText: '\r' }),
  '\n': Object.freeze({ key: 'Enter', code: 'Enter', vk: 13, text: '\r', unmodifiedText: '\r' }),
  '\r': Object.freeze({ key: 'Enter', code: 'Enter', vk: 13, text: '\r', unmodifiedText: '\r' }),
  Tab: Object.freeze({ key: 'Tab', code: 'Tab', vk: 9 }),
  '\t': Object.freeze({ key: 'Tab', code: 'Tab', vk: 9 }),
  Backspace: Object.freeze({ key: 'Backspace', code: 'Backspace', vk: 8 }),
  Delete: Object.freeze({ key: 'Delete', code: 'Delete', vk: 46 }),
  Escape: Object.freeze({ key: 'Escape', code: 'Escape', vk: 27 }),
  Esc: Object.freeze({ key: 'Escape', code: 'Escape', vk: 27 }),
  Space: Object.freeze({ key: ' ', code: 'Space', vk: 32, text: ' ', unmodifiedText: ' ' }),
  ' ': Object.freeze({ key: ' ', code: 'Space', vk: 32, text: ' ', unmodifiedText: ' ' }),
  ArrowLeft: Object.freeze({ key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 }),
  ArrowUp: Object.freeze({ key: 'ArrowUp', code: 'ArrowUp', vk: 38 }),
  ArrowRight: Object.freeze({ key: 'ArrowRight', code: 'ArrowRight', vk: 39 }),
  ArrowDown: Object.freeze({ key: 'ArrowDown', code: 'ArrowDown', vk: 40 }),
  Home: Object.freeze({ key: 'Home', code: 'Home', vk: 36 }),
  End: Object.freeze({ key: 'End', code: 'End', vk: 35 }),
  PageUp: Object.freeze({ key: 'PageUp', code: 'PageUp', vk: 33 }),
  PageDown: Object.freeze({ key: 'PageDown', code: 'PageDown', vk: 34 }),
  Insert: Object.freeze({ key: 'Insert', code: 'Insert', vk: 45 }),
  Shift: Object.freeze({ key: 'Shift', code: 'ShiftLeft', vk: 16, modifierBit: 8 }),
  Control: Object.freeze({ key: 'Control', code: 'ControlLeft', vk: 17, modifierBit: 2 }),
  Ctrl: Object.freeze({ key: 'Control', code: 'ControlLeft', vk: 17, modifierBit: 2 }),
  Alt: Object.freeze({ key: 'Alt', code: 'AltLeft', vk: 18, modifierBit: 1 }),
  Meta: Object.freeze({ key: 'Meta', code: 'MetaLeft', vk: 91, modifierBit: 4 }),
  Command: Object.freeze({ key: 'Meta', code: 'MetaLeft', vk: 91, modifierBit: 4 }),
  Cmd: Object.freeze({ key: 'Meta', code: 'MetaLeft', vk: 91, modifierBit: 4 }),
});

const CDP_US_PUNCTUATION = Object.freeze({
  '-': Object.freeze({ code: 'Minus', vk: 189, unmodified: '-' }),
  '=': Object.freeze({ code: 'Equal', vk: 187, unmodified: '=' }),
  '[': Object.freeze({ code: 'BracketLeft', vk: 219, unmodified: '[' }),
  ']': Object.freeze({ code: 'BracketRight', vk: 221, unmodified: ']' }),
  '\\': Object.freeze({ code: 'Backslash', vk: 220, unmodified: '\\' }),
  ';': Object.freeze({ code: 'Semicolon', vk: 186, unmodified: ';' }),
  "'": Object.freeze({ code: 'Quote', vk: 222, unmodified: "'" }),
  '`': Object.freeze({ code: 'Backquote', vk: 192, unmodified: '`' }),
  ',': Object.freeze({ code: 'Comma', vk: 188, unmodified: ',' }),
  '.': Object.freeze({ code: 'Period', vk: 190, unmodified: '.' }),
  '/': Object.freeze({ code: 'Slash', vk: 191, unmodified: '/' }),
  '!': Object.freeze({ code: 'Digit1', vk: 49, unmodified: '1', shift: true }),
  '@': Object.freeze({ code: 'Digit2', vk: 50, unmodified: '2', shift: true }),
  '#': Object.freeze({ code: 'Digit3', vk: 51, unmodified: '3', shift: true }),
  '$': Object.freeze({ code: 'Digit4', vk: 52, unmodified: '4', shift: true }),
  '%': Object.freeze({ code: 'Digit5', vk: 53, unmodified: '5', shift: true }),
  '^': Object.freeze({ code: 'Digit6', vk: 54, unmodified: '6', shift: true }),
  '&': Object.freeze({ code: 'Digit7', vk: 55, unmodified: '7', shift: true }),
  '*': Object.freeze({ code: 'Digit8', vk: 56, unmodified: '8', shift: true }),
  '(': Object.freeze({ code: 'Digit9', vk: 57, unmodified: '9', shift: true }),
  ')': Object.freeze({ code: 'Digit0', vk: 48, unmodified: '0', shift: true }),
  '_': Object.freeze({ code: 'Minus', vk: 189, unmodified: '-', shift: true }),
  '+': Object.freeze({ code: 'Equal', vk: 187, unmodified: '=', shift: true }),
  '{': Object.freeze({ code: 'BracketLeft', vk: 219, unmodified: '[', shift: true }),
  '}': Object.freeze({ code: 'BracketRight', vk: 221, unmodified: ']', shift: true }),
  '|': Object.freeze({ code: 'Backslash', vk: 220, unmodified: '\\', shift: true }),
  ':': Object.freeze({ code: 'Semicolon', vk: 186, unmodified: ';', shift: true }),
  '"': Object.freeze({ code: 'Quote', vk: 222, unmodified: "'", shift: true }),
  '~': Object.freeze({ code: 'Backquote', vk: 192, unmodified: '`', shift: true }),
  '<': Object.freeze({ code: 'Comma', vk: 188, unmodified: ',', shift: true }),
  '>': Object.freeze({ code: 'Period', vk: 190, unmodified: '.', shift: true }),
  '?': Object.freeze({ code: 'Slash', vk: 191, unmodified: '/', shift: true }),
});

function resolveCdpModifiers(modifiers) {
  if (typeof modifiers === 'number' && Number.isFinite(modifiers)) {
    return Math.trunc(modifiers) & 15;
  }
  const items = Array.isArray(modifiers)
    ? modifiers
    : typeof modifiers === 'string' && modifiers.trim()
      ? modifiers.split(/[+,|\s]+/)
      : [];
  let mask = 0;
  for (const item of items) {
    const bit = CDP_MODIFIER_BITS[String(item || '').trim().toLowerCase()];
    if (bit) mask |= bit;
  }
  return mask;
}

function resolveCdpKeyDescriptor(rawKey, extraModifiers = 0) {
  if (rawKey === null || rawKey === undefined) return null;
  const str = String(rawKey);
  if (!str) return null;
  const baseMods = resolveCdpModifiers(extraModifiers);

  if (Object.prototype.hasOwnProperty.call(CDP_SPECIAL_KEYS, str)) {
    const spec = CDP_SPECIAL_KEYS[str];
    return {
      key: spec.key,
      code: spec.code,
      vk: spec.vk,
      text: spec.text,
      unmodifiedText: spec.unmodifiedText,
      modifiers: baseMods | (spec.modifierBit || 0),
      nonAscii: false,
    };
  }

  if (str.length === 1) {
    const codePoint = str.charCodeAt(0);
    if (codePoint >= 65 && codePoint <= 90) {
      return {
        key: str,
        code: `Key${str}`,
        vk: codePoint,
        text: str,
        unmodifiedText: str.toLowerCase(),
        modifiers: baseMods | 8,
        nonAscii: false,
      };
    }
    if (codePoint >= 97 && codePoint <= 122) {
      const upper = str.toUpperCase();
      return {
        key: str,
        code: `Key${upper}`,
        vk: upper.charCodeAt(0),
        text: str,
        unmodifiedText: str,
        modifiers: baseMods,
        nonAscii: false,
      };
    }
    if (codePoint >= 48 && codePoint <= 57) {
      return {
        key: str,
        code: `Digit${str}`,
        vk: codePoint,
        text: str,
        unmodifiedText: str,
        modifiers: baseMods,
        nonAscii: false,
      };
    }
    if (Object.prototype.hasOwnProperty.call(CDP_US_PUNCTUATION, str)) {
      const p = CDP_US_PUNCTUATION[str];
      return {
        key: str,
        code: p.code,
        vk: p.vk,
        text: str,
        unmodifiedText: p.unmodified,
        modifiers: baseMods | (p.shift ? 8 : 0),
        nonAscii: false,
      };
    }
    if (codePoint >= 0x20 && codePoint <= 0x7e) {
      return {
        key: str,
        code: '',
        vk: codePoint,
        text: str,
        unmodifiedText: str,
        modifiers: baseMods,
        nonAscii: false,
      };
    }
  }

  return {
    key: str,
    code: '',
    vk: 0,
    text: str,
    unmodifiedText: str,
    modifiers: baseMods,
    nonAscii: true,
  };
}

/**
 * Create a native CDP input adapter (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`,
 * `Input.insertText`) for `core/human_motion.mjs#createMotionDriver`.
 * Supports mouse arcs, wheel notches, ASCII CHI keystrokes (`typeChar`), CJK IME chunk
 * insertion (`insertText`), and explicit key helpers (`keyDown`, `keyUp`, `pressKey`).
 * Falls back safely when `page.cdp` is unavailable (e.g., Playwright `page.keyboard` or offline mocks).
 */
export function createCdpMotionAdapter(page, options = {}) {
  const hasCdp = Boolean(page && typeof page.cdp === 'function');
  const hasKeyboard = Boolean(page && page.keyboard && typeof page.keyboard === 'object');
  const sleepFn = options.sleepFn || ((ms) => new Promise((r) => setTimeout(r, Math.max(0, Math.round(ms)))));
  const defaultNewlineAsEnter = Boolean(options.newlineAsEnter);
  let lastX = 0;
  let lastY = 0;

  async function keyDown(key, opts = {}) {
    const desc = resolveCdpKeyDescriptor(key, opts.modifiers);
    if (!desc) return;
    const hasNonShiftMod = (desc.modifiers & (1 | 2 | 4)) !== 0;
    const emitText = !hasNonShiftMod && typeof desc.text === 'string' && desc.text.length > 0 && opts.text !== false;
    if (hasCdp) {
      const params = {
        type: emitText ? 'keyDown' : 'rawKeyDown',
        key: desc.key,
        modifiers: desc.modifiers,
      };
      if (desc.code) params.code = desc.code;
      if (desc.vk) {
        params.windowsVirtualKeyCode = desc.vk;
        params.nativeVirtualKeyCode = desc.vk;
      }
      if (emitText) {
        params.text = desc.text;
        params.unmodifiedText = desc.unmodifiedText ?? desc.text;
      }
      await page.cdp('Input.dispatchKeyEvent', params);
    } else if (hasKeyboard && typeof page.keyboard.down === 'function') {
      await page.keyboard.down(desc.key);
    }
  }

  async function keyUp(key, opts = {}) {
    const desc = resolveCdpKeyDescriptor(key, opts.modifiers);
    if (!desc) return;
    if (hasCdp) {
      const params = {
        type: 'keyUp',
        key: desc.key,
        modifiers: desc.modifiers,
      };
      if (desc.code) params.code = desc.code;
      if (desc.vk) {
        params.windowsVirtualKeyCode = desc.vk;
        params.nativeVirtualKeyCode = desc.vk;
      }
      await page.cdp('Input.dispatchKeyEvent', params);
    } else if (hasKeyboard && typeof page.keyboard.up === 'function') {
      await page.keyboard.up(desc.key);
    }
  }

  async function pressKey(key, opts = {}) {
    const desc = resolveCdpKeyDescriptor(key, opts.modifiers);
    if (!desc) return;
    const holdRaw = Number(opts.holdMs);
    const holdMs = Number.isFinite(holdRaw) ? Math.max(0, Math.round(holdRaw)) : 0;
    await keyDown(key, opts);
    if (holdMs > 0) await sleepFn(holdMs);
    await keyUp(key, opts);
  }

  async function insertText(text, opts = {}) {
    if (text === null || text === undefined) return;
    const str = String(text);
    if (!str) return;
    const newlineAsEnter = opts.newlineAsEnter !== undefined ? Boolean(opts.newlineAsEnter) : defaultNewlineAsEnter;
    if (newlineAsEnter && /[\r\n]/.test(str)) {
      const lines = str.split(/\r\n|\r|\n/);
      const enterHoldMs = Number.isFinite(Number(opts.enterHoldMs)) ? Math.max(0, Math.round(Number(opts.enterHoldMs))) : 35;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i]) {
          await insertText(lines[i], { ...opts, newlineAsEnter: false });
        }
        if (i < lines.length - 1) {
          await pressKey('Enter', { holdMs: enterHoldMs });
        }
      }
      return;
    }
    if (hasCdp) {
      await page.cdp('Input.insertText', { text: str });
    } else if (hasKeyboard && typeof page.keyboard.insertText === 'function') {
      await page.keyboard.insertText(str);
    } else if (hasKeyboard && typeof page.keyboard.type === 'function') {
      await page.keyboard.type(str);
    }
  }

  async function typeChar(char, opts = {}) {
    if (char === null || char === undefined) return;
    const str = String(char);
    if (!str) return;
    const desc = resolveCdpKeyDescriptor(str, opts.modifiers);
    if (!desc || desc.nonAscii) {
      await insertText(str, opts);
      return;
    }
    await pressKey(str, opts);
  }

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
    keyDown,
    keyUp,
    pressKey,
    insertText,
    typeChar,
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
