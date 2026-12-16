/**
 * WebsiteGPS Read-Only Shared Bridge Utilities (`core/bridge_utils.mjs`)
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EXIT_CODES } from './errors.mjs';
import { buildRadarConfigureScript, hasDomHints } from './radar_loader.mjs';

export const SELF_GPS_HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EXIT_OK = EXIT_CODES.SUCCESS;
export const EXIT_FAILURE = EXIT_CODES.EVAL_ERROR;
export const EXIT_ARGUMENT_ERROR = EXIT_CODES.ARGUMENT_ERROR;
export const EXIT_EMPTY_RESULT = EXIT_CODES.EMPTY_RESULT;
export const EXIT_AUTH_REQUIRED = EXIT_CODES.AUTH_REQUIRED;
export const EXIT_SECURITY_BLOCK = EXIT_CODES.SECURITY_BLOCK;
export const MINIMAL_CORE_FILES = Object.freeze(['core/cli.mjs', 'core/dom_radar.js']);
export const REQUIRED_CORE_FILES = Object.freeze([
  'core/dom_radar.js', 'core/bridge_utils.mjs', 'core/env_guard.mjs',
  'core/env_probe.js', 'core/human_motion.mjs', 'core/errors.mjs', 'core/cli.mjs',
]);

const expandHome = (raw, home = os.homedir()) => {
  const s = String(raw || '').trim();
  return !s ? '' : s === '~' ? home : s.startsWith('~/') || s.startsWith('~\\') ? path.join(home, s.slice(2)) : s;
};

export function isValidWebsiteGpsDir(dirPath, requiredFiles = REQUIRED_CORE_FILES) {
  if (!dirPath) return false;
  try {
    if (!fs.statSync(dirPath).isDirectory()) return false;
    const markers = Array.isArray(requiredFiles) && requiredFiles.length ? requiredFiles : MINIMAL_CORE_FILES;
    return markers.every((rel) => fs.existsSync(path.join(dirPath, ...String(rel).split('/'))));
  } catch { return false; }
}

export function resolveWebsiteGpsHome(options = {}) {
  const env = options.env || process.env;
  const homeDir = options.homeDir || env?.HOME || env?.USERPROFILE || os.homedir();
  const req = options.requiredFiles || REQUIRED_CORE_FILES;
  const cands = [
    options.home && path.resolve(expandHome(options.home, homeDir)),
    env?.WEBSITEGPS_HOME?.trim() && path.resolve(expandHome(env.WEBSITEGPS_HOME, homeDir)),
    env?.SKILLS_MANAGER_ROOT?.trim() && path.resolve(expandHome(env.SKILLS_MANAGER_ROOT, homeDir), 'websitegps'),
    ...['.skills-manager/skills', '.gemini/config/skills', '.codex/skills', '.cursor/skills', '.agents/skills'].map((p) => path.join(homeDir, ...p.split('/'), 'websitegps')),
    options.repoRoot && path.resolve(expandHome(options.repoRoot, homeDir), '..', 'websitegps'),
    options.allowSelfFallback !== false && SELF_GPS_HOME,
  ].filter(Boolean);
  for (const cand of new Set(cands.map((c) => path.resolve(c)))) if (isValidWebsiteGpsDir(cand, req)) return cand;
  throw new Error('Unable to locate WebsiteGPS skill directory (missing required core modules).');
}

export function resolveSiteAssetPath(gpsHome, relPath) {
  if (!gpsHome || typeof gpsHome !== 'string') throw new Error('WebsiteGPS home directory is required');
  const raw = String(relPath || '');
  if (!raw || raw.includes('\0')) throw new Error(`Illegal WebsiteGPS asset path: ${relPath}`);
  if (path.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw)) throw new Error(`Illegal WebsiteGPS asset path (absolute path blocked): ${relPath}`);
  const segs = raw.replace(/\\/g, '/').split('/').filter(Boolean);
  if (!segs.length || segs.includes('..')) throw new Error(`Illegal WebsiteGPS asset path (traversal blocked): ${relPath}`);
  const root = path.resolve(gpsHome);
  const full = path.resolve(root, ...segs);
  const rel = path.relative(root, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Illegal WebsiteGPS asset path (traversal blocked): ${relPath}`);
  if (fs.existsSync(root) && fs.existsSync(full)) {
    const rRel = path.relative(fs.realpathSync(root), fs.realpathSync(full));
    if (!rRel || rRel.startsWith('..') || path.isAbsolute(rRel)) throw new Error(`Illegal WebsiteGPS asset path (symlink escape blocked): ${relPath}`);
  }
  return full;
}

export const loadSiteText = (gpsHome, relPath) => fsp.readFile(resolveSiteAssetPath(gpsHome, relPath), 'utf8');
export const loadSiteJson = async (gpsHome, relPath) => JSON.parse(await loadSiteText(gpsHome, relPath));

export function collectPageLocators(pageObj) {
  const merged = {};
  const pageHint = pageObj?.root_hint || null;
  const attach = (src, section, ovHint = null) => {
    const hint = ovHint || pageHint;
    for (const [k, v] of Object.entries(src || {})) {
      if (v && typeof v === 'object') merged[k] = hint && !v.root_hint ? { ...v, root_hint: hint, _section: section } : { ...v, _section: section };
    }
  };
  attach(pageObj?.locators, 'locators');
  for (const [oName, o] of Object.entries(pageObj?.overlays || {})) attach(o?.locators, `overlays.${oName}`, o?.root_hint || null);
  return merged;
}

export function extractRejectedSelectors(input) {
  if (!input || typeof input !== 'object') return [];
  if (Array.isArray(input.rejected) || input.primary) {
    return (input.rejected || []).map((e) => String(typeof e === 'string' ? e : e?.selector || e?.signature || e?.reason || '').trim()).filter(Boolean);
  }
  const out = {};
  const scan = (locs) => {
    for (const [k, def] of Object.entries(locs || {})) {
      const list = extractRejectedSelectors(def);
      if (list.length) out[k] = list;
    }
  };
  if (input.shared_locators) scan(input.shared_locators);
  if (input.pages && typeof input.pages === 'object') { for (const pg of Object.values(input.pages)) scan(collectPageLocators(pg)); return out; }
  scan(collectPageLocators(input));
  return out;
}

export function listSites(gpsHome = SELF_GPS_HOME) {
  const root = resolveSiteAssetPath(gpsHome, 'sites');
  if (!fs.existsSync(root)) return [];
  const ids = [];
  const walk = (dir, rel = []) => {
    if (rel.length > 3) return;
    if (rel.length && fs.existsSync(path.join(dir, 'selectors.json'))) { ids.push(rel.join('/')); return; }
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ent.isDirectory()) walk(path.join(dir, ent.name), [...rel, ent.name]);
    }
  };
  walk(root);
  return ids.sort();
}

export async function loadSite(gpsHome, siteId) {
  const home = gpsHome || resolveWebsiteGpsHome();
  const cleanId = String(siteId || '').trim().replace(/^\/+|\/+$/g, '');
  const raw = await loadSiteJson(home, `sites/${cleanId}/selectors.json`);
  const shared = raw.shared_locators && typeof raw.shared_locators === 'object' ? { ...raw.shared_locators } : {};
  const locators = { ...shared };
  const pages = {};
  for (const [pid, pObj] of Object.entries(raw.pages || {})) {
    const urls = Array.isArray(pObj?.urls) ? pObj.urls : Array.isArray(pObj?.url_patterns) ? pObj.url_patterns : [];
    const pageLocs = collectPageLocators(pObj);
    pages[pid] = { urls, url_patterns: urls, root_hint: pObj?.root_hint || null, overlays: pObj?.overlays || {}, locators: pageLocs };
    Object.assign(locators, pageLocs);
  }
  const domHints = hasDomHints(raw.dom_hints) ? raw.dom_hints : null;
  return {
    id: raw.id || cleanId, domains: Array.isArray(raw.domains) ? raw.domains : [],
    locale_region: raw.locale_region || null, multi_locale: raw.multi_locale === true,
    path_prefixes: Array.isArray(raw.path_prefixes) ? raw.path_prefixes : ['/'],
    auth: raw.auth && typeof raw.auth === 'object' ? raw.auth : {},
    dom_hints: domHints, domHints, shared_locators: shared, pages, locators,
  };
}

export const loadSiteGuide = (gpsHome, siteId) =>
  loadSiteText(gpsHome || resolveWebsiteGpsHome(), `sites/${String(siteId || '').trim().replace(/^\/+|\/+$/g, '')}/GUIDE.md`);

export async function loadWebsiteGpsCore(gpsHome, options = {}) {
  const home = gpsHome || resolveWebsiteGpsHome(options);
  const imp = (rel) => import(pathToFileURL(resolveSiteAssetPath(home, rel)).href);
  const [envGuard, humanMotion, domRadarSource, envProbeSource] = await Promise.all([
    imp('core/env_guard.mjs'), imp('core/human_motion.mjs'),
    loadSiteText(home, 'core/dom_radar.js'), loadSiteText(home, 'core/env_probe.js'),
  ]);
  return { home, envGuard, humanMotion, domRadarSource, envProbeSource };
}

// ── Sensitive URL / Text / Object Redaction ─────────────────────────────────
const SENSITIVE_QUERY_KEYS = new Set(['token', 'ticket', 'code', 'otp', 'auth', 'access_token', 'refresh_token', 'signcode', 'secret', 'appsecret', 'session', 'sessdata', 'bili_jct', 'cookie']);
const SENSITIVE_FIELD_RE = /^(?:token|ticket|cookie|cookies|otp|sms_otp|auth|access_token|refresh_token|secret|appsecret|appid|password|sessdata|bili_jct|signcode)$/i;

export function sanitizeUrlForLog(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    for (const k of Array.from(u.searchParams.keys())) if (SENSITIVE_QUERY_KEYS.has(k.toLowerCase())) u.searchParams.set(k, '[REDACTED]');
    return u.toString();
  } catch { return s.replace(/([?&](?:token|ticket|access_token|signCode|otp|code|secret|cookie)=)[^&#\s]+/gi, '$1[REDACTED]'); }
}

export function redactSensitiveText(input) {
  const out = String(input ?? '');
  return out
    ? out
        .replace(/([?&](?:token|ticket|access_token|refresh_token|signCode|otp|code|secret|cookie)=)[^&#\s"']+/gi, '$1[REDACTED]')
        .replace(/((?:Bearer|Cookie|Authorization)\s*[:=]\s*)[^\r\n;"']+/gi, '$1[REDACTED]')
        .replace(/("(?:token|access_token|secret|appsecret|cookie|otp)"\s*:\s*")[^"]+(")/gi, '$1[REDACTED]$2')
    : out;
}

export function redactDeep(value) {
  if (typeof value === 'string') return redactSensitiveText(value);
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SENSITIVE_FIELD_RE.test(k) ? '[REDACTED]' : redactDeep(v)]));
  }
  return value;
}

// ── Pure-Memory Auth Redirect Detection ─────────────────────────────────────
const LOCALE_SEG_RE = /^[a-z]{2,3}(?:[-_][A-Za-z]{2,4})?(?:[-_][A-Za-z0-9]{2,4})?$/;
const KNOWN_LOCALES = new Set(['en', 'zh', 'ja', 'ko', 'fr', 'de', 'es', 'pt', 'it', 'ru', 'ar', 'hi', 'vi', 'th', 'id', 'ms', 'nl', 'pl', 'tr', 'uk', 'sv', 'da', 'fi', 'no', 'cs', 'he']);
const SAME_HOST_AUTH_PATH_RE = /(?:^|\/|-|_)(login|signin|passport|sso|oauth|auth)(?:$|\/|-|_)/i;

const hostMatchesRule = (hostname, rule) => {
  const h = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  const r = String(rule || '').trim().toLowerCase().replace(/\.$/, '');
  return Boolean(h && r) && (h === r || (r.startsWith('*.') && (h.endsWith(r.slice(1)) || h === r.slice(2))));
};
const normAuthPath = (p) => {
  const t = String(p || '').trim().toLowerCase();
  if (!t) return '';
  const s = t.startsWith('/') ? t : `/${t}`;
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
};

export function isAuthRedirectUrl(rawUrl, rules) {
  const noAuth = { authRequired: false, exitCode: EXIT_OK, reason: null, matchedHost: null, matchedPath: null };
  if (!rawUrl || !rules || typeof rules !== 'object') return noAuth;
  let parsedRaw;
  try { parsedRaw = new URL(String(rawUrl).trim()); } catch { return noAuth; }

  const normUrl = new URL(parsedRaw.toString());
  const segs = normUrl.pathname.split('/');
  if (segs[1] && LOCALE_SEG_RE.test(segs[1])) {
    const base = segs[1].toLowerCase().split(/[-_]/)[0];
    if (KNOWN_LOCALES.has(base) && (segs[1].includes('-') || segs[1].includes('_') || segs[1].length === 2)) {
      segs.splice(1, 1);
      normUrl.pathname = segs.join('/') || '/';
    }
  }
  const hostname = String(normUrl.hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!hostname) return noAuth;

  const authHosts = rules.auth?.hosts || rules.auth_redirect_hosts || rules.authRedirectHosts || [];
  const authPaths = rules.auth?.paths || rules.auth_redirect_paths || rules.authRedirectPaths || [];
  const domains = Array.isArray(rules.domains) ? rules.domains : [];
  if (!authHosts.length && !authPaths.length) return noAuth;

  const candPaths = normUrl.pathname === parsedRaw.pathname ? [normUrl.pathname || '/'] : [normUrl.pathname || '/', parsedRaw.pathname || '/'];
  const matchPath = () => authPaths.find((rule) => {
    const nr = normAuthPath(rule);
    return Boolean(nr) && candPaths.some((p) => { const np = normAuthPath(p || '/'); return np === nr || (nr === '/' ? np.startsWith('/') : np.startsWith(`${nr}/`)); });
  }) || null;

  if (domains.length > 0 && domains.some((d) => hostMatchesRule(hostname, d))) {
    const mp = matchPath();
    if (mp) return { authRequired: true, exitCode: EXIT_AUTH_REQUIRED, reason: `Matched auth path "${mp}" on ${hostname}`, matchedHost: null, matchedPath: mp };
    const mh = authHosts.find((h) => hostMatchesRule(hostname, h));
    if (mh && candPaths.some((p) => SAME_HOST_AUTH_PATH_RE.test(p))) {
      return { authRequired: true, exitCode: EXIT_AUTH_REQUIRED, reason: `Matched same-host auth host "${mh}" on ${normUrl.pathname}`, matchedHost: hostname, matchedPath: null };
    }
    return noAuth;
  }
  const mh = authHosts.find((h) => hostMatchesRule(hostname, h));
  if (mh) return { authRequired: true, exitCode: EXIT_AUTH_REQUIRED, reason: `Matched auth host "${mh}"`, matchedHost: hostname, matchedPath: null };
  if (!domains.length) {
    const mp = matchPath();
    if (mp) return { authRequired: true, exitCode: EXIT_AUTH_REQUIRED, reason: `Matched auth path "${mp}"`, matchedHost: null, matchedPath: mp };
  }
  return noAuth;
}

// ── Top-Level CDP Injection, Settle, Env Check & Motion Adapter ─────────────
export async function evalTopLevelScript(page, scriptSource, options = {}) {
  if (page && typeof page.cdp === 'function') {
    const res = await page.cdp('Runtime.evaluate', { expression: scriptSource, awaitPromise: Boolean(options.awaitPromise), returnByValue: Boolean(options.returnByValue) });
    if (res?.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'CDP Runtime.evaluate exception');
    return options.returnByValue ? res?.result?.value : res;
  }
  // eslint-disable-next-line no-new-func
  if (page && typeof page.evaluate === 'function') return page.evaluate((src) => new Function(src)(), scriptSource);
  throw new Error('Page driver supports neither page.cdp nor page.evaluate');
}

export function injectScriptSource(page, source, options = {}) {
  if (!source || typeof source !== 'string') throw new Error('Script source string is required');
  return evalTopLevelScript(page, source, options);
}

const siteIndexCache = new Map();
function loadSiteIndexSync(gpsHome) {
  try {
    const root = resolveSiteAssetPath(gpsHome, 'sites');
    if (siteIndexCache.has(root)) return siteIndexCache.get(root);
    const entries = listSites(gpsHome).map((id) => {
      try { return JSON.parse(fs.readFileSync(path.join(root, ...id.split('/'), 'selectors.json'), 'utf8')); } catch { return null; }
    }).filter(Boolean);
    siteIndexCache.set(root, entries);
    return entries;
  } catch { return []; }
}

async function resolveDomHints(page, home, opts = {}) {
  if (opts.domHints !== undefined) return hasDomHints(opts.domHints) ? opts.domHints : null;
  if (opts.dom_hints !== undefined) return hasDomHints(opts.dom_hints) ? opts.dom_hints : null;
  const fromObj = opts.site?.dom_hints ?? opts.site?.domHints ?? null;
  if (hasDomHints(fromObj)) return fromObj;
  const siteId = String(opts.siteId || '').trim().toLowerCase();
  if (siteId) {
    const hit = loadSiteIndexSync(home).find((e) => String(e.id || '').toLowerCase() === siteId);
    return hit && hasDomHints(hit.dom_hints) ? hit.dom_hints : null;
  }
  if (opts.autoConfigure !== false && typeof page?.url === 'function') {
    let cur = '';
    try { cur = String((await page.url()) || ''); } catch {}
    let u;
    try { u = /^https?:/i.test(cur) ? new URL(cur) : null; } catch { u = null; }
    if (u) {
      const host = u.hostname.toLowerCase(); const pth = u.pathname || '/';
      let best = null;
      for (const e of loadSiteIndexSync(home)) {
        if (!Array.isArray(e.domains) || !e.domains.some((d) => hostMatchesRule(host, d))) continue;
        const prefs = Array.isArray(e.path_prefixes) && e.path_prefixes.length ? e.path_prefixes : ['/'];
        let bp = -1;
        for (const p of prefs) if (p === '/' || pth === p || pth.startsWith(p.endsWith('/') ? p : `${p}/`)) bp = Math.max(bp, p.length);
        if (bp >= 0) { const sc = (e.domains.includes(host) ? 1000 : 0) + bp; if (!best || sc > best.sc) best = { sc, e }; }
      }
      return best?.e && hasDomHints(best.e.dom_hints) ? best.e.dom_hints : null;
    }
  }
  return null;
}

export async function injectDomRadar(page, gpsHome, options = {}) {
  const home = gpsHome || resolveWebsiteGpsHome(options);
  const domHints = await resolveDomHints(page, home, options);
  const apply = async () => {
    if (!hasDomHints(domHints)) return false;
    if (typeof page.cdp === 'function') await evalTopLevelScript(page, buildRadarConfigureScript(domHints));
    else if (typeof page.evaluate === 'function') await page.evaluate((h) => { if (window.__gps && typeof window.__gps.configure === 'function') window.__gps.configure(h); }, domHints);
    return true;
  };
  if (await page.evaluate(() => Boolean(window.__gps && typeof window.__gps.audit === 'function'))) {
    return (await apply()) ? { injected: false, reused: true, configured: true } : { injected: false, reused: true };
  }
  await evalTopLevelScript(page, await loadSiteText(home, 'core/dom_radar.js'));
  if (!(await page.evaluate(() => Boolean(window.__gps && typeof window.__gps.audit === 'function')))) {
    throw new Error('Failed to inject WebsiteGPS core/dom_radar.js: window.__gps not detected');
  }
  return (await apply()) ? { injected: true, reused: false, configured: true } : { injected: true, reused: false };
}

export async function waitForDomSettle(page, options = {}) {
  const start = Date.now();
  const quietMs = Number.isFinite(Number(options.quietMs)) ? Math.max(10, Math.min(30000, Number(options.quietMs))) : 350;
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Math.max(20, Math.min(120000, Number(options.timeoutMs))) : 5000;
  if (!page || (typeof page.evaluate !== 'function' && typeof page.cdp !== 'function')) throw new Error('Page driver supports neither page.evaluate nor page.cdp');
  const settleOpts = {
    quietMs, timeoutMs,
    ignoreAttributes: options.ignoreAttributes !== undefined ? options.ignoreAttributes : ['style', 'class'],
    ...(typeof (options.root ?? options.rootHint ?? options.root_hint) === 'string' && String(options.root ?? options.rootHint ?? options.root_hint).trim() ? { root: String(options.root ?? options.rootHint ?? options.root_hint).trim() } : {}),
    ...(options.ignoreCharacterData !== undefined ? { ignoreCharacterData: Boolean(options.ignoreCharacterData) } : {}),
    ...(Array.isArray(options.ignoreSelectors) && options.ignoreSelectors.length ? { ignoreSelectors: options.ignoreSelectors.map((s) => String(s || '').trim()).filter(Boolean) } : {}),
    ...(options.includeShadow !== undefined ? { includeShadow: Boolean(options.includeShadow) } : {}),
  };
  if (options.autoInject !== false && typeof page.evaluate === 'function' && !(await page.evaluate(() => Boolean(window.__gps?.settle)))) {
    await injectDomRadar(page, options.gpsHome || options.home || resolveWebsiteGpsHome(options), options);
  }
  let guardTimer = null;
  const invoke = () => typeof page.evaluate === 'function'
    ? page.evaluate((o) => (window.__gps?.settle ? window.__gps.settle(o) : { settled: false, elapsedMs: 0, mutations: 0, ignoredMutations: 0, reason: 'radar_not_injected' }), settleOpts)
    : evalTopLevelScript(page, `window.__gps?.settle ? window.__gps.settle(${JSON.stringify(settleOpts)}) : { settled: false, elapsedMs: 0, mutations: 0, ignoredMutations: 0, reason: 'radar_not_injected' }`, { returnByValue: true, awaitPromise: true });
  try {
    const res = await Promise.race([
      invoke(),
      new Promise((r) => { guardTimer = setTimeout(() => r({ settled: false, elapsedMs: Date.now() - start, mutations: 0, ignoredMutations: 0, reason: 'host_timeout' }), timeoutMs + 2500); }),
    ]);
    const settled = Boolean(res?.settled);
    return {
      ok: settled, settled, elapsedMs: typeof res?.elapsedMs === 'number' ? res.elapsedMs : Date.now() - start,
      mutations: typeof res?.mutations === 'number' ? res.mutations : 0, ignoredMutations: typeof res?.ignoredMutations === 'number' ? res.ignoredMutations : 0,
      ...(typeof res?.observedRoots === 'number' ? { observedRoots: res.observedRoots } : {}),
      ...(res?.reason ? { reason: res.reason } : {}), ...(!settled ? { error: res?.reason || 'settle_failed' } : {}),
    };
  } catch (err) {
    return { ok: false, settled: false, elapsedMs: Date.now() - start, mutations: 0, ignoredMutations: 0, reason: 'eval_error', error: redactSensitiveText(err?.message || String(err)) };
  } finally { if (guardTimer !== null) clearTimeout(guardTimer); }
}

export async function runPageEnvCheck(page, gpsHome, options = {}) {
  const home = gpsHome || resolveWebsiteGpsHome(options);
  const envGuard = await import(pathToFileURL(resolveSiteAssetPath(home, 'core/env_guard.mjs')).href);
  const signals = await evalTopLevelScript(page, envGuard.getEnvProbeScript(), { returnByValue: true });
  const report = envGuard.evaluateEnvSignals(signals || {}, {
    region: options.region || 'auto', expectedRegion: options.expectedRegion || '',
    locale_region: options.locale_region || options.siteMeta?.locale_region || '',
    site: options.site || '', registry: options.registry ?? loadSiteIndexSync(home),
    strict: Boolean(options.strict), env: options.env || process.env,
  });
  const norm = (s) => { const l = String(s || 'info').toLowerCase(); return l === 'block' || l === 'critical' ? 'critical' : l === 'warn' || l === 'high' ? 'high' : l; };
  const findings = (report?.findings || []).map((f) => ({ code: f.code || f.id || 'ENV_SIGNAL', severity: norm(f.severity || f.level), message: redactSensitiveText(f.message || f.detail || '') }));
  const criticalCount = findings.filter((f) => f.severity === 'critical').length + (report?.status === 'block' && findings.every((f) => f.severity !== 'critical') ? 1 : 0);
  const highCount = findings.filter((f) => f.severity === 'high').length;
  const mediumCount = findings.filter((f) => f.severity === 'medium').length;
  return { signals: signals || {}, report, fingerprintAudit: { status: criticalCount > 0 ? 'critical' : highCount > 0 || mediumCount > 0 ? 'warn' : 'pass', criticalCount, highCount, mediumCount, findings } };
}

// ── Native CDP Motion & Keyboard Adapter ────────────────────────────────────
const MOD_BITS = { alt: 1, control: 2, ctrl: 2, meta: 4, cmd: 4, command: 4, shift: 8 };
const SPECIAL_KEYS = {
  Enter: ['Enter', 'Enter', 13, '\r'], '\n': ['Enter', 'Enter', 13, '\r'], '\r': ['Enter', 'Enter', 13, '\r'],
  Tab: ['Tab', 'Tab', 9], '\t': ['Tab', 'Tab', 9], Backspace: ['Backspace', 'Backspace', 8], Delete: ['Delete', 'Delete', 46],
  Escape: ['Escape', 'Escape', 27], Esc: ['Escape', 'Escape', 27], Space: [' ', 'Space', 32, ' '], ' ': [' ', 'Space', 32, ' '],
  ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37], ArrowUp: ['ArrowUp', 'ArrowUp', 38], ArrowRight: ['ArrowRight', 'ArrowRight', 39], ArrowDown: ['ArrowDown', 'ArrowDown', 40],
  Home: ['Home', 'Home', 36], End: ['End', 'End', 35], PageUp: ['PageUp', 'PageUp', 33], PageDown: ['PageDown', 'PageDown', 34], Insert: ['Insert', 'Insert', 45],
  Shift: ['Shift', 'ShiftLeft', 16, null, 8], Control: ['Control', 'ControlLeft', 17, null, 2], Ctrl: ['Control', 'ControlLeft', 17, null, 2],
  Alt: ['Alt', 'AltLeft', 18, null, 1], Meta: ['Meta', 'MetaLeft', 91, null, 4], Command: ['Meta', 'MetaLeft', 91, null, 4], Cmd: ['Meta', 'MetaLeft', 91, null, 4],
};
const US_PUNCT = {
  '-': ['Minus', 189, '-'], '=': ['Equal', 187, '='], '[': ['BracketLeft', 219, '['], ']': ['BracketRight', 221, ']'], '\\': ['Backslash', 220, '\\'],
  ';': ['Semicolon', 186, ';'], "'": ['Quote', 222, "'"], '`': ['Backquote', 192, '`'], ',': ['Comma', 188, ','], '.': ['Period', 190, '.'], '/': ['Slash', 191, '/'],
  '!': ['Digit1', 49, '1', 1], '@': ['Digit2', 50, '2', 1], '#': ['Digit3', 51, '3', 1], '$': ['Digit4', 52, '4', 1], '%': ['Digit5', 53, '5', 1],
  '^': ['Digit6', 54, '6', 1], '&': ['Digit7', 55, '7', 1], '*': ['Digit8', 56, '8', 1], '(': ['Digit9', 57, '9', 1], ')': ['Digit0', 48, '0', 1],
  '_': ['Minus', 189, '-', 1], '+': ['Equal', 187, '=', 1], '{': ['BracketLeft', 219, '[', 1], '}': ['BracketRight', 221, ']', 1], '|': ['Backslash', 220, '\\', 1],
  ':': ['Semicolon', 186, ';', 1], '"': ['Quote', 222, "'", 1], '~': ['Backquote', 192, '`', 1], '<': ['Comma', 188, ',', 1], '>': ['Period', 190, '.', 1], '?': ['Slash', 191, '/', 1],
};

function resolveKeyDesc(rawKey, extraMods = 0) {
  if (rawKey == null || rawKey === '') return null;
  const str = String(rawKey);
  const baseMods = typeof extraMods === 'number'
    ? Math.trunc(extraMods) & 15
    : (Array.isArray(extraMods) ? extraMods : String(extraMods || '').split(/[+,|\s]+/)).reduce((m, t) => m | (MOD_BITS[String(t).trim().toLowerCase()] || 0), 0);
  if (Object.prototype.hasOwnProperty.call(SPECIAL_KEYS, str)) {
    const [key, code, vk, text, bit] = SPECIAL_KEYS[str];
    return { key, code, vk, text: text ?? undefined, unmodifiedText: text ?? undefined, modifiers: baseMods | (bit || 0), nonAscii: false };
  }
  if (str.length === 1) {
    const cp = str.charCodeAt(0);
    if (cp >= 65 && cp <= 90) return { key: str, code: `Key${str}`, vk: cp, text: str, unmodifiedText: str.toLowerCase(), modifiers: baseMods | 8, nonAscii: false };
    if (cp >= 97 && cp <= 122) return { key: str, code: `Key${str.toUpperCase()}`, vk: str.toUpperCase().charCodeAt(0), text: str, unmodifiedText: str, modifiers: baseMods, nonAscii: false };
    if (cp >= 48 && cp <= 57) return { key: str, code: `Digit${str}`, vk: cp, text: str, unmodifiedText: str, modifiers: baseMods, nonAscii: false };
    if (Object.prototype.hasOwnProperty.call(US_PUNCT, str)) {
      const [code, vk, unmod, sh] = US_PUNCT[str];
      return { key: str, code, vk, text: str, unmodifiedText: unmod, modifiers: baseMods | (sh ? 8 : 0), nonAscii: false };
    }
    if (cp >= 0x20 && cp <= 0x7e) return { key: str, code: '', vk: cp, text: str, unmodifiedText: str, modifiers: baseMods, nonAscii: false };
  }
  return { key: str, code: '', vk: 0, text: str, unmodifiedText: str, modifiers: baseMods, nonAscii: true };
}

export function createCdpMotionAdapter(page, options = {}) {
  const hasCdp = Boolean(page && typeof page.cdp === 'function');
  const hasKb = Boolean(page?.keyboard && typeof page.keyboard === 'object');
  const sleep = options.sleepFn || ((ms) => new Promise((r) => setTimeout(r, Math.max(0, Math.round(ms)))));
  const defaultNl = Boolean(options.newlineAsEnter);
  let lastX = 0; let lastY = 0;

  const sendKey = async (phase, key, opts = {}) => {
    const d = resolveKeyDesc(key, opts.modifiers);
    if (!d) return;
    const emitText = phase === 'down' && (d.modifiers & 7) === 0 && typeof d.text === 'string' && d.text.length > 0 && opts.text !== false;
    if (hasCdp) {
      const p = { type: phase === 'up' ? 'keyUp' : emitText ? 'keyDown' : 'rawKeyDown', key: d.key, modifiers: d.modifiers };
      if (d.code) p.code = d.code;
      if (d.vk) { p.windowsVirtualKeyCode = d.vk; p.nativeVirtualKeyCode = d.vk; }
      if (emitText) { p.text = d.text; p.unmodifiedText = d.unmodifiedText ?? d.text; }
      await page.cdp('Input.dispatchKeyEvent', p);
    } else if (hasKb) {
      const fn = phase === 'up' ? page.keyboard.up : page.keyboard.down;
      if (typeof fn === 'function') await fn.call(page.keyboard, d.key);
    }
  };
  const keyDown = (k, o) => sendKey('down', k, o);
  const keyUp = (k, o) => sendKey('up', k, o);
  const pressKey = async (k, o = {}) => {
    if (!resolveKeyDesc(k, o.modifiers)) return;
    await keyDown(k, o);
    if (Number.isFinite(Number(o.holdMs)) && Number(o.holdMs) > 0) await sleep(Math.round(Number(o.holdMs)));
    await keyUp(k, o);
  };
  const insertText = async (text, opts = {}) => {
    if (text == null || text === '') return;
    const str = String(text);
    if ((opts.newlineAsEnter ?? defaultNl) && /[\r\n]/.test(str)) {
      const lines = str.split(/\r\n|\r|\n/);
      const holdMs = Number.isFinite(Number(opts.enterHoldMs)) ? Math.max(0, Math.round(Number(opts.enterHoldMs))) : 35;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i]) await insertText(lines[i], { ...opts, newlineAsEnter: false });
        if (i < lines.length - 1) await pressKey('Enter', { holdMs });
      }
      return;
    }
    if (hasCdp) await page.cdp('Input.insertText', { text: str });
    else if (hasKb && typeof page.keyboard.insertText === 'function') await page.keyboard.insertText(str);
    else if (hasKb && typeof page.keyboard.type === 'function') await page.keyboard.type(str);
  };
  const typeChar = (ch, opts = {}) => {
    if (ch == null || ch === '') return Promise.resolve();
    const d = resolveKeyDesc(String(ch), opts.modifiers);
    return !d || d.nonAscii ? insertText(String(ch), opts) : pressKey(String(ch), opts);
  };
  const sendMouse = async (type, { button = 'none', buttons = 0, x = lastX, y = lastY, clickCount } = {}) => {
    lastX = Math.round(x); lastY = Math.round(y);
    if (hasCdp) await page.cdp('Input.dispatchMouseEvent', { type, x: lastX, y: lastY, button, buttons, ...(clickCount !== undefined ? { clickCount } : {}) });
  };
  return {
    sleep,
    move: (x, y) => sendMouse('mouseMoved', { x, y }),
    down: ({ button = 'left', x = lastX, y = lastY } = {}) => sendMouse('mousePressed', { button, buttons: button === 'right' ? 2 : 1, x, y, clickCount: 1 }),
    up: ({ button = 'left', x = lastX, y = lastY } = {}) => sendMouse('mouseReleased', { button, buttons: 0, x, y, clickCount: 1 }),
    async wheel(dx, dy) {
      if (hasCdp) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: lastX || 480, y: lastY || 360, deltaX: Math.round(dx || 0), deltaY: Math.round(dy || 0) });
      else if (page?.evaluate) await page.evaluate((y) => window.scrollBy(0, y), Math.round(dy || 0));
    },
    keyDown, keyUp, pressKey, insertText, typeChar,
  };
}
export const createEgoMotionAdapter = createCdpMotionAdapter;
