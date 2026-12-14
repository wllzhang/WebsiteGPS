/**
 * WebsiteGPS core/healer.mjs
 * Verified Write-Back State Machine for 0-token local self-healing:
 *  - Post-verify gate (verify.passed === true && outcome === 'ok')
 *  - Live DOM identity gate (verified_unique === true)
 *  - Dual-mode threshold & margin guard (normal >=0.65/0.08, cross_locale >=0.78/0.10)
 *  - %var% placeholder stripping (never leaks runtime user params/secrets)
 *  - Probation -> Consensus promotion (2 clean hits for cross-locale or narrow-margin)
 *  - Capped rejected[] negative blacklist (max 20)
 *  - Cross-locale i18n dictionary append
 *  - Read-only skill directory protection: writes overlays to ~/.websitegps (0700/0600)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ERROR_CODES, WebsiteGPSError } from './errors.mjs';
import { scanContentSecurity } from './validator.mjs';

const MAX_REJECTED = 20;
const READ_ONLY_SEGMENT_SEQUENCES = [
  ['.skills-manager'],
  ['.gemini', 'config', 'skills'],
  ['node_modules'],
];

export function getDefaultWorkspaceDir() {
  return process.env.WEBSITEGPS_WORKSPACE || path.join(os.homedir(), '.websitegps');
}

export function ensurePrivateDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dirPath, 0o700);
  } catch {
    // Best effort on Windows ACL filesystems
  }
}

const WIN_RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

function atomicReplaceFile(filePath, content, opts = {}) {
  const dir = path.dirname(filePath);
  const mode = opts.mode;
  if (opts.privateDir) {
    ensurePrivateDir(dir);
  } else {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  );
  try {
    const writeOpts = { encoding: 'utf8', flag: 'wx', ...(mode !== undefined ? { mode } : {}) };
    fs.writeFileSync(tmpPath, content, writeOpts);
    if (mode !== undefined) {
      try {
        fs.chmodSync(tmpPath, mode);
      } catch {
        // Best effort on Windows ACL filesystems
      }
    }
    const maxAttempts = process.platform === 'win32' ? 4 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        fs.renameSync(tmpPath, filePath);
        break;
      } catch (err) {
        if (attempt < maxAttempts && err && WIN_RETRYABLE_RENAME_CODES.has(err.code)) {
          // Brief synchronous backoff for transient Windows AV/indexer file lock
          const until = Date.now() + attempt * 15;
          while (Date.now() < until) {
            // spin briefly
          }
          continue;
        }
        throw err;
      }
    }
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup error
    }
    throw err;
  }
  if (mode !== undefined) {
    try {
      fs.chmodSync(filePath, mode);
    } catch {
      // Best effort on Windows ACL filesystems
    }
  }
}

export function writePrivateFile(filePath, content) {
  atomicReplaceFile(filePath, content, { mode: 0o600, privateDir: true });
}

function assertSafeIdentifier(val, label) {
  const s = String(val || '').trim();
  if (!s || s.startsWith('/') || s.endsWith('/') || s.includes('//') || s.includes('\\') || s.includes(':') || /\0/.test(s)) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Unsafe ${label}: "${val}"`);
  }
  const segs = s.split('/');
  for (const seg of segs) {
    if (!seg || seg === '.' || seg === '..') {
      throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Unsafe ${label}: "${val}"`);
    }
  }
  return s;
}

function lstatExists(p) {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function resolveWithRealAncestor(targetPath, label) {
  const normalized = path.resolve(targetPath);
  let ancestor = normalized;
  const tail = [];
  while (!lstatExists(ancestor)) {
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    tail.unshift(path.basename(ancestor));
    ancestor = parent;
  }
  if (lstatExists(ancestor)) {
    try {
      const realAnc = fs.realpathSync(ancestor);
      return tail.length ? path.join(realAnc, ...tail) : realAnc;
    } catch (err) {
      throw new WebsiteGPSError(
        ERROR_CODES.SECURITY_BLOCK,
        `Failed to resolve canonical path for ${label}: ${err.message}`
      );
    }
  }
  return normalized;
}

function assertContainedPath(rootDir, targetPath, label, opts = {}) {
  const resolvedRoot = resolveWithRealAncestor(rootDir, `${label}:root`);
  const resolvedTarget = resolveWithRealAncestor(targetPath, label);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if ((!opts.allowRoot && rel === '') || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Path traversal blocked for ${label}: "${targetPath}" escapes "${rootDir}"`
    );
  }
  return path.resolve(targetPath);
}

function splitPathSegments(p) {
  const norm = p.replace(/\\/g, '/');
  const segs = norm.split('/').filter(Boolean);
  return process.platform === 'win32' ? segs.map((s) => s.toLowerCase()) : segs;
}

function hasProtectedSegmentSequence(p) {
  const segs = splitPathSegments(p);
  for (const seq of READ_ONLY_SEGMENT_SEQUENCES) {
    const target = process.platform === 'win32' ? seq.map((s) => s.toLowerCase()) : seq;
    for (let i = 0; i <= segs.length - target.length; i++) {
      let matched = true;
      for (let j = 0; j < target.length; j++) {
        if (segs[i + j] !== target[j]) {
          matched = false;
          break;
        }
      }
      if (matched) return true;
    }
  }
  return false;
}

/**
 * Detect whether a target path lives inside a protected read-only skill installation directory.
 * Resolves symlinks/junctions on the nearest existing ancestor, checks whole path segments
 * case-insensitively on Windows, and checks W_OK on the nearest existing ancestor directory.
 */
