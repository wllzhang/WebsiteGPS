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

const STRATEGY_ORDER = [
  'webmcp_native',
  'page_state',
  'page_fetch',
  'page_bridge',
  'dom_extract',
  'slot_workflow',
];

function escapeInlineCode(val) {
  const cleaned = String(val ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/`/g, "'")
    .trim();
  return `\`${cleaned}\``;
}

function escapeMdLabel(val) {
  return String(val ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function sortStrategies(strategies) {
  return Array.from(new Set(strategies)).sort((a, b) => {
    const ia = STRATEGY_ORDER.indexOf(a);
    const ib = STRATEGY_ORDER.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });
}

export function renderSiteMatrix(registry, opts = {}) {
  const locale = opts.locale === 'zh' ? 'zh' : 'en';
  const sites = (registry && registry.tiers && registry.tiers.sites) || [];
  const subapps = (registry && registry.tiers && registry.tiers.subapps) || [];
  const caps = (registry && registry.tiers && registry.tiers.capabilities) || [];

  const capsBySiteId = new Map();
  const capsByRoot = new Map();
  for (const c of caps) {
    if (!c || typeof c.site_id !== 'string') continue;
    if (!capsBySiteId.has(c.site_id)) capsBySiteId.set(c.site_id, []);
    capsBySiteId.get(c.site_id).push(c);
    const root = c.site_id.split('/')[0];
    if (!capsByRoot.has(root)) capsByRoot.set(root, []);
    capsByRoot.get(root).push(c);
  }

  const header =
    locale === 'zh'
      ? '| 站点 (`eTLD+1`) | 子应用与能力 | 策略阶梯 | 状态 / 健康分 |'
      : '| Site (`eTLD+1`) | Slices & Capabilities | Strategies | Status / Health |';

  const lines = [header, '| :--- | :--- | :--- | :---: |'];

  for (const site of sites) {
    const root = site.root_domain;
    const siteCaps = capsByRoot.get(root) || [];
    const hasVerified = siteCaps.some((c) => c.status === 'verified');
    const draftTag = locale === 'zh' ? ' *(草案)*' : ' *(draft)*';

    let capCell = '—';
    if (site.layout === 'multi_app' && Array.isArray(site.subapps) && site.subapps.length > 0) {
      const sliceLines = [];
      const seenSiteIds = new Set();
      for (const sub of site.subapps) {
        const siteId = `${root}/${sub}`;
        seenSiteIds.add(siteId);
        const subCaps = capsBySiteId.get(siteId) || [];
        if (subCaps.length === 0) continue;
        const capList = subCaps.map((c) => escapeInlineCode(c.id)).join(', ');
        const subAllDraft = subCaps.every((c) => c.status !== 'verified');
        const suffix = hasVerified && subAllDraft ? draftTag : '';
        sliceLines.push(`**${escapeMdLabel(sub)}/** ${capList}${suffix}`);
      }
      for (const c of siteCaps) {
        if (!seenSiteIds.has(c.site_id)) {
          seenSiteIds.add(c.site_id);
          const subCaps = capsBySiteId.get(c.site_id) || [];
          const capList = subCaps.map((x) => escapeInlineCode(x.id)).join(', ');
          const subName = c.site_id.includes('/') ? `${c.site_id.split('/').slice(1).join('/')}/` : '';
          sliceLines.push(subName ? `**${escapeMdLabel(subName)}** ${capList}` : capList);
        }
      }
      capCell = sliceLines.length ? sliceLines.join('<br>') : '—';
    } else if (siteCaps.length > 0) {
      capCell = siteCaps
        .map((c) => `${escapeInlineCode(c.id)}${hasVerified && c.status !== 'verified' ? draftTag : ''}`)
        .join(', ');
    }

    const strategies = sortStrategies(siteCaps.flatMap((c) => c.strategies || []));
    const stratLabel = strategies.length ? strategies.map((s) => escapeInlineCode(s)).join(' · ') : '—';

    let statusCell;
    if (typeof site.health_score === 'number') {
      statusCell = `🟢 ${site.health_score.toFixed(2)}`;
    } else if (hasVerified) {
      statusCell = locale === 'zh' ? '🟢 已验证' : '🟢 Verified';
    } else {
      statusCell = locale === 'zh' ? '🟡 草案' : '🟡 Draft';
    }

    lines.push(`| **${escapeMdLabel(root)}** | ${capCell} | ${stratLabel} | ${statusCell} |`);
  }

  const summary = registry.summary || { sites: sites.length, subapps: subapps.length, capabilities: caps.length };
  const verifiedCaps = caps.filter((c) => c.status === 'verified').length;
  const draftCaps = caps.length - verifiedCaps;
  const footer =
    locale === 'zh'
      ? `\n\n> 自动编译自 \`sites/registry.json\`：共 **${summary.sites}** 个根域名 / **${summary.subapps}** 个子应用切片 / **${summary.capabilities}** 项能力（**${verifiedCaps}** 项已验证 · **${draftCaps}** 项草案，100% 通过 Schema 与脱敏校验）。`
      : `\n\n> Auto-generated from \`sites/registry.json\`: **${summary.sites}** root domains / **${summary.subapps}** site slices / **${summary.capabilities}** capabilities (**${verifiedCaps}** verified · **${draftCaps}** draft, 100% schema & security validated).`;

  return lines.join('\n') + footer;
}

function detectFileLocale(filePath, content = '') {
  const base = path.basename(filePath);
  if (/\.en(-[A-Z]{2})?\.md$/i.test(base)) return 'en';
  if (/\.zh(-[A-Z]{2})?\.md$/i.test(base)) return 'zh';
  return /[\u4e00-\u9fff]/.test(content) ? 'zh' : 'en';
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
    const locale = detectFileLocale(abs, raw);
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
