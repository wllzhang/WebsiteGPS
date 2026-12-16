#!/usr/bin/env node
/**
 * WebsiteGPS Minimal CLI (`core/cli.mjs`): list | guide | selectors | radar | env-check | doctor | --help
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ERROR_CODES, EXIT_CODES, WebsiteGPSError, createSuccessEnvelope, normalizeError } from './errors.mjs';
import { evaluateEnvSignals, formatEnvReport, getEnvProbeScript } from './env_guard.mjs';
import { getRadarPath, getRadarSource, getRadarStats, loadSiteDomHints } from './radar_loader.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SITES_DIR = path.join(REPO_ROOT, 'sites');
const CORE_FILES = ['core/dom_radar.js', 'core/bridge_utils.mjs', 'core/env_guard.mjs', 'core/env_probe.js', 'core/human_motion.mjs', 'core/errors.mjs', 'core/radar_loader.mjs', 'core/cli.mjs'];
const SECRET_RE = [
  ['bearer_token', /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/], ['private_key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['api_key_prefix', /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{35})\b/], ['local_win_path', /[A-Za-z]:\\(?:Users|code_spaces)\\/],
];
const BLOAT_KEYS = new Set(['fingerprint', 'verify_count', 'probation', 'description', 'hits', 'status', 'allow_methods']);
const HASH_CLASS_RE = /\.(?:css-[a-z0-9]{5,}|sc-[A-Za-z0-9]{5,}|jsx-[0-9]{6,}|[a-zA-Z][a-zA-Z0-9_-]*___[A-Za-z0-9]{5,}|_[a-f0-9]{6,})\b/;
const parseBool = (v) => v === true || (v != null && v !== false && !['false', '0', 'no', 'off', ''].includes(String(v).trim().toLowerCase()));
const sitesDirOf = (f) => (f['sites-dir'] ? path.resolve(String(f['sites-dir'])) : DEFAULT_SITES_DIR);
const okJson = (data) => ({ exitCode: EXIT_CODES.SUCCESS, envelope: createSuccessEnvelope(data) });
const okRaw = (rawOutput, exactRaw = false) => ({ exitCode: EXIT_CODES.SUCCESS, rawOutput, exactRaw, envelope: null });

function parseArgs(argv) {
  const pos = []; const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--') { pos.push(...argv.slice(i + 1)); break; }
    if (t.startsWith('--')) {
      const eq = t.indexOf('=');
      if (eq > 0) flags[t.slice(2, eq)] = t.slice(eq + 1);
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) flags[t.slice(2)] = argv[++i];
      else flags[t.slice(2)] = true;
    } else if (t === '-h') flags.help = true;
    else pos.push(t);
  }
  return { command: pos[0] || '', pos: pos.slice(1), flags };
}

function discoverSites(sitesDir) {
  const out = [];
  if (!fs.existsSync(sitesDir)) return out;
  const walk = (dir, rel = []) => {
    if (rel.length > 3) return;
    const sel = path.join(dir, 'selectors.json');
    if (rel.length && fs.existsSync(sel)) {
      const data = JSON.parse(fs.readFileSync(sel, 'utf8'));
      out.push({ id: data.id || rel.join('/'), relPath: rel.join('/'), dir, data });
      return;
    }
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) if (e.isDirectory()) walk(path.join(dir, e.name), [...rel, e.name]);
  };
  walk(sitesDir);
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function walkFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(full, out); else if (e.isFile()) out.push(full);
  }
  return out;
}

function scanObj(obj, trail = '', bloat = [], hashes = []) {
  if (!obj || typeof obj !== 'object') return { bloat, hashes };
  if (Array.isArray(obj)) { obj.forEach((v, i) => scanObj(v, `${trail}[${i}]`, bloat, hashes)); return { bloat, hashes }; }
  for (const [k, v] of Object.entries(obj)) {
    const next = trail ? `${trail}.${k}` : k;
    if (BLOAT_KEYS.has(k)) bloat.push(next);
    if (k === 'rejected') continue;
    if (k === 'selector' && typeof v === 'string' && HASH_CLASS_RE.test(v)) hashes.push(`${next}: ${v}`);
    else if (v && typeof v === 'object') scanObj(v, next, bloat, hashes);
  }
  return { bloat, hashes };
}

const HELP_TEXT = [
  'WebsiteGPS CLI — Pure W3C/CDP DOM toolkit + static site selector & pitfall atlas',
  'Usage: websitegps <command> [options]',
  '  list [--site <domain>]                         List active sites and pages',
  '  guide <siteId> [--raw]                         Print sites/<siteId>/GUIDE.md',
  '  selectors <siteId> [--page <pageId>] [--raw]   Print selectors.json (or one page)',
  '  radar [--path] [--print] [--minify] [--site <id>] [--raw]',
  '  env-check --signals <file> [--site <id>] [--region <auto|cn|global>] [--strict] [--report]',
  '  doctor                                         Verify core files, 9x2 static sites, and hygiene',
].join('\n');

function cmdList(flags) {
  const f = typeof flags.site === 'string' ? flags.site.trim().toLowerCase() : '';
  const sites = discoverSites(sitesDirOf(flags))
    .filter((e) => !f || e.id.toLowerCase() === f || e.id.toLowerCase().startsWith(`${f}/`))
    .map((e) => ({ id: e.id, domains: e.data.domains || [], locale_region: e.data.locale_region || 'global', pages: Object.keys(e.data.pages || {}) }));
  return okJson({ count: sites.length, sites });
}

function cmdGuide(pos, flags) {
  const id = String(pos[0] || '').trim().replace(/^\/+|\/+$/g, '');
  if (!id) throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Usage: websitegps guide <siteId>');
  const p = path.join(sitesDirOf(flags), ...id.split('/'), 'GUIDE.md');
  if (!fs.existsSync(p)) throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Guide not found: ${id}`);
  const guide = fs.readFileSync(p, 'utf8');
  return parseBool(flags.raw) ? okRaw(guide) : okJson({ id, guide });
}

function cmdSelectors(pos, flags) {
  const id = String(pos[0] || '').trim().replace(/^\/+|\/+$/g, '');
  if (!id) throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Usage: websitegps selectors <siteId> [--page <pageId>]');
  const p = path.join(sitesDirOf(flags), ...id.split('/'), 'selectors.json');
  if (!fs.existsSync(p)) throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Selectors not found: ${id}`);
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  let payload = data;
  if (typeof flags.page === 'string' && flags.page.trim()) {
    const pid = flags.page.trim();
    if (!data.pages?.[pid]) throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Page "${pid}" not found in ${id}`);
    payload = { id: data.id || id, page: pid, ...data.pages[pid] };
  }
  return parseBool(flags.raw) ? okRaw(JSON.stringify(payload, null, 2)) : okJson(payload);
}

function cmdRadar(flags) {
  const [wantPath, wantPrint, wantMin, wantRaw] = [parseBool(flags.path), parseBool(flags.print), parseBool(flags.minify), parseBool(flags.raw)];
  if (wantPath && wantPrint) throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, '--path and --print are mutually exclusive');
  if (wantMin && !wantPrint) throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, '--minify requires --print');
  if (wantRaw && !wantPath && !wantPrint) throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, '--raw requires --path or --print');
  let domHints = null;
  if (typeof flags.site === 'string' && flags.site.trim()) {
    const id = flags.site.trim().replace(/^\/+|\/+$/g, '');
    if (!fs.existsSync(path.join(sitesDirOf(flags), ...id.split('/'), 'selectors.json'))) throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Site not found for --site "${id}"`);
    domHints = loadSiteDomHints(sitesDirOf(flags), id);
  }
  if (wantPath) return wantRaw ? okRaw(getRadarPath(), true) : okJson({ path: getRadarPath() });
  if (wantPrint) {
    const script = getRadarSource({ minify: wantMin, domHints });
    return wantRaw ? okRaw(script, true) : okJson({ path: getRadarPath(), minified: wantMin, bytes: Buffer.byteLength(script, 'utf8'), ...(domHints ? { dom_hints: domHints } : {}), script });
  }
  return okJson(getRadarStats());
}

function cmdEnvCheck(flags) {
  if (parseBool(flags['print-probe'])) {
    const script = getEnvProbeScript();
    return parseBool(flags.raw) ? okRaw(script, true) : okJson({ bytes: Buffer.byteLength(script, 'utf8'), script });
  }
  const sf = typeof flags.signals === 'string' ? flags.signals.trim() : '';
  if (!sf) throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Missing required flag: --signals <file>');
  const full = path.resolve(sf);
  if (!fs.existsSync(full)) throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Signals file not found: ${sf}`);
  let signals;
  try { signals = JSON.parse(fs.readFileSync(full, 'utf8')); } catch (err) { throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Invalid JSON in signals file: ${err.message}`); }
  const report = evaluateEnvSignals(signals, {
    region: typeof flags.region === 'string' ? flags.region : 'auto', site: typeof flags.site === 'string' ? flags.site : '',
    registry: discoverSites(sitesDirOf(flags)).map((e) => e.data), strict: parseBool(flags.strict),
  });
  if (report.blocked && parseBool(flags['fail-on-block'])) throw new WebsiteGPSError(ERROR_CODES.SECURITY_BLOCK, 'Environment check blocked', { details: report });
  const env = createSuccessEnvelope(report);
  return parseBool(flags.report) ? { exitCode: EXIT_CODES.SUCCESS, rawOutput: formatEnvReport(report), envelope: env } : { exitCode: EXIT_CODES.SUCCESS, envelope: env };
}

function cmdDoctor(flags) {
  const sitesDir = sitesDirOf(flags);
  const errors = [];
  const coreFiles = Object.fromEntries(CORE_FILES.map((rel) => { const ok = fs.existsSync(path.join(REPO_ROOT, ...rel.split('/'))); if (!ok) errors.push(`Missing core file: ${rel}`); return [rel, ok]; }));
  let sitesCount = 0; let pagesCount = 0; let filesChecked = 0;
  if (!fs.existsSync(sitesDir)) errors.push(`Missing sites directory: ${sitesDir}`);
  else {
    const files = walkFiles(sitesDir); filesChecked = files.length;
    for (const f of files) {
      const rel = path.relative(REPO_ROOT, f).replace(/\\/g, '/');
      if (/\.(?:m?js)$/.test(f)) errors.push(`Forbidden JS file under sites/: ${rel}`);
      const raw = fs.readFileSync(f, 'utf8');
      for (const [name, re] of SECRET_RE) if (re.test(raw)) errors.push(`Potential secret/path leak (${name}) in ${rel}`);
    }
    try {
      const entries = discoverSites(sitesDir); sitesCount = entries.length;
      for (const e of entries) {
        const leaf = fs.readdirSync(e.dir).sort();
        if (leaf.length !== 2 || leaf[0] !== 'GUIDE.md' || leaf[1] !== 'selectors.json') errors.push(`Site leaf sites/${e.relPath} must contain ONLY GUIDE.md + selectors.json`);
        if (!e.data.id || !Array.isArray(e.data.domains) || !e.data.domains.length) errors.push(`Invalid metadata in sites/${e.relPath}/selectors.json`);
        const { bloat, hashes } = scanObj(e.data);
        if (bloat.length) errors.push(`Bloat keys in sites/${e.relPath}/selectors.json: ${bloat.slice(0, 3).join(', ')}`);
        if (hashes.length) errors.push(`Hash selector in sites/${e.relPath}/selectors.json: ${hashes.slice(0, 3).join(', ')}`);
        pagesCount += Object.keys(e.data.pages || {}).length;
      }
    } catch (err) { errors.push(`Site discovery error: ${err.message}`); }
  }
  const rs = getRadarStats();
  const healthy = errors.length === 0;
  return {
    exitCode: healthy ? EXIT_CODES.SUCCESS : EXIT_CODES.EVAL_ERROR,
    envelope: createSuccessEnvelope({
      healthy, core_files: coreFiles,
      checks: { dom_radar_raw_bytes: rs.raw_bytes, dom_radar_minified_bytes: rs.minified_bytes, dom_radar_minify_savings_pct: rs.savings_pct },
      sites_count: sitesCount, pages_count: pagesCount, files_checked: filesChecked, errors,
    }),
  };
}

export function runCli(argv = process.argv.slice(2)) {
  try {
    const { command, pos, flags } = parseArgs(argv);
    if (!command || command === 'help' || flags.help) return { exitCode: EXIT_CODES.SUCCESS, output: HELP_TEXT + '\n', envelope: null };
    const map = { list: () => cmdList(flags), guide: () => cmdGuide(pos, flags), selectors: () => cmdSelectors(pos, flags), radar: () => cmdRadar(flags), 'env-check': () => cmdEnvCheck(flags), doctor: () => cmdDoctor(flags) };
    if (!map[command]) throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Unknown command: ${command}`);
    const res = map[command]();
    const output = res.rawOutput !== undefined ? (res.exactRaw ? String(res.rawOutput) : String(res.rawOutput) + (String(res.rawOutput).endsWith('\n') ? '' : '\n')) : JSON.stringify(res.envelope, null, 2) + '\n';
    return { exitCode: res.exitCode, output, envelope: res.envelope };
  } catch (err) {
    const norm = normalizeError(err);
    const envelope = norm.toEnvelope();
    return { exitCode: norm.exitCode, output: JSON.stringify(envelope, null, 2) + '\n', envelope };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = runCli(process.argv.slice(2));
  (res.exitCode === EXIT_CODES.SUCCESS ? process.stdout : process.stderr).write(res.output);
  process.exit(res.exitCode);
}
