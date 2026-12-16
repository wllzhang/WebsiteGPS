#!/usr/bin/env node
/**
 * WebsiteGPS Repository Doctor (`scripts/doctor.mjs`)
 * Verifies the 7 pure core/ library files, flat 9x2 static sites/, and hygiene gates.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT_CODES } from '../core/errors.mjs';
import { getRadarStats } from '../core/radar_loader.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SITES_DIR = path.join(REPO_ROOT, 'sites');
const CORE_FILES = [
  'core/dom_radar.js',
  'core/bridge_utils.mjs',
  'core/env_guard.mjs',
  'core/env_probe.js',
  'core/human_motion.mjs',
  'core/errors.mjs',
  'core/radar_loader.mjs',
];
const SECRET_RE = [
  ['bearer_token', /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/],
  ['private_key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['api_key_prefix', /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{35})\b/],
  ['local_win_path', /[A-Za-z]:\\(?:Users|code_spaces)\\/],
];
const BLOAT_KEYS = new Set(['fingerprint', 'verify_count', 'probation', 'description', 'hits', 'status', 'allow_methods']);
const HASH_CLASS_RE = /\.(?:css-[a-z0-9]{5,}|sc-[A-Za-z0-9]{5,}|jsx-[0-9]{6,}|[a-zA-Z][a-zA-Z0-9_-]*___[A-Za-z0-9]{5,}|_[a-f0-9]{6,})\b/;

function walkFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(full, out);
    else if (e.isFile()) out.push(full);
  }
  return out;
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
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory()) walk(path.join(dir, e.name), [...rel, e.name]);
    }
  };
  walk(sitesDir);
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function scanObj(obj, trail = '', bloat = [], hashes = []) {
  if (!obj || typeof obj !== 'object') return { bloat, hashes };
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => scanObj(v, `${trail}[${i}]`, bloat, hashes));
    return { bloat, hashes };
  }
  for (const [k, v] of Object.entries(obj)) {
    const next = trail ? `${trail}.${k}` : k;
    if (BLOAT_KEYS.has(k)) bloat.push(next);
    if (k === 'rejected') continue;
    if (k === 'selector' && typeof v === 'string' && HASH_CLASS_RE.test(v)) hashes.push(`${next}: ${v}`);
    else if (v && typeof v === 'object') scanObj(v, next, bloat, hashes);
  }
  return { bloat, hashes };
}

export function runDoctor(sitesDir = DEFAULT_SITES_DIR) {
  const resolvedSitesDir = path.resolve(sitesDir);
  const errors = [];
  const coreFiles = Object.fromEntries(
    CORE_FILES.map((rel) => {
      const ok = fs.existsSync(path.join(REPO_ROOT, ...rel.split('/')));
      if (!ok) errors.push(`Missing core file: ${rel}`);
      return [rel, ok];
    }),
  );
  if (fs.existsSync(path.join(REPO_ROOT, 'core', 'cli.mjs'))) {
    errors.push('Forbidden legacy CLI file present: core/cli.mjs');
  }

  let sitesCount = 0;
  let pagesCount = 0;
  let filesChecked = 0;
  if (!fs.existsSync(resolvedSitesDir)) {
    errors.push(`Missing sites directory: ${resolvedSitesDir}`);
  } else {
    const files = walkFiles(resolvedSitesDir);
    filesChecked = files.length;
    for (const f of files) {
      const rel = path.relative(REPO_ROOT, f).replace(/\\/g, '/');
      if (/\.(?:m?js)$/.test(f)) errors.push(`Forbidden JS file under sites/: ${rel}`);
      const raw = fs.readFileSync(f, 'utf8');
      for (const [name, re] of SECRET_RE) {
        if (re.test(raw)) errors.push(`Potential secret/path leak (${name}) in ${rel}`);
      }
    }
    try {
      const entries = discoverSites(resolvedSitesDir);
      sitesCount = entries.length;
      for (const e of entries) {
        const leaf = fs.readdirSync(e.dir).sort();
        if (leaf.length !== 2 || leaf[0] !== 'GUIDE.md' || leaf[1] !== 'selectors.json') {
          errors.push(`Site leaf sites/${e.relPath} must contain ONLY GUIDE.md + selectors.json`);
        }
        if (!e.data.id || !Array.isArray(e.data.domains) || !e.data.domains.length) {
          errors.push(`Invalid metadata in sites/${e.relPath}/selectors.json`);
        }
        const { bloat, hashes } = scanObj(e.data);
        if (bloat.length) errors.push(`Bloat keys in sites/${e.relPath}/selectors.json: ${bloat.slice(0, 3).join(', ')}`);
        if (hashes.length) errors.push(`Hash selector in sites/${e.relPath}/selectors.json: ${hashes.slice(0, 3).join(', ')}`);
        pagesCount += Object.keys(e.data.pages || {}).length;
      }
    } catch (err) {
      errors.push(`Site discovery error: ${err.message}`);
    }
  }

  const rs = getRadarStats();
  const healthy = errors.length === 0;
  return {
    exitCode: healthy ? EXIT_CODES.SUCCESS : EXIT_CODES.EVAL_ERROR,
    data: {
      healthy,
      core_files: coreFiles,
      checks: {
        dom_radar_raw_bytes: rs.raw_bytes,
        dom_radar_minified_bytes: rs.minified_bytes,
        dom_radar_minify_savings_pct: rs.savings_pct,
      },
      sites_count: sitesCount,
      pages_count: pagesCount,
      files_checked: filesChecked,
      errors,
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = runDoctor();
  (res.exitCode === EXIT_CODES.SUCCESS ? process.stdout : process.stderr).write(
    `${JSON.stringify({ ok: res.data.healthy, data: res.data }, null, 2)}\n`,
  );
  process.exit(res.exitCode);
}
