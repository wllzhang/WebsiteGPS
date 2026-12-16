#!/usr/bin/env node
/**
 * WebsiteGPS Minimal CLI (`core/cli.mjs`)
 * Zero-dependency, pure W3C/CDP toolkit CLI:
 *   list | inspect | radar | env-check | doctor | --help
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ERROR_CODES,
  EXIT_CODES,
  WebsiteGPSError,
  createSuccessEnvelope,
  normalizeError,
} from './errors.mjs';
import { evaluateEnvSignals, formatEnvReport, getEnvProbeScript } from './env_guard.mjs';
import { getRadarPath, getRadarSource, getRadarStats, hasDomHints } from './radar_loader.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_SITES_DIR = path.join(REPO_ROOT, 'sites');

const REQUIRED_CORE_FILES = [
  'core/dom_radar.js',
  'core/bridge_utils.mjs',
  'core/env_guard.mjs',
  'core/env_probe.js',
  'core/human_motion.mjs',
  'core/errors.mjs',
  'core/radar_loader.mjs',
  'core/cli.mjs',
];

const SECRET_PATTERNS = [
  { name: 'bearer_token', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/ },
  { name: 'private_key', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'api_key_prefix', re: /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{35})\b/ },
  { name: 'local_win_path', re: /[A-Za-z]:\\(?:Users|code_spaces)\\/ },
];

const HASH_CLASS_RE = /\.(?:css-[a-z0-9]{5,}|sc-[A-Za-z0-9]{5,}|jsx-[0-9]{6,}|[a-zA-Z][a-zA-Z0-9_-]*___[A-Za-z0-9]{5,}|_[a-f0-9]{6,})\b/;

function resolvePagePath(siteDir, pagePath) {
  const norm = String(pagePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const rel = norm.startsWith('pages/') ? norm : `pages/${norm}`;
  return path.join(siteDir, ...rel.split('/'));
}

function parseBoolFlag(val) {
  if (val === true) return true;
  if (val === false || val === undefined || val === null) return false;
  const norm = String(val).trim().toLowerCase();
  return !(norm === 'false' || norm === '0' || norm === 'no' || norm === 'off' || norm === '');
}

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      if (eq > 0) {
        flags[tok.slice(2, eq)] = tok.slice(eq + 1);
      } else {
        const key = tok.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (tok === '-h') {
      flags.help = true;
    } else {
      positionals.push(tok);
    }
  }
  return { command: positionals[0] || '', positionals: positionals.slice(1), flags };
}

function discoverSiteEntries(sitesDir) {
  const results = [];
  if (!fs.existsSync(sitesDir)) return results;

  const walk = (dir, relParts = []) => {
    if (relParts.length > 3) return;
    const siteJsonPath = path.join(dir, 'site.json');
    if (relParts.length > 0 && fs.existsSync(siteJsonPath)) {
      const siteId = relParts.join('/');
      const data = JSON.parse(fs.readFileSync(siteJsonPath, 'utf8'));
      const capsDir = path.join(dir, 'capabilities');
      const capabilities = [];
      if (fs.existsSync(capsDir)) {
        for (const ent of fs.readdirSync(capsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
          if (!ent.isDirectory()) continue;
          const capPath = path.join(capsDir, ent.name, 'capability.json');
          if (!fs.existsSync(capPath)) continue;
          const cap = JSON.parse(fs.readFileSync(capPath, 'utf8'));
          capabilities.push({
            id: cap.id || ent.name,
            title: cap.title || '',
            status: cap.status || 'draft',
            guide: cap.guide || 'GUIDE.md',
            readOnlyHint: cap.annotations?.readOnlyHint === true,
            dir: path.join(capsDir, ent.name),
            spec: cap,
          });
        }
      }
      results.push({ id: data.id || siteId, relPath: siteId, dir, site: data, capabilities });
      return;
    }
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ent.isDirectory()) walk(path.join(dir, ent.name), [...relParts, ent.name]);
    }
  };

  walk(sitesDir);
  return results.sort((a, b) => a.id.localeCompare(b.id));
}

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, predicate, out);
    else if (ent.isFile() && predicate(full)) out.push(full);
  }
  return out;
}

function collectFingerprintKeys(obj, trail = '', hits = []) {
  if (!obj || typeof obj !== 'object') return hits;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => collectFingerprintKeys(item, `${trail}[${idx}]`, hits));
    return hits;
  }
  for (const [k, v] of Object.entries(obj)) {
    const next = trail ? `${trail}.${k}` : k;
    if (k === 'fingerprint') hits.push(next);
    else if (v && typeof v === 'object') collectFingerprintKeys(v, next, hits);
  }
  return hits;
}

function collectHashSelectors(obj, trail = '', hits = []) {
  if (!obj || typeof obj !== 'object') return hits;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => collectHashSelectors(item, `${trail}[${idx}]`, hits));
    return hits;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'rejected') continue;
    const next = trail ? `${trail}.${k}` : k;
    if (k === 'selector' && typeof v === 'string' && HASH_CLASS_RE.test(v)) {
      hits.push(`${next}: ${v}`);
    } else if (v && typeof v === 'object') {
      collectHashSelectors(v, next, hits);
    }
  }
  return hits;
}

function formatHelp() {
  return [
    'WebsiteGPS CLI — Pure W3C/CDP DOM toolkit + lean site selector & pitfall atlas',
    '',
    'Usage: websitegps <command> [options]',
    '',
    'Commands:',
    '  list [--site <domain>]                           List active sites and capabilities',
    '  inspect <site/subapp/capability> [--guide-only] [--raw]',
    '                                                   Inspect a capability spec, guide, and page maps',
    '  radar [--path] [--print] [--minify] [--raw] [--site <id>]',
    '                                                   Inspect or print core/dom_radar.js (optional dom_hints)',
    '  env-check --signals <file> [--site <id>] [--region <auto|cn|global>] [--strict] [--report]',
    '                                                   Evaluate browser environment risk signals',
    '  doctor                                           Verify core files, active site JSONs, and hygiene',
    '  --help                                           Show this help message',
  ].join('\n');
}

function cmdList(flags) {
  const sitesDir = flags['sites-dir'] ? path.resolve(String(flags['sites-dir'])) : DEFAULT_SITES_DIR;
  const filter = typeof flags.site === 'string' ? flags.site.trim().toLowerCase() : '';
  const all = discoverSiteEntries(sitesDir).filter(
    (entry) => !filter || entry.id.toLowerCase() === filter || entry.id.toLowerCase().startsWith(`${filter}/`),
  );

  const sites = all.map((e) => ({
    id: e.id,
    status: e.site.status || 'draft',
    domains: e.site.domains || [],
    locale_region: e.site.locale_region || 'global',
    pages: (e.site.pages || []).map((p) => p.id),
    capabilities: e.capabilities.map((c) => ({
      id: c.id,
      status: c.status,
      readOnlyHint: c.readOnlyHint,
    })),
  }));

  return { exitCode: EXIT_CODES.SUCCESS, envelope: createSuccessEnvelope({ count: sites.length, sites }) };
}

function cmdInspect(positionals, flags) {
  const target = String(positionals[0] || '').trim().replace(/^\/+|\/+$/g, '');
  if (!target) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Usage: websitegps inspect <site/subapp/capability>');
  }
  const sitesDir = flags['sites-dir'] ? path.resolve(String(flags['sites-dir'])) : DEFAULT_SITES_DIR;
  const parts = target.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Expected <site[/subapp]/capability>, got "${target}"`);
  }

  const capId = parts[parts.length - 1];
  const siteId = parts.slice(0, -1).join('/');
  const siteDir = path.join(sitesDir, ...siteId.split('/'));
  const siteJsonPath = path.join(siteDir, 'site.json');
  const capDir = path.join(siteDir, 'capabilities', capId);
  const capJsonPath = path.join(capDir, 'capability.json');

  if (!fs.existsSync(siteJsonPath) || !fs.existsSync(capJsonPath)) {
    throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Capability not found: ${target}`);
  }

  const site = JSON.parse(fs.readFileSync(siteJsonPath, 'utf8'));
  const capability = JSON.parse(fs.readFileSync(capJsonPath, 'utf8'));
  const guidePath = path.join(capDir, capability.guide || 'GUIDE.md');
  const guide = fs.existsSync(guidePath) ? fs.readFileSync(guidePath, 'utf8') : '';

  if (flags['guide-only']) {
    if (flags.raw) {
      return { exitCode: EXIT_CODES.SUCCESS, rawOutput: guide, envelope: null };
    }
    return {
      exitCode: EXIT_CODES.SUCCESS,
      envelope: createSuccessEnvelope({ site_id: site.id || siteId, capability_id: capId, guide }),
    };
  }

  const pages = {};
  const wantedPages = new Set(Array.isArray(capability.pages) ? capability.pages : []);
  for (const decl of site.pages || []) {
    if (wantedPages.size > 0 && !wantedPages.has(decl.id)) continue;
    const pPath = resolvePagePath(siteDir, decl.path);
    if (fs.existsSync(pPath)) {
      pages[decl.id] = JSON.parse(fs.readFileSync(pPath, 'utf8'));
    }
  }

  const data = { site, capability, guide, pages };
  if (flags.raw) {
    return { exitCode: EXIT_CODES.SUCCESS, rawOutput: JSON.stringify(data, null, 2), envelope: null };
  }
  return { exitCode: EXIT_CODES.SUCCESS, envelope: createSuccessEnvelope(data) };
}

function cmdRadar(flags) {
  const wantPath = parseBoolFlag(flags.path);
  const wantPrint = parseBoolFlag(flags.print);
  const wantMinify = parseBoolFlag(flags.minify);
  const wantRaw = parseBoolFlag(flags.raw);

  if (wantPath && wantPrint) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, '--path and --print are mutually exclusive');
  }
  if (wantMinify && !wantPrint) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, '--minify requires --print');
  }
  if (wantRaw && !wantPath && !wantPrint) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, '--raw requires --path or --print');
  }

  const sitesDir = flags['sites-dir'] ? path.resolve(String(flags['sites-dir'])) : DEFAULT_SITES_DIR;
  let domHints = null;
  if (typeof flags.site === 'string' && flags.site.trim()) {
    const siteId = flags.site.trim().replace(/^\/+|\/+$/g, '');
    const siteJsonPath = path.join(sitesDir, ...siteId.split('/'), 'site.json');
    if (!fs.existsSync(siteJsonPath)) {
      throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Site not found for --site "${siteId}"`);
    }
    const siteData = JSON.parse(fs.readFileSync(siteJsonPath, 'utf8'));
    if (hasDomHints(siteData.dom_hints)) domHints = siteData.dom_hints;
  }

  if (wantPath) {
    const p = getRadarPath();
    if (wantRaw) return { exitCode: EXIT_CODES.SUCCESS, rawOutput: p, exactRaw: true, envelope: null };
    return { exitCode: EXIT_CODES.SUCCESS, envelope: createSuccessEnvelope({ path: p }) };
  }

  if (wantPrint) {
    const script = getRadarSource({ minify: wantMinify, domHints });
    if (wantRaw) return { exitCode: EXIT_CODES.SUCCESS, rawOutput: script, exactRaw: true, envelope: null };
    return {
      exitCode: EXIT_CODES.SUCCESS,
      envelope: createSuccessEnvelope({
        path: getRadarPath(),
        minified: wantMinify,
        bytes: Buffer.byteLength(script, 'utf8'),
        ...(domHints ? { dom_hints: domHints } : {}),
        script,
      }),
    };
  }

  return { exitCode: EXIT_CODES.SUCCESS, envelope: createSuccessEnvelope(getRadarStats()) };
}

function cmdEnvCheck(flags) {
  if (parseBoolFlag(flags['print-probe'])) {
    const script = getEnvProbeScript();
    if (parseBoolFlag(flags.raw)) {
      return { exitCode: EXIT_CODES.SUCCESS, rawOutput: script, exactRaw: true, envelope: null };
    }
    return {
      exitCode: EXIT_CODES.SUCCESS,
      envelope: createSuccessEnvelope({
        bytes: Buffer.byteLength(script, 'utf8'),
        script,
      }),
    };
  }

  const signalsFile = typeof flags.signals === 'string' ? flags.signals.trim() : '';
  if (!signalsFile) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Missing required flag: --signals <file>');
  }
  const fullPath = path.resolve(signalsFile);
  if (!fs.existsSync(fullPath)) {
    throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Signals file not found: ${signalsFile}`);
  }
  let signals;
  try {
    signals = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  } catch (err) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Invalid JSON in signals file: ${err.message}`);
  }

  const sitesDir = flags['sites-dir'] ? path.resolve(String(flags['sites-dir'])) : DEFAULT_SITES_DIR;
  const siteList = discoverSiteEntries(sitesDir).map((e) => e.site);
  const report = evaluateEnvSignals(signals, {
    region: typeof flags.region === 'string' ? flags.region : 'auto',
    site: typeof flags.site === 'string' ? flags.site : '',
    registry: siteList,
    strict: parseBoolFlag(flags.strict),
  });

  const failOnBlock = parseBoolFlag(flags['fail-on-block']);
  if (report.blocked && failOnBlock) {
    throw new WebsiteGPSError(ERROR_CODES.SECURITY_BLOCK, 'Environment check blocked due to critical/strict risk findings', {
      details: report,
    });
  }

  const envelope = createSuccessEnvelope(report);
  if (parseBoolFlag(flags.report)) {
    return { exitCode: EXIT_CODES.SUCCESS, rawOutput: formatEnvReport(report), envelope };
  }
  return { exitCode: EXIT_CODES.SUCCESS, envelope };
}

function cmdDoctor(flags) {
  const sitesDir = flags['sites-dir'] ? path.resolve(String(flags['sites-dir'])) : DEFAULT_SITES_DIR;
  const errors = [];
  const warnings = [];

  const coreFiles = {};
  for (const rel of REQUIRED_CORE_FILES) {
    const exists = fs.existsSync(path.join(REPO_ROOT, ...rel.split('/')));
    coreFiles[rel] = exists;
    if (!exists) errors.push(`Missing core file: ${rel}`);
  }

  let sitesCount = 0;
  let capabilitiesCount = 0;
  let pagesCount = 0;
  let jsonFilesChecked = 0;

  if (!fs.existsSync(sitesDir)) {
    errors.push(`Missing sites directory: ${sitesDir}`);
  } else {
    const jsonFiles = walkFiles(sitesDir, (f) => f.endsWith('.json'));
    for (const jf of jsonFiles) {
      jsonFilesChecked++;
      const rel = path.relative(REPO_ROOT, jf).replace(/\\/g, '/');
      const raw = fs.readFileSync(jf, 'utf8');
      for (const pat of SECRET_PATTERNS) {
        if (pat.re.test(raw)) errors.push(`Potential secret/path leak (${pat.name}) in ${rel}`);
      }
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        errors.push(`Invalid JSON in ${rel}: ${err.message}`);
        continue;
      }
      const fpHits = collectFingerprintKeys(parsed);
      if (fpHits.length > 0) {
        errors.push(`Legacy fingerprint bloat in ${rel}: ${fpHits.slice(0, 3).join(', ')}`);
      }
      const hashHits = collectHashSelectors(parsed);
      if (hashHits.length > 0) {
        errors.push(`Hash-class selector in ${rel}: ${hashHits.slice(0, 3).join(', ')}`);
      }
    }

    const mdFiles = walkFiles(sitesDir, (f) => f.endsWith('.md') || f.endsWith('.js'));
    for (const mf of mdFiles) {
      const rel = path.relative(REPO_ROOT, mf).replace(/\\/g, '/');
      const raw = fs.readFileSync(mf, 'utf8');
      for (const pat of SECRET_PATTERNS) {
        if (pat.re.test(raw)) errors.push(`Potential secret/path leak (${pat.name}) in ${rel}`);
      }
    }

    try {
      const entries = discoverSiteEntries(sitesDir);
      sitesCount = entries.length;
      for (const entry of entries) {
        if (!entry.site.id || !Array.isArray(entry.site.domains) || entry.site.domains.length === 0) {
          errors.push(`Invalid site.json metadata in sites/${entry.relPath}/site.json`);
        }
        for (const sh of entry.site.shared || []) {
          if (!fs.existsSync(path.join(entry.dir, ...String(sh).split('/')))) {
            errors.push(`Missing shared map sites/${entry.relPath}/${sh}`);
          }
        }
        for (const p of entry.site.pages || []) {
          pagesCount++;
          const pFull = resolvePagePath(entry.dir, p.path);
          if (!fs.existsSync(pFull)) {
            errors.push(`Missing page map sites/${entry.relPath}/${p.path}`);
          }
        }
        for (const cap of entry.capabilities) {
          capabilitiesCount++;
          const guideFull = path.join(cap.dir, cap.guide || 'GUIDE.md');
          if (!fs.existsSync(guideFull)) {
            errors.push(`Missing GUIDE.md for ${entry.id}/${cap.id}`);
          }
          for (const st of cap.spec.strategies || []) {
            if (st && typeof st.runner === 'string' && st.runner.trim()) {
              const rFull = path.join(cap.dir, st.runner.trim());
              if (!fs.existsSync(rFull)) {
                errors.push(`Missing runner ${st.runner} for ${entry.id}/${cap.id}`);
              }
            }
          }
        }
      }
    } catch (err) {
      errors.push(`Site discovery error: ${err.message}`);
    }
  }

  const radarStats = getRadarStats();
  const healthy = errors.length === 0;
  return {
    exitCode: healthy ? EXIT_CODES.SUCCESS : EXIT_CODES.EVAL_ERROR,
    envelope: createSuccessEnvelope({
      healthy,
      core_files: coreFiles,
      checks: {
        dom_radar_raw_bytes: radarStats.raw_bytes,
        dom_radar_minified_bytes: radarStats.minified_bytes,
        dom_radar_minify_savings_pct: radarStats.savings_pct,
      },
      sites_count: sitesCount,
      capabilities_count: capabilitiesCount,
      pages_count: pagesCount,
      json_files_checked: jsonFilesChecked,
      errors,
      warnings,
    }),
  };
}

export function runCli(argv = process.argv.slice(2)) {
  try {
    const { command, positionals, flags } = parseArgs(argv);
    if (!command || command === 'help' || flags.help) {
      return { exitCode: EXIT_CODES.SUCCESS, output: formatHelp() + '\n', envelope: null };
    }

    let res;
    if (command === 'list') res = cmdList(flags);
    else if (command === 'inspect') res = cmdInspect(positionals, flags);
    else if (command === 'radar') res = cmdRadar(flags);
    else if (command === 'env-check') res = cmdEnvCheck(flags);
    else if (command === 'doctor') res = cmdDoctor(flags);
    else {
      throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Unknown command: ${command}`);
    }

    const output =
      res.rawOutput !== undefined
        ? res.exactRaw
          ? String(res.rawOutput)
          : String(res.rawOutput) + (String(res.rawOutput).endsWith('\n') ? '' : '\n')
        : JSON.stringify(res.envelope, null, 2) + '\n';
    return { exitCode: res.exitCode, output, envelope: res.envelope };
  } catch (err) {
    const norm = normalizeError(err);
    const envelope = norm.toEnvelope();
    return { exitCode: norm.exitCode, output: JSON.stringify(envelope, null, 2) + '\n', envelope };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = runCli(process.argv.slice(2));
  const stream = res.exitCode === EXIT_CODES.SUCCESS ? process.stdout : process.stderr;
  stream.write(res.output);
  process.exit(res.exitCode);
}