export function isProtectedSkillPath(targetPath) {
  const normalized = path.resolve(targetPath);
  if (hasProtectedSegmentSequence(normalized)) return true;

  // Walk up to nearest existing ancestor to handle uncreated nested paths and symlinks/junctions
  let ancestor = normalized;
  const tail = [];
  while (!fs.existsSync(ancestor)) {
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    tail.unshift(path.basename(ancestor));
    ancestor = parent;
  }

  if (fs.existsSync(ancestor)) {
    try {
      const realAncestor = fs.realpathSync(ancestor);
      const effectiveReal = tail.length ? path.join(realAncestor, ...tail) : realAncestor;
      if (hasProtectedSegmentSequence(effectiveReal)) return true;
      const checkDir = fs.statSync(realAncestor).isDirectory() ? realAncestor : path.dirname(realAncestor);
      fs.accessSync(checkDir, fs.constants.W_OK);
    } catch {
      return true;
    }
  }
  return false;
}

/**
 * Strip concrete runtime parameter values and replace with %var% placeholders
 * so personal inputs/titles/IDs never leak into saved locators.
 */
export function stripRuntimeVars(obj, runtimeVars = {}) {
  if (!runtimeVars || typeof runtimeVars !== 'object') return structuredClone(obj);
  const pairs = Object.entries(runtimeVars)
    .filter(([, v]) => typeof v === 'string' && v.trim().length >= 2)
    .sort((a, b) => b[1].length - a[1].length); // longest value first

  if (!pairs.length) return structuredClone(obj);

  function scrub(val) {
    if (typeof val === 'string') {
      let out = val;
      for (const [k, rawVal] of pairs) {
        const placeholder = `%${k}%`;
        if (out.includes(rawVal)) {
          out = out.split(rawVal).join(placeholder);
        }
      }
      return out;
    }
    if (Array.isArray(val)) return val.map(scrub);
    if (val && typeof val === 'object') {
      const next = {};
      for (const [k, v] of Object.entries(val)) {
        next[k] = scrub(v);
      }
      return next;
    }
    return val;
  }

  return scrub(obj);
}

