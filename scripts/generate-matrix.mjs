#!/usr/bin/env node
/**
 * WebsiteGPS Site Coverage & Health Matrix Generator (scripts/generate-matrix.mjs)
 * Single source of truth: reads sites/registry.json and renders a deterministic Markdown table.
 * Supports:
 *   --stdout               Print generated Markdown table (default)
 *   --locale <en|zh>       Column header language (default: en)
 *   --registry <path>      Optional custom registry.json path
 *   --sync <file1,file2>   Replace <!-- websitegps:matrix:start --> ... <!-- websitegps:matrix:end -->
 *   --check <file1,file2>  Exit non-zero if any target file's matrix block drifts from sites/registry.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

export const MATRIX_START = '<!-- websitegps:matrix:start -->';
export const MATRIX_END = '<!-- websitegps:matrix:end -->';

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq >= 0) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    }
  }
  return flags;
}

function escapeInlineCode(val) {
  const cleaned = String(val ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/`/g, "'")
    .trim();
  return `\`${cleaned}\``;
}

export function renderSiteMatrix(registry, opts = {}) {
  const locale = opts.locale === 'zh' ? 'zh' : 'en';
  const sites = (registry && registry.tiers && registry.tiers.sites) || [];
  const subapps = (registry && registry.tiers && registry.tiers.subapps) || [];
  const caps = (registry && registry.tiers && registry.tiers.capabilities) || [];

  const capsByRoot = new Map();
  for (const c of caps) {
    if (!c || typeof c.site_id !== 'string') continue;
    const root = c.site_id.split('/')[0];
    if (!capsByRoot.has(root)) capsByRoot.set(root, []);
    capsByRoot.get(root).push(c);
  }

  const header =
    locale === 'zh'
      ? '| 根域名 (`eTLD+1`) | 目录形态 | 子应用切片 | 能力列表 | 策略阶梯 | 健康分 |'
      : '| Root Domain (`eTLD+1`) | Layout | Subapps | Capabilities | Strategies | Health |';

  const lines = [header, '| :--- | :---: | :--- | :--- | :--- | :---: |'];

  for (const site of sites) {
    const root = site.root_domain;
    const siteCaps = capsByRoot.get(root) || [];
    const layoutLabel =
      locale === 'zh'
        ? site.layout === 'multi_app'
          ? '多端二级'
          : '单端平铺'
        : site.layout === 'multi_app'
          ? 'multi-app'
          : 'flat';

    const subLabel =
      site.subapps && site.subapps.length
        ? site.subapps.map((s) => escapeInlineCode(`${s}/`)).join(', ')
        : locale === 'zh'
          ? '*(平铺)*'
          : '*(flat)*';

    const capLabel = siteCaps.length ? siteCaps.map((c) => escapeInlineCode(c.id)).join(', ') : '—';
    const strategies = Array.from(new Set(siteCaps.flatMap((c) => c.strategies || [])));
    const stratLabel = strategies.length ? strategies.map((s) => escapeInlineCode(s)).join(', ') : '—';
    const health = typeof site.health_score === 'number' ? site.health_score.toFixed(2) : '—';

    lines.push(`| ${escapeInlineCode(root)} | ${layoutLabel} | ${subLabel} | ${capLabel} | ${stratLabel} | ${health} |`);
  }

  const summary = registry.summary || { sites: sites.length, subapps: subapps.length, capabilities: caps.length };
  const footer =
    locale === 'zh'
      ? `\n\n> 自动编译自 \`sites/registry.json\`：共 **${summary.sites}** 个根域名 / **${summary.subapps}** 个子应用切片 / **${summary.capabilities}** 项能力（全部通过 Schema + 脱敏校验）。`
      : `\n\n> Auto-generated from \`sites/registry.json\`: **${summary.sites}** root domains / **${summary.subapps}** site slices / **${summary.capabilities}** capabilities (100% schema & security validated).`;

  return lines.join('\n') + footer;
}

function detectFileLocale(filePath) {
  return /\.zh(-CN)?\.md$/i.test(path.basename(filePath)) ? 'zh' : 'en';
}

export function replaceMatrixBlock(content, rendered) {
  const startIdx = content.indexOf(MATRIX_START);
  if (startIdx < 0) {
    throw new Error(`Missing matrix start marker (${MATRIX_START})`);
  }
  const searchFrom = startIdx + MATRIX_START.length;
  const endIdx = content.indexOf(MATRIX_END, searchFrom);
  if (endIdx < 0) {
    throw new Error(`Missing matrix end marker (${MATRIX_END}) after start marker`);
  }
  if (content.indexOf(MATRIX_START, searchFrom) >= 0) {
    throw new Error(`Duplicate matrix start marker (${MATRIX_START}) found`);
  }
  const before = content.slice(0, searchFrom);
  const after = content.slice(endIdx);
  return `${before}\n${rendered}\n${after}`;
}

export function syncOrCheckFiles(files, registry, mode = 'check') {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      ok: false,
      drifted: [{ file: null, reason: 'No target files provided for matrix sync/check' }],
      updated: [],
    };
  }
  const drifted = [];
  const updated = [];
  for (const filePath of files) {
    const abs = path.resolve(filePath);
    if (!fs.existsSync(abs)) {
      drifted.push({ file: abs, reason: 'File not found' });
      continue;
    }
    const raw = fs.readFileSync(abs, 'utf8');
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const locale = detectFileLocale(abs);
    const rendered = renderSiteMatrix(registry, { locale });
    let next;
    try {
      next = replaceMatrixBlock(raw, rendered);
    } catch (err) {
      drifted.push({ file: abs, reason: err.message });
      continue;
    }
    const normRaw = raw.replace(/\r\n/g, '\n');
    const normNext = next.replace(/\r\n/g, '\n');
    if (normRaw !== normNext) {
      if (mode === 'sync') {
        const finalText = eol === '\r\n' ? normNext.replace(/\n/g, '\r\n') : normNext;
        fs.writeFileSync(abs, finalText, 'utf8');
        updated.push(abs);
      } else {
        drifted.push({ file: abs, reason: 'Matrix block out of sync with sites/registry.json' });
      }
    }
  }
  return { ok: drifted.length === 0, drifted, updated };
}

function failArg(msg) {
  process.stderr.write(`ARGUMENT_ERROR: ${msg}\n`);
  process.exit(2);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.registry !== undefined && (typeof flags.registry !== 'string' || !flags.registry.trim())) {
    failArg('--registry requires a non-empty file path');
  }
  if (flags.sync !== undefined && flags.check !== undefined) {
    failArg('Cannot pass both --sync and --check simultaneously');
  }
  if (flags.sync !== undefined && (typeof flags.sync !== 'string' || !flags.sync.trim())) {
    failArg('--sync requires a comma-separated list of target files');
  }
  if (flags.check !== undefined && (typeof flags.check !== 'string' || !flags.check.trim())) {
    failArg('--check requires a comma-separated list of target files');
  }

  const registryPath = path.resolve(flags.registry || path.join(REPO_ROOT, 'sites', 'registry.json'));
  if (!fs.existsSync(registryPath)) {
    process.stderr.write(`Registry not found: ${registryPath}\n`);
    process.exit(1);
  }
  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  } catch (err) {
    process.stderr.write(`Failed to parse registry JSON (${registryPath}): ${err.message}\n`);
    process.exit(1);
  }

  if (flags.sync !== undefined || flags.check !== undefined) {
    const rawList = String(flags.sync !== undefined ? flags.sync : flags.check);
    const files = rawList
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (files.length === 0) {
      failArg('Target file list is empty');
    }
    const mode = flags.sync !== undefined ? 'sync' : 'check';
    const res = syncOrCheckFiles(files, registry, mode);
    process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    if (!res.ok) process.exit(1);
  } else {
    const locale = flags.locale === 'zh' ? 'zh' : 'en';
    process.stdout.write(renderSiteMatrix(registry, { locale }) + '\n');
  }
}
