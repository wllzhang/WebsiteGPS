#!/usr/bin/env node
/**
 * WebsiteGPS Site Coverage & Health Matrix Generator (scripts/generate-matrix.mjs)
 * Single source of truth: reads sites/registry.json and renders a deterministic Markdown table.
 * Supports:
 *   --stdout               Print generated Markdown table (default)
 *   --locale <en|zh>       Column header language (default: en)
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

export function renderSiteMatrix(registry, opts = {}) {
  const locale = opts.locale === 'zh' ? 'zh' : 'en';
  const sites = (registry && registry.tiers && registry.tiers.sites) || [];
  const subapps = (registry && registry.tiers && registry.tiers.subapps) || [];
  const caps = (registry && registry.tiers && registry.tiers.capabilities) || [];

  const capsByRoot = new Map();
  for (const c of caps) {
    const root = c.site_id.split('/')[0];
    if (!capsByRoot.has(root)) capsByRoot.set(root, []);
    capsByRoot.get(root).push(c);
  }

  const subappsByRoot = new Map();
  for (const s of subapps) {
    if (!subappsByRoot.has(s.root_domain)) subappsByRoot.set(s.root_domain, []);
    subappsByRoot.get(s.root_domain).push(s);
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
        ? site.subapps.map((s) => `\`${s}/\``).join(', ')
        : locale === 'zh'
          ? '*(平铺)*'
          : '*(flat)*';

    const capLabel = siteCaps.map((c) => `\`${c.id}\``).join(', ');
    const strategies = Array.from(new Set(siteCaps.flatMap((c) => c.strategies || [])));
    const stratLabel = strategies.map((s) => `\`${s}\``).join(', ');
    const health = typeof site.health_score === 'number' ? site.health_score.toFixed(2) : '—';

    lines.push(`| \`${root}\` | ${layoutLabel} | ${subLabel} | ${capLabel} | ${stratLabel} | ${health} |`);
  }

  const summary = registry.summary || { sites: sites.length, subapps: subapps.length, capabilities: caps.length };
  const footer =
    locale === 'zh'
      ? `\n> 自动编译自 \`sites/registry.json\`：共 **${summary.sites}** 个根域名 / **${summary.subapps}** 个子应用切片 / **${summary.capabilities}** 项能力（全部通过 Schema + 脱敏校验）。`
      : `\n> Auto-generated from \`sites/registry.json\`: **${summary.sites}** root domains / **${summary.subapps}** site slices / **${summary.capabilities}** capabilities (100% schema & security validated).`;

  return lines.join('\n') + footer;
}

function detectFileLocale(filePath) {
  return /\.zh(-CN)?\.md$/i.test(path.basename(filePath)) ? 'zh' : 'en';
}

export function replaceMatrixBlock(content, rendered) {
  const startIdx = content.indexOf(MATRIX_START);
  const endIdx = content.indexOf(MATRIX_END);
  if (startIdx < 0 || endIdx < 0 || endIdx < startIdx) {
    throw new Error(`Missing matrix markers (${MATRIX_START} ... ${MATRIX_END})`);
  }
  const before = content.slice(0, startIdx + MATRIX_START.length);
  const after = content.slice(endIdx);
  return `${before}\n${rendered}\n${after}`;
}

export function syncOrCheckFiles(files, registry, mode = 'check') {
  const drifted = [];
  const updated = [];
  for (const filePath of files) {
    const abs = path.resolve(filePath);
    if (!fs.existsSync(abs)) {
      drifted.push({ file: abs, reason: 'File not found' });
      continue;
    }
    const raw = fs.readFileSync(abs, 'utf8');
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
        fs.writeFileSync(abs, normNext, 'utf8');
        updated.push(abs);
      } else {
        drifted.push({ file: abs, reason: 'Matrix block out of sync with sites/registry.json' });
      }
    }
  }
  return { ok: drifted.length === 0, drifted, updated };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const flags = parseArgs(process.argv.slice(2));
  const registryPath = path.resolve(flags.registry || path.join(REPO_ROOT, 'sites', 'registry.json'));
  if (!fs.existsSync(registryPath)) {
    process.stderr.write(`Registry not found: ${registryPath}\n`);
    process.exit(1);
  }
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));

  if (flags.sync || flags.check) {
    const rawList = String(flags.sync || flags.check);
    const files = rawList
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const mode = flags.sync ? 'sync' : 'check';
    const res = syncOrCheckFiles(files, registry, mode);
    process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    if (!res.ok) process.exit(1);
  } else {
    const locale = flags.locale === 'zh' ? 'zh' : 'en';
    process.stdout.write(renderSiteMatrix(registry, { locale }) + '\n');
  }
}