function samePrimitive(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function validateHealThresholds(heal) {
  const mode = heal.heal_mode === 'cross_locale' ? 'cross_locale' : 'normal';
  const minScore = mode === 'cross_locale' ? 0.78 : 0.65;
  const minMargin = mode === 'cross_locale' ? 0.10 : 0.08;
  const score = Number(heal.score ?? 0);
  const margin = Number(heal.margin ?? 0);

  if (score < minScore) {
    return {
      ok: false,
      reason: `Score ${score} below ${mode} threshold ${minScore}`,
    };
  }
  if (margin < minMargin) {
    return {
      ok: false,
      reason: `Margin ${margin} below ${mode} guard ${minMargin}`,
    };
  }
  return { ok: true, mode, score, margin };
}

function appendRejected(spec, entry) {
  const list = Array.isArray(spec.rejected) ? spec.rejected.slice() : [];
  const dup = list.some(
    (r) =>
      (entry.selector && r.selector === entry.selector) ||
      (entry.signature && r.signature === entry.signature)
  );
  if (!dup) {
    list.push({
      ...entry,
      rejected_at: new Date().toISOString(),
    });
  }
  // Capped ring buffer
  return list.slice(-MAX_REJECTED);
}

/**
 * Pure state-machine transition for a single locator entry given a heal candidate + verify outcome.
 * Returns `{ action, locator, reason }`.
 */
export function applyHealTransition(existingLocator, event, opts = {}) {
  const now = opts.now || new Date().toISOString();
  const base = structuredClone(existingLocator || {});
  const heal = event.heal || {};
  const verify = event.verify || {};
  const runtimeVars = event.vars || {};

  // 1. Verify failed -> NEVER promote or add fallback; record candidate in rejected[] blacklist!
  if (!verify.passed || verify.outcome === 'unknown' || verify.outcome === 'error') {
    const rejEntry = {};
    if (heal.candidate_locator && heal.candidate_locator.type === 'css') {
      rejEntry.selector = heal.candidate_locator.selector;
    }
    if (heal.candidate_signature) {
      rejEntry.signature = heal.candidate_signature;
    }
    if (Object.keys(rejEntry).length > 0) {
      rejEntry.reason = verify.reason || (verify.outcome === 'unknown' ? 'unknown_outcome' : 'verify_failed');
      base.rejected = appendRejected(base, rejEntry);
    }
    return {
      action: 'rejected',
      written: Object.keys(rejEntry).length > 0,
      reason: 'Post-verify gate did not pass; candidate blacklisted and write-back blocked.',
      locator: base,
    };
  }

  // 2. Live DOM identity check gate: matches.length === 1 && matches[0] === targetEl
  if (heal.verified_unique !== true) {
    return {
      action: 'skipped',
      written: false,
      reason: 'Live DOM identity check (verified_unique === true) required before write-back.',
      locator: base,
    };
  }

  // 3. Dual-mode threshold & margin guard
  const thresholdCheck = validateHealThresholds(heal);
  if (!thresholdCheck.ok) {
    return {
      action: 'skipped',
      written: false,
      reason: thresholdCheck.reason,
      locator: base,
    };
  }

  if (!heal.candidate_locator || !heal.candidate_locator.type) {
    return {
      action: 'skipped',
      written: false,
      reason: 'Missing candidate_locator primitive.',
      locator: base,
    };
  }

  // 4. Strip concrete runtime values -> %var% placeholders
  const sanitizedCandidate = stripRuntimeVars(heal.candidate_locator, runtimeVars);
  const mode = thresholdCheck.mode;
  const isCrossLocale = mode === 'cross_locale';
  const isNarrowMargin = thresholdCheck.margin < 0.12;
  // Require 2 clean hits for probation -> promotion (strictly enforced for cross-locale or narrow-margin)
  const requiredHits = opts.consensusThreshold ?? (isCrossLocale || isNarrowMargin ? 2 : 2);

  // 5. Cross-locale verified heal: append verified label to i18n[lang]
  let i18nUpdated = false;
  if (isCrossLocale && heal.locale_hint && heal.locale_hint.lang && heal.locale_hint.label) {
    const cleanLabel = stripRuntimeVars(heal.locale_hint.label, runtimeVars);
    const langKey = heal.locale_hint.lang;
    base.i18n = base.i18n && typeof base.i18n === 'object' ? { ...base.i18n } : {};
    const existingList = Array.isArray(base.i18n[langKey])
      ? base.i18n[langKey].slice()
      : base.i18n[langKey]
        ? [base.i18n[langKey]]
        : [];
    if (!existingList.includes(cleanLabel)) {
      existingList.push(cleanLabel);
      base.i18n[langKey] = existingList;
      i18nUpdated = true;
    }
  }

  // 6. If candidate already equals primary, just increment verify_count
  if (base.primary && samePrimitive(base.primary, sanitizedCandidate)) {
    base.verify_count = (base.verify_count || 0) + 1;
    base.status = 'verified';
    return {
      action: 'confirmed_primary',
      written: true,
      i18nUpdated,
      reason: 'Candidate matched primary locator; incremented verify_count.',
      locator: base,
    };
  }

  // 7. Update fallbacks probation entry or promote to primary on consensus
  const fallbacks = Array.isArray(base.fallbacks) ? base.fallbacks.slice() : [];
  const idx = fallbacks.findIndex((fb) => fb && samePrimitive(fb.locator, sanitizedCandidate));

  let entry;
  if (idx >= 0) {
    entry = {
      ...fallbacks[idx],
      hits: (fallbacks[idx].hits || 1) + 1,
      score: thresholdCheck.score,
      margin: thresholdCheck.margin,
      heal_mode: mode,
      updated_at: now,
    };
    fallbacks[idx] = entry;
  } else {
    entry = {
      locator: sanitizedCandidate,
      status: 'probation',
      hits: 1,
      heal_mode: mode,
      score: thresholdCheck.score,
      margin: thresholdCheck.margin,
      updated_at: now,
    };
    fallbacks.unshift(entry);
  }

  // Check consensus promotion threshold
  if (entry.hits >= requiredHits) {
    const oldPrimary = base.primary;
    base.primary = sanitizedCandidate;
    // Remove promoted item from fallbacks and archive old primary as legacy fallback
    const remaining = fallbacks.filter((fb) => !samePrimitive(fb.locator, sanitizedCandidate));
    if (oldPrimary) {
      remaining.push({
        locator: oldPrimary,
        status: 'legacy',
        hits: 0,
        updated_at: now,
      });
    }
    base.fallbacks = remaining;
    base.status = 'verified';
    base.verify_count = (base.verify_count || 0) + 1;
    if (heal.candidate_fingerprint) {
      base.fingerprint = stripRuntimeVars(heal.candidate_fingerprint, runtimeVars);
    }
    return {
      action: 'promoted',
      written: true,
      hits: entry.hits,
      i18nUpdated,
      reason: `Candidate reached consensus (${entry.hits}/${requiredHits} verified hits) and was promoted to primary.`,
      locator: base,
    };
  }

  base.fallbacks = fallbacks;
  return {
    action: 'probation',
    written: true,
    hits: entry.hits,
    requiredHits,
    i18nUpdated,
    reason: `Candidate recorded in fallbacks probation (${entry.hits}/${requiredHits} hits).`,
    locator: base,
  };
}

/**
 * Apply a heal event to storage.
 * By default writes ONLY to the user workspace overlay (`~/.websitegps/overlays/...`, 0700/0600)
 * so installed skill directories remain strictly read-only.
 * Explicit `inPlace: true` is ONLY permitted on mutable non-skill directories.
 */
export function applyHealEvent(event, opts = {}) {
  if (!event || !event.site_id || !event.page_id || !event.locator_name) {
    throw new WebsiteGPSError(
      ERROR_CODES.ARGUMENT_ERROR,
      'Heal event requires site_id, page_id, and locator_name'
    );
  }

  const safeSiteId = assertSafeIdentifier(event.site_id, 'site_id');
  const safePageId = assertSafeIdentifier(event.page_id, 'page_id');
  if (safePageId.includes('/')) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, `Unsafe page_id (must not contain '/'): "${event.page_id}"`);
  }

  const workspaceDir = opts.workspaceDir || getDefaultWorkspaceDir();
  const sitesDir = opts.sitesDir || path.resolve(process.cwd(), 'sites');
  const inPlace = Boolean(opts.inPlace);

  // Locate source page file (if available) to read current locator baseline
  let sourcePagePath = null;
  const siteRoot = assertContainedPath(sitesDir, path.join(sitesDir, ...safeSiteId.split('/')), 'site_id');
  for (const kind of ['canonical', 'parameterized']) {
    const cand = assertContainedPath(siteRoot, path.join(siteRoot, 'pages', kind, `${safePageId}.json`), 'page_id');
    if (fs.existsSync(cand)) {
      sourcePagePath = cand;
      break;
    }
  }

  if (inPlace) {
    const checkTarget = sourcePagePath || siteRoot;
    if (isProtectedSkillPath(checkTarget)) {
      throw new WebsiteGPSError(
        ERROR_CODES.SECURITY_BLOCK,
        `Refusing in-place write to protected read-only skill path: ${checkTarget}`,
        { hint: 'Omit --in-place to write into user workspace overlay (~/.websitegps/overlays/).' }
      );
    }
    if (!sourcePagePath) {
      throw new WebsiteGPSError(
        ERROR_CODES.EMPTY_RESULT,
        `Source page file not found for ${safeSiteId}/${safePageId}`
      );
    }
  }

  const overlaysRoot = path.join(workspaceDir, 'overlays');
  const overlayPath = assertContainedPath(
    overlaysRoot,
    path.join(overlaysRoot, ...safeSiteId.split('/'), `${safePageId}.overlay.json`),
    'overlayPath'
  );

  if (!inPlace && isProtectedSkillPath(overlayPath)) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Refusing to write workspace overlay inside protected read-only skill path: ${overlayPath}`,
      { hint: 'Use a non-protected user workspace directory such as ~/.websitegps/.' }
    );
  }

  let baselineLocator = event.current_locator || null;
  let existingOverlay = null;
  let recoveredCorruptOverlay = false;
  if (fs.existsSync(overlayPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(overlayPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existingOverlay = parsed;
        if (existingOverlay.locators && existingOverlay.locators[event.locator_name]) {
          baselineLocator = existingOverlay.locators[event.locator_name];
        }
      } else {
        recoveredCorruptOverlay = true;
      }
    } catch {
      recoveredCorruptOverlay = true;
    }
  }
  if (!baselineLocator && sourcePagePath) {
    const pageObj = JSON.parse(fs.readFileSync(sourcePagePath, 'utf8'));
    if (pageObj.locators && pageObj.locators[event.locator_name]) {
      baselineLocator = pageObj.locators[event.locator_name];
    }
  }

  const transition = applyHealTransition(baselineLocator || { description: event.locator_name }, event, opts);

  if (!transition.written) {
    return {
      ...transition,
      targetPath: inPlace ? sourcePagePath : overlayPath,
      storage: inPlace ? 'in_place' : 'workspace_overlay',
    };
  }

  if (inPlace) {
    const pageObj = JSON.parse(fs.readFileSync(sourcePagePath, 'utf8'));
    pageObj.locators = pageObj.locators || {};
    pageObj.locators[event.locator_name] = transition.locator;
    pageObj.updated_at = new Date().toISOString();
    let existingMode;
    try {
      existingMode = fs.statSync(sourcePagePath).mode & 0o777;
    } catch {
      existingMode = undefined;
    }
    atomicReplaceFile(sourcePagePath, JSON.stringify(pageObj, null, 2) + '\n', { mode: existingMode });
    return {
      ...transition,
      targetPath: sourcePagePath,
      storage: 'in_place',
    };
  }

  // Write local overlay into user workspace (0700 / 0600, atomic temp-rename)
  const overlayDoc = existingOverlay || {
    v: 1,
    site_id: safeSiteId,
    page_id: safePageId,
    locators: {},
  };
  overlayDoc.locators = overlayDoc.locators || {};
  overlayDoc.locators[event.locator_name] = transition.locator;
  overlayDoc.updated_at = new Date().toISOString();
  writePrivateFile(overlayPath, JSON.stringify(overlayDoc, null, 2) + '\n');

  return {
    ...transition,
    targetPath: overlayPath,
    storage: 'workspace_overlay',
    ...(recoveredCorruptOverlay ? { recovered_corrupt_overlay: true } : {}),
  };
}

function walkOverlayFiles(dir) {
  let st;
  try {
    st = fs.lstatSync(dir);
  } catch {
    return [];
  }
  if (st.isSymbolicLink() || !st.isDirectory()) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkOverlayFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.overlay.json')) {
      results.push(full);
    }
  }
  return results.sort();
}

function redactHomePath(dirPath) {
  const home = path.resolve(os.homedir());
  const abs = path.resolve(dirPath);
  const rel = path.relative(home, abs);
  if (rel === '') return '~';
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    return '~/' + rel.replace(/\\/g, '/');
  }
  return path.basename(abs) || '.websitegps';
}

/**
 * Inspect and export local workspace self-healing overlays as PR-ready patch diffs.
 * Runs fail-closed privacy/secret scanning per patch before returning any exportable records.
 */
export function exportWorkspaceOverlays(opts = {}) {
  const workspaceDir = opts.workspaceDir || getDefaultWorkspaceDir();
  const sitesDir = opts.sitesDir || path.resolve(process.cwd(), 'sites');
  const filterSite = opts.siteId ? assertSafeIdentifier(String(opts.siteId).replace(/\/+$/, ''), 'site_id') : null;
  const promotedOnly = Boolean(opts.promotedOnly);

  const overlaysRoot = path.join(workspaceDir, 'overlays');
  const files = walkOverlayFiles(overlaysRoot);
  const patches = [];
  const skippedCorrupt = [];

  for (const file of files) {
    let overlay;
    try {
      overlay = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!overlay || typeof overlay !== 'object' || Array.isArray(overlay)) {
        skippedCorrupt.push(file);
        continue;
      }
    } catch {
      skippedCorrupt.push(file);
      continue;
    }

    let siteId;
    let pageId;
    try {
      siteId = assertSafeIdentifier(overlay.site_id, 'site_id');
      pageId = assertSafeIdentifier(overlay.page_id, 'page_id');
      if (pageId.includes('/')) {
        throw new Error('page_id must not contain /');
      }
    } catch {
      skippedCorrupt.push(file);
      continue;
    }
    if (filterSite && siteId !== filterSite && !siteId.startsWith(`${filterSite}/`)) continue;

    // Load baseline page if present in sitesDir (strictly contained under pages/<kind>/)
    let baselinePage = null;
    let baselineRelPath = null;
    try {
      const siteRoot = assertContainedPath(sitesDir, path.join(sitesDir, ...siteId.split('/')), 'site_id');
      for (const kind of ['canonical', 'parameterized']) {
        const kindDir = path.join(siteRoot, 'pages', kind);
        const cand = assertContainedPath(kindDir, path.join(kindDir, `${pageId}.json`), 'page_id');
        if (fs.existsSync(cand)) {
          baselinePage = JSON.parse(fs.readFileSync(cand, 'utf8'));
          baselineRelPath = `sites/${siteId}/pages/${kind}/${pageId}.json`;
          break;
        }
      }
    } catch {
      baselinePage = null;
    }

    const locatorDiffs = [];
    for (const [locName, healedLoc] of Object.entries(overlay.locators || {})) {
      if (!healedLoc || typeof healedLoc !== 'object') continue;
      const baseLoc = baselinePage?.locators?.[locName] || null;
      const primaryChanged =
        Boolean(healedLoc.primary) &&
        (!baseLoc || !baseLoc.primary || JSON.stringify(baseLoc.primary) !== JSON.stringify(healedLoc.primary));
      const i18nChanged =
        Boolean(healedLoc.i18n) &&
        JSON.stringify(baseLoc?.i18n || {}) !== JSON.stringify(healedLoc.i18n);
      const probationHits = (healedLoc.fallbacks || []).filter((fb) => fb && fb.status === 'probation').length;
      const rejectedCount = Array.isArray(healedLoc.rejected) ? healedLoc.rejected.length : 0;

      if (promotedOnly && !primaryChanged && !i18nChanged) continue;

      locatorDiffs.push({
        locator: locName,
        status: healedLoc.status || null,
        verify_count: healedLoc.verify_count || 0,
        primary_changed: primaryChanged,
        i18n_changed: i18nChanged,
        probation_candidates: probationHits,
        rejected_count: rejectedCount,
        ...(baseLoc?.primary ? { baseline_primary: baseLoc.primary } : {}),
        ...(healedLoc.primary ? { healed_primary: healedLoc.primary } : {}),
        ...(i18nChanged ? { i18n: healedLoc.i18n } : {}),
      });
    }

    if (locatorDiffs.length > 0) {
      patches.push({
        site_id: siteId,
        page_id: pageId,
        target_file: baselineRelPath,
        updated_at: overlay.updated_at || null,
        changes: locatorDiffs,
      });
    }
  }

  // Fail-closed privacy/secret/PII check per patch with relative label (never leaks absolute local path)
  const violations = [];
  for (const patch of patches) {
    const label = `${patch.site_id}/${patch.page_id}`;
    const patchViolations = scanContentSecurity(JSON.stringify(patch), label);
    if (patchViolations.length > 0) violations.push(...patchViolations);
  }
  if (violations.length > 0) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Blocked heal-export due to ${violations.length} privacy/secret violation(s) in workspace overlays`,
      { details: violations }
    );
  }

  return {
    workspace_dir: redactHomePath(workspaceDir),
    overlay_files_scanned: files.length,
    corrupt_files_skipped: skippedCorrupt.length,
    patches_count: patches.length,
    patches,
  };
}
