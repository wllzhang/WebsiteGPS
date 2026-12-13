/**
 * WebsiteGPS core/compiler.mjs
 * Phase 3 Trajectory-to-Map Distillation Compiler:
 *  - Lean Path extraction (via core/trace.mjs)
 *  - Two-pass URL path templatizer (UUID/int/hex/base62/query + cross-sample :slug)
 *  - Dynamic number (\d+) generalization for resilient locator text/name matchers
 *  - Hash-class-free locator synthesis with %var% placeholder stripping
 *  - Frozen-snapshot incremental atomic patching + cross-file validation + rollback
 *  - Read-only skill directory protection (defaults to user workspace compiled-sites/)
 *  - Draft -> Verified zero-recovery promotion gate (selfHeal: false && healed === false && verify_passed)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ERROR_CODES, WebsiteGPSError } from './errors.mjs';
import { extractRootDomain, stripLocaleFromUrl } from './matcher.mjs';
import {
  ensurePrivateDir,
  getDefaultWorkspaceDir,
  isProtectedSkillPath,
  stripRuntimeVars,
} from './healer.mjs';
import { extractLeanPath, readTraceFile, redactTraceEvent } from './trace.mjs';
import { extractClassTokensFromCss, isLikelyHashClass, validateSites } from './validator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_ID_RE = /^\d+$/;
const LONG_HEX_RE = /^[0-9a-f]{12,}$/i;
const BASE62_TOKEN_RE = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9_-]{10,}$/;
const DYNAMIC_QUERY_KEYS = new Set([
  'id',
  'draft_id',
  'book_id',
  'note_id',
  'item_id',
  'post_id',
  'video_id',
  'article_id',
  'q',
  'query',
  'keyword',
  'search',
  'page',
  'tab',
]);

const STATIC_ROUTE_WORDS = new Set([
  'new', 'create', 'edit', 'settings', 'list', 'upload', 'publish', 'draft', 'drafts',
  'manage', 'search', 'login', 'signin', 'signup', 'rank', 'feed', 'home', 'admin',
  'profile', 'account', 'dashboard', 'explore', 'discover', 'trending', 'help', 'about',
  'submit', 'review', 'inbox', 'messages', 'notifications', 'analytics', 'studio',
]);

const SINGULAR_PARAM_HINTS = {
  books: 'book_id',
  book: 'book_id',
  articles: 'article_id',
  article: 'article_id',
  posts: 'post_id',
  post: 'post_id',
  notes: 'note_id',
  note: 'note_id',
  items: 'item_id',
  item: 'item_id',
  videos: 'video_id',
  video: 'video_id',
  users: 'user_id',
  user: 'user_id',
  projects: 'project_id',
  project: 'project_id',
  drafts: 'draft_id',
  draft: 'draft_id',
  chapters: 'chapter_id',
  chapter: 'chapter_id',
  contracts: 'contract_id',
  contract: 'contract_id',
  issues: 'issue_id',
  pulls: 'pr_id',
  page: 'page_id',
  explore: 'item_id',
  sign: 'contract_id',
  search: 'keyword',
};

const ACTION_TO_METHOD = {
  click: 'click',
  fill: 'fill',
  type: 'type',
  rich_fill: 'rich_fill',
  select: 'select',
  check: 'check',
  uncheck: 'uncheck',
  upload: 'upload',
  hover: 'hover',
  press: 'press',
  read: 'read',
  extract: 'read',
  wait: 'wait',
  focus: 'focus',
  mouse_seq: 'mouse_seq',
};

function sanitizeIdentifier(raw, fallback = 'item') {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function escapeRegexLiteral(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * SkillWeaver-inspired dynamic number generalization:
 * Converts dynamic counts inside labels (e.g. "Comments (42)", "草稿箱 (12)", "3 unread")
 * into a schema-compliant regexMatcher `{ pattern, flags }`.
 */
export function generalizeDynamicNumbers(text) {
  const raw = String(text || '').trim();
  if (!raw) return raw;
  // Detect standalone numbers, bracketed counts "(12)", badge counts "9+", or spaced counters
  const hasDynamicCount =
    /(?:^|[\s([（【:：/])(\d+)(?:\+)?(?:$|[\s)\]）】+条个项件篇评论消息未读])/.test(raw) ||
    /\(\s*\d+\+?\s*\)/.test(raw);
  if (!hasDynamicCount) return raw;

  const escaped = escapeRegexLiteral(raw);
  // Replace escaped digits (and optional escaped plus) with \d+\+?
  const pattern = escaped.replace(/\d+(?:\\\+)?/g, '\\d+\\+?');
  return { pattern: `^${pattern}$`, flags: 'i' };
}

function inferParamName(prevSegment, fallbackName, usedNames) {
  const hint = prevSegment ? SINGULAR_PARAM_HINTS[prevSegment.toLowerCase()] : null;
  let candidate = hint || fallbackName;
  if (!usedNames.has(candidate)) {
    usedNames.add(candidate);
    return candidate;
  }
  let idx = 2;
  while (usedNames.has(`${candidate}_${idx}`)) idx++;
  const unique = `${candidate}_${idx}`;
  usedNames.add(unique);
  return unique;
}

/**
 * Two-pass URL path templatizer (grounded in browserbase/skills browser-to-api):
 *  Pass 1: single-URL semantic segment generalization (UUID, numeric ID, long hex, base62 token, query params)
 *  Pass 2: cross-sample generalization for segments that vary across URLs sharing the same prefix shape
 */
export function templatizeUrls(rawUrls) {
  const parsed = [];
  for (const raw of rawUrls || []) {
    if (!raw || typeof raw !== 'string') continue;
    try {
      const stripped = stripLocaleFromUrl(raw);
      const u = stripped.url;
      const segments = u.pathname.split('/').filter(Boolean);
      const usedParams = new Set();
      const pass1Segments = segments.map((seg, idx) => {
        const prev = idx > 0 ? segments[idx - 1] : '';
        if (UUID_RE.test(seg)) {
          return `:${inferParamName(prev, 'uuid', usedParams)}`;
        }
        if (NUMERIC_ID_RE.test(seg)) {
          return `:${inferParamName(prev, 'id', usedParams)}`;
        }
        if (LONG_HEX_RE.test(seg) || BASE62_TOKEN_RE.test(seg)) {
          return `:${inferParamName(prev, 'slug', usedParams)}`;
        }
        return seg;
      });

      const queryKeys = [];
      for (const [k, v] of u.searchParams.entries()) {
        if (DYNAMIC_QUERY_KEYS.has(k.toLowerCase()) || NUMERIC_ID_RE.test(v) || UUID_RE.test(v) || BASE62_TOKEN_RE.test(v)) {
          queryKeys.push({ key: k, value: v });
        }
      }

      parsed.push({
        raw,
        origin: `${u.protocol}//${u.hostname.toLowerCase()}`,
        hostname: u.hostname.toLowerCase(),
        locale: stripped.locale,
        segments,
        pass1Segments,
        queryKeys,
      });
    } catch {
      // Skip invalid URL entries
    }
  }

  // Pass 2: cross-sample variation detection across URLs sharing origin, length, and leading anchor segment
  const groups = new Map();
  for (const item of parsed) {
    const firstStatic = item.pass1Segments[0] || '';
    const groupKey = `${item.origin}|${item.pass1Segments.length}|${firstStatic}`;
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(item);
  }

  for (const items of groups.values()) {
    if (items.length < 2) continue;
    const segLen = items[0].pass1Segments.length;
    for (let pos = 0; pos < segLen; pos++) {
      // Only compare concrete (non-parameterized) candidate segments, never merging reserved static route actions like /new
      const concreteItems = items.filter((it) => !it.pass1Segments[pos].startsWith(':'));
      if (concreteItems.length < 2) continue;
      // Only generalize a position if ALL preceding positions match across concrete candidates
      const prefixesMatch = concreteItems.every(
        (it) => it.pass1Segments.slice(0, pos).join('/') === concreteItems[0].pass1Segments.slice(0, pos).join('/')
      );
      if (!prefixesMatch) continue;
      const distinct = new Set(concreteItems.map((it) => it.pass1Segments[pos]));
      const hasReservedStatic = Array.from(distinct).some((seg) => STATIC_ROUTE_WORDS.has(seg.toLowerCase()));
      if (distinct.size >= 2 && !hasReservedStatic) {
        const prev = pos > 0 ? concreteItems[0].pass1Segments[pos - 1] : '';
        const used = new Set(
          concreteItems[0].pass1Segments.filter((s) => s.startsWith(':')).map((s) => s.slice(1))
        );
        const paramName = inferParamName(prev, 'slug', used);
        for (const it of concreteItems) {
          it.pass1Segments[pos] = `:${paramName}`;
        }
      }
    }
  }

  // Build final deduplicated page template records
  const byTemplate = new Map();
  for (const item of parsed) {
    const pathTemplate = '/' + item.pass1Segments.join('/');
    const qParts = item.queryKeys
      .map((q) => `${q.key}=:${sanitizeIdentifier(q.key, 'param')}`)
      .sort();
    const fullPattern = qParts.length
      ? `${item.origin}${pathTemplate}?${qParts.join('&')}`
      : `${item.origin}${pathTemplate}`;

    const hasPathParam = item.pass1Segments.some((s) => s.startsWith(':'));
    const hasQueryParam = qParts.length > 0;
    const kind = hasPathParam || hasQueryParam ? 'parameterized' : 'canonical';

    const staticParts = item.pass1Segments.filter((s) => !s.startsWith(':'));
    const pageIdBase = staticParts.length ? staticParts.slice(-2).join('_') : 'home';
    const pageId = sanitizeIdentifier(pageIdBase, kind === 'parameterized' ? 'detail' : 'home');

    if (!byTemplate.has(fullPattern)) {
      byTemplate.set(fullPattern, {
        pattern: fullPattern,
        origin: item.origin,
        hostname: item.hostname,
        pathTemplate,
        kind,
        pageId,
        sampleUrls: [],
        locales: new Set(),
      });
    }
    const rec = byTemplate.get(fullPattern);
    rec.sampleUrls.push(item.raw);
    if (item.locale) rec.locales.add(item.locale);
  }

  // Group patterns by pageId (disambiguating canonical vs parameterized collisions)
  const pageMap = new Map();
  for (const rec of byTemplate.values()) {
    let key = rec.pageId;
    if (pageMap.has(key) && pageMap.get(key).kind !== rec.kind) {
      key = `${rec.pageId}_${rec.kind === 'parameterized' ? 'detail' : 'index'}`;
    }
    if (!pageMap.has(key)) {
      pageMap.set(key, {
        id: key,
        kind: rec.kind,
        hostname: rec.hostname,
        url_patterns: [],
        sampleUrls: [],
        locales: new Set(),
      });
    }
    const pageRec = pageMap.get(key);
    if (!pageRec.url_patterns.includes(rec.pattern)) pageRec.url_patterns.push(rec.pattern);
    pageRec.sampleUrls.push(...rec.sampleUrls);
    for (const loc of rec.locales) pageRec.locales.add(loc);
  }

  return {
    pages: Array.from(pageMap.values()).map((p) => ({
      ...p,
      locales: Array.from(p.locales),
    })),
    urlToPageId: new Map(
      parsed.map((item) => {
        const pathTemplate = '/' + item.pass1Segments.join('/');
        const qParts = item.queryKeys
          .map((q) => `${q.key}=:${sanitizeIdentifier(q.key, 'param')}`)
          .sort();
        const fullPattern = qParts.length
          ? `${item.origin}${pathTemplate}?${qParts.join('&')}`
          : `${item.origin}${pathTemplate}`;
        const rec = byTemplate.get(fullPattern);
        let pageId = rec.pageId;
        if (pageMap.has(`${rec.pageId}_${rec.kind === 'parameterized' ? 'detail' : 'index'}`) && pageMap.get(rec.pageId)?.kind !== rec.kind) {
          pageId = `${rec.pageId}_${rec.kind === 'parameterized' ? 'detail' : 'index'}`;
        }
        return [item.raw, pageId];
      })
    ),
  };
}

function selectorHasHashClass(selector) {
  return extractClassTokensFromCss(String(selector || '')).some((cls) => isLikelyHashClass(cls));
}

function sanitizeFingerprint(fp, runtimeVars) {
  if (!fp || typeof fp !== 'object' || !fp.tag) return undefined;
  const clean = stripRuntimeVars(fp, runtimeVars);
  const out = { tag: String(clean.tag).toLowerCase() };
  if (clean.role) out.role = String(clean.role);
  if (clean.id && !isLikelyHashClass(clean.id)) out.id = String(clean.id);
  if (clean.stableAttrs && typeof clean.stableAttrs === 'object') {
    const attrs = {};
    for (const [k, v] of Object.entries(clean.stableAttrs)) {
      if (typeof v === 'string' && v.length <= 200) attrs[k] = v;
    }
    if (Object.keys(attrs).length) out.stableAttrs = attrs;
  }
  if (Array.isArray(clean.semanticClasses)) {
    const sem = clean.semanticClasses.filter((c) => typeof c === 'string' && c && !isLikelyHashClass(c));
    if (sem.length) out.semanticClasses = sem;
  }
  if (typeof clean.text === 'string' && clean.text.trim()) out.text = clean.text.trim().slice(0, 120);
  if (typeof clean.ariaName === 'string' && clean.ariaName.trim()) out.ariaName = clean.ariaName.trim().slice(0, 120);
  if (typeof clean.anchorLabel === 'string' && clean.anchorLabel.trim()) out.anchorLabel = clean.anchorLabel.trim().slice(0, 120);
  if (typeof clean.iconSig === 'string' && clean.iconSig.trim()) out.iconSig = clean.iconSig.trim().slice(0, 120);
  if (Number.isInteger(clean.siblingIndex) && clean.siblingIndex >= 0) out.siblingIndex = clean.siblingIndex;
  if (Number.isInteger(clean.siblingCount) && clean.siblingCount >= 1) out.siblingCount = clean.siblingCount;
  if (clean.bboxNorm && typeof clean.bboxNorm === 'object') {
    const { x, y, w, h } = clean.bboxNorm;
    if ([x, y, w, h].every((n) => typeof n === 'number' && n >= 0 && n <= 1)) {
      out.bboxNorm = { x, y, w, h };
    }
  }
  if (Array.isArray(clean.ancestorSig) && clean.ancestorSig.length) {
    out.ancestorSig = clean.ancestorSig.slice(0, 12).map((a) => {
      const item = { tag: String(a.tag || 'div').toLowerCase() };
      if (a.role) item.role = String(a.role);
      if (a.id && !isLikelyHashClass(a.id)) item.id = String(a.id);
      if (Array.isArray(a.semanticClasses)) {
        const sc = a.semanticClasses.filter((c) => typeof c === 'string' && c && !isLikelyHashClass(c));
        if (sc.length) item.semanticClasses = sc;
      }
      return item;
    });
  }
  if (typeof clean.lang === 'string' && clean.lang) out.lang = clean.lang;
  return out;
}

function synthesizeLocatorPrimitive(ev, runtimeVars) {
  const cleanEv = stripRuntimeVars(ev, runtimeVars);

  // 1. Respect already-structured locator if hash-class-free
  if (cleanEv.locator && typeof cleanEv.locator === 'object' && cleanEv.locator.type) {
    const loc = structuredClone(cleanEv.locator);
    if (loc.type === 'css' && selectorHasHashClass(loc.selector)) {
      // Fall through to safer synthesis
    } else {
      if (loc.type === 'role_name' && typeof loc.name === 'string') {
        loc.name = generalizeDynamicNumbers(loc.name);
      } else if (loc.type === 'text_bounds' && typeof loc.text === 'string') {
        const gen = generalizeDynamicNumbers(loc.text);
        loc.text = gen;
        if (typeof gen === 'object' && gen.pattern) loc.match = 'regex';
      }
      return loc;
    }
  }

  // 2. Stable attribute selector (data-testid, name, non-hash id)
  const fp = cleanEv.fingerprint || {};
  const attrs = fp.stableAttrs || {};
  if (attrs['data-testid']) {
    return { type: 'css', selector: `[data-testid="${attrs['data-testid']}"]` };
  }
  if (attrs.name && fp.tag) {
    return { type: 'css', selector: `${String(fp.tag).toLowerCase()}[name="${attrs.name}"]` };
  }
  if (fp.id && !isLikelyHashClass(fp.id)) {
    return { type: 'css', selector: `#${fp.id}` };
  }

  // 3. Role + accessible name (with dynamic number generalization)
  const role = cleanEv.role || fp.role;
  const name = cleanEv.aria_name || cleanEv.target_text || fp.ariaName || fp.text;
  if (role && name) {
    return {
      type: 'role_name',
      role: String(role),
      name: generalizeDynamicNumbers(String(name)),
    };
  }

  // 4. Text bounds (with dynamic number generalization)
  if (name) {
    const gen = generalizeDynamicNumbers(String(name));
    return {
      type: 'text_bounds',
      text: gen,
      match: typeof gen === 'object' && gen.pattern ? 'regex' : 'exact',
      leaf_only: true,
    };
  }

  // 5. Semantic CSS selector (rejecting hashed classes)
  if (cleanEv.selector && !selectorHasHashClass(cleanEv.selector)) {
    return { type: 'css', selector: String(cleanEv.selector) };
  }
  if (fp.tag && Array.isArray(fp.semanticClasses)) {
    const safeCls = fp.semanticClasses.find((c) => !isLikelyHashClass(c));
    if (safeCls) {
      return { type: 'css', selector: `${String(fp.tag).toLowerCase()}.${safeCls}` };
    }
  }
  if (role) {
    return { type: 'role_name', role: String(role) };
  }
  return { type: 'css', selector: String(fp.tag || 'button').toLowerCase() };
}

/**
 * Frozen-snapshot atomic filesystem transaction:
 * Writes `fileOps` ({ path, content }), runs `verifyFn()`, and rolls back 100% on failure.
 */
export function applyAtomicPatchWithRollback(fileOps, verifyFn) {
  const snapshots = [];
  const createdDirs = [];

  for (const op of fileOps) {
    const abs = path.resolve(op.path);
    const exists = fs.existsSync(abs);
    snapshots.push({
      path: abs,
      exists,
      content: exists ? fs.readFileSync(abs, 'utf8') : null,
    });
  }

  function ensureDirTracked(dirPath) {
    const missing = [];
    let cur = path.resolve(dirPath);
    while (!fs.existsSync(cur)) {
      missing.push(cur);
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    missing.reverse();
    for (const d of missing) {
      fs.mkdirSync(d, { recursive: true });
      createdDirs.push(d);
    }
  }

  function rollback() {
    for (const snap of snapshots) {
      try {
        if (snap.exists) {
          fs.writeFileSync(snap.path, snap.content, 'utf8');
        } else if (fs.existsSync(snap.path)) {
          fs.unlinkSync(snap.path);
        }
      } catch {
        // Continue restoring remaining files
      }
    }
    // Remove newly created empty directories deepest-first
    for (const d of createdDirs.slice().reverse()) {
      try {
        if (fs.existsSync(d) && fs.readdirSync(d).length === 0) {
          fs.rmdirSync(d);
        }
      } catch {
        // Ignore non-empty dirs
      }
    }
  }

  try {
    for (const op of fileOps) {
      const abs = path.resolve(op.path);
      ensureDirTracked(path.dirname(abs));
      fs.writeFileSync(abs, op.content, 'utf8');
    }
    const verifyResult = verifyFn();
    return { ok: true, verifyResult, rolledBack: false };
  } catch (err) {
    rollback();
    err.rolledBack = true;
    throw err;
  }
}

/**
 * Compile a JSONL trajectory (or array of events) into a validated WebsiteGPS draft site map.
 */
export function compileTrajectory(input, opts = {}) {
  const rawEvents = typeof input === 'string' ? readTraceFile(input) : input;
  if (!Array.isArray(rawEvents) || rawEvents.length === 0) {
    throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, 'Trajectory contains no events to compile');
  }

  const runtimeVars = opts.vars || {};
  const redactedEvents = rawEvents.map((ev) => redactTraceEvent(ev, runtimeVars));
  const leanResult = extractLeanPath(redactedEvents);
  const leanEvents = leanResult.events;
  if (leanEvents.length === 0) {
    throw new WebsiteGPSError(
      ERROR_CODES.EMPTY_RESULT,
      'Lean Path extraction yielded 0 actionable events after stripping noise and failed retries'
    );
  }

  // Collect URLs across lean events
  const urls = leanEvents.map((e) => e.url).filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
  if (urls.length === 0) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Trajectory must contain at least one valid http(s) URL');
  }

  const firstUrl = new URL(urls[0]);
  const rootDomain = opts.rootDomain || extractRootDomain(firstUrl.hostname);
  const subapp = opts.subapp || null;
  const siteId = subapp ? `${rootDomain}/${subapp}` : rootDomain;
  const capId = sanitizeIdentifier(opts.capabilityId || 'compiled_workflow', 'compiled_workflow');
  const capTitle = opts.title || `Compiled ${capId.replace(/[_-]+/g, ' ')}`;
  const capDesc =
    opts.description || `Distilled workflow capability on ${siteId} compiled from a verified exploration trajectory.`;

  // Resolve target sites directory with read-only skill dir protection
  const workspaceDir = opts.workspaceDir || getDefaultWorkspaceDir();
  const targetSitesDir = opts.outDir
    ? path.resolve(opts.outDir)
    : path.join(workspaceDir, 'compiled-sites');

  if (isProtectedSkillPath(targetSitesDir)) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Refusing to compile site map into protected read-only skill path: ${targetSitesDir}`,
      { hint: 'Omit --out-dir to compile into user workspace (~/.websitegps/compiled-sites/).' }
    );
  }
  if (!opts.outDir) {
    ensurePrivateDir(targetSitesDir);
  }

  // Two-pass URL templatization
  const templated = templatizeUrls(urls);
  const siteDir = path.join(targetSitesDir, ...siteId.split('/'));
  const now = opts.now || new Date().toISOString();

  // Group interactive events by pageId
  const locatorsByPage = new Map();
  const slotOrder = [];
  const inferredInputs = new Map();
  let isMutating = false;

  for (const ev of leanEvents) {
    const action = String(ev.action || ev.type || '').toLowerCase();
    if (action === 'navigate' || action === 'verify') continue;

    const pageId = templated.urlToPageId.get(ev.url) || templated.pages[0].id;
    if (!locatorsByPage.has(pageId)) locatorsByPage.set(pageId, {});
    const pageLocs = locatorsByPage.get(pageId);

    const locBase =
      ev.locator_name ||
      ev.param_name ||
      ev.aria_name ||
      ev.target_text ||
      (ev.fingerprint && (ev.fingerprint.stableAttrs?.['data-testid'] || ev.fingerprint.ariaName || ev.fingerprint.text)) ||
      `${action}_target`;
    const locName = sanitizeIdentifier(locBase, `${action}_target`);

    const method = ACTION_TO_METHOD[action] || 'click';
    if (['fill', 'type', 'rich_fill', 'upload', 'check', 'uncheck', 'select'].includes(method)) {
      isMutating = true;
    }

    const prim = synthesizeLocatorPrimitive(ev, runtimeVars);
    const fp = sanitizeFingerprint(ev.fingerprint, runtimeVars);
    const existing = pageLocs[locName];

    if (!existing) {
      pageLocs[locName] = {
        description: String(ev.description || `Compiled ${method} locator for ${locName}.`).slice(0, 512),
        primary: prim,
        ...(ev.root_hint ? { root_hint: String(ev.root_hint) } : {}),
        allow_methods: [method],
        status: 'draft',
        verify_count: 0,
        ...(fp ? { fingerprint: fp } : {}),
      };
      if (!slotOrder.includes(locName)) slotOrder.push(locName);
    } else if (!existing.allow_methods.includes(method)) {
      existing.allow_methods.push(method);
    }

    // Infer inputSchema parameters from %var% placeholders or explicit param_name
    const valStr = typeof ev.value === 'string' ? ev.value : '';
    const placeholderMatches = valStr.match(/%([A-Za-z0-9_]+)%/g) || [];
    for (const m of placeholderMatches) {
      const pName = m.slice(1, -1);
      if (!inferredInputs.has(pName)) {
        inferredInputs.set(pName, {
          type: 'string',
          description: `Input parameter "${pName}" filled into ${locName}.`,
        });
      }
    }
    if (ev.param_name && !inferredInputs.has(ev.param_name)) {
      inferredInputs.set(ev.param_name, {
        type: 'string',
        description: `Input parameter "${ev.param_name}" for ${locName}.`,
      });
    }
  }

  // Also add URL template params to inputSchema
  for (const p of templated.pages) {
    for (const pat of p.url_patterns) {
      const matches = pat.match(/:([A-Za-z0-9_]+)/g) || [];
      for (const m of matches) {
        const pName = m.slice(1);
        if (!inferredInputs.has(pName)) {
          inferredInputs.set(pName, {
            type: 'string',
            description: `Route parameter "${pName}" extracted from ${p.id} URL pattern.`,
          });
        }
      }
    }
  }

  // Load existing site.json for incremental frozen-snapshot merge (NEVER wholesale-overwrite)
  const siteJsonPath = path.join(siteDir, 'site.json');
  const existingSite = fs.existsSync(siteJsonPath) ? JSON.parse(fs.readFileSync(siteJsonPath, 'utf8')) : null;
  const hostnames = Array.from(
    new Set([
      ...(existingSite ? existingSite.domains : []),
      ...templated.pages.map((p) => p.hostname),
    ])
  );
  const locales = Array.from(
    new Set([
      ...(existingSite && existingSite.supported_locales ? existingSite.supported_locales : []),
      ...templated.pages.flatMap((p) => p.locales),
    ])
  );

  const fileOps = [];
  const mergedPagesIndex = existingSite ? structuredClone(existingSite.pages || []) : [];
  const involvedPageIds = [];

  for (const p of templated.pages) {
    involvedPageIds.push(p.id);
    const relPagePath = `pages/${p.kind}/${p.id}.json`;
    const absPagePath = path.join(siteDir, relPagePath);
    const existingPage = fs.existsSync(absPagePath) ? JSON.parse(fs.readFileSync(absPagePath, 'utf8')) : null;

    const mergedPatterns = Array.from(
      new Set([...(existingPage ? existingPage.url_patterns : []), ...p.url_patterns])
    );
    const mergedLocators = {
      ...(existingPage ? existingPage.locators : {}),
      ...(locatorsByPage.get(p.id) || {}),
    };

    const pageDoc = {
      v: 1,
      id: p.id,
      kind: p.kind,
      title: (existingPage && existingPage.title) || `${siteId} ${p.id}`,
      description:
        (existingPage && existingPage.description) ||
        `Compiled ${p.kind} page map for ${p.url_patterns[0]}.`,
      status: (existingPage && existingPage.status) || 'draft',
      verify_count: (existingPage && existingPage.verify_count) || 0,
      url_patterns: mergedPatterns,
      ...(existingPage && existingPage.root_hint ? { root_hint: existingPage.root_hint } : {}),
      locators: mergedLocators,
      updated_at: now,
    };

    fileOps.push({ path: absPagePath, content: JSON.stringify(pageDoc, null, 2) + '\n' });

    const idxPos = mergedPagesIndex.findIndex((item) => item.id === p.id);
    const indexEntry = {
      id: p.id,
      kind: p.kind,
      path: relPagePath,
      url_patterns: mergedPatterns,
      description: pageDoc.description,
      status: pageDoc.status,
    };
    if (idxPos >= 0) mergedPagesIndex[idxPos] = indexEntry;
    else mergedPagesIndex.push(indexEntry);
  }

  // Build capability.json (always emitted as status: "draft", verify_count: 0)
  const capRelPath = `capabilities/${capId}/capability.json`;
  const capAbsPath = path.join(siteDir, capRelPath);
  const guideAbsPath = path.join(siteDir, `capabilities/${capId}/GUIDE.md`);

  const readOnly = opts.readOnly !== undefined ? Boolean(opts.readOnly) : !isMutating;
  const inputProps = Object.fromEntries(inferredInputs.entries());
  const capDoc = {
    v: 1,
    id: capId,
    title: capTitle.slice(0, 160),
    description: capDesc.slice(0, 512),
    status: 'draft',
    verify_count: 0,
    guide: 'GUIDE.md',
    pages: involvedPageIds,
    annotations: {
      readOnlyHint: readOnly,
      untrustedContentHint: readOnly,
      consequentialHint: !readOnly,
      debugging: false,
    },
    inputSchema: {
      type: 'object',
      properties: inputProps,
      required: Object.keys(inputProps),
      additionalProperties: false,
    },
    strategies: [
      {
        type: readOnly ? 'dom_extract' : 'slot_workflow',
        description: readOnly
          ? 'Extract structured fields via compiled WebsiteGPS locators.'
          : 'Execute compiled slot workflow through dom_radar interaction atoms.',
        ...(readOnly ? {} : { slots: { required: slotOrder.length ? slotOrder : ['primary_action'] } }),
      },
    ],
    modes: readOnly ? ['read'] : ['draft', 'ready_handoff'],
    default_mode: readOnly ? 'read' : 'draft',
    retry_policy: readOnly ? 'as_is' : 'check_first',
    verify: {
      description:
        opts.verifyDescription ||
        'Confirm post-action DOM state or floating feedback confirms goal completion without errors.',
      strategy: readOnly ? 'output_schema' : 'dom_state',
      exclude_editable: true,
    },
    updated_at: now,
  };

  const guideMd = [
    `# ${capDoc.title} (\`${siteId}\`)`,
    '',
    '> **Status**: `draft` (compiled from Lean Path trajectory; requires 1 zero-recovery replay via `websitegps promote` to reach `verified`).',
    '',
    '## Compiled Pages',
    ...templated.pages.map((p) => `- \`${p.id}\` (\`${p.kind}\`): ${p.url_patterns.join(', ')}`),
    '',
    '## Compiled Spine',
    ...(slotOrder.length ? slotOrder.map((s, i) => `${i + 1}. \`${s}\``) : ['1. Direct observation/extraction']),
    '',
    '## Verification & Promotion',
    '- Re-run with `window.__gps.audit(page.locators, { selfHeal: false })`.',
    '- Promote to `verified` only after a clean zero-recovery run (`healed: false`, `verify_passed: true`).',
    '',
  ].join('\n');

  fileOps.push({ path: capAbsPath, content: JSON.stringify(capDoc, null, 2) + '\n' });
  fileOps.push({ path: guideAbsPath, content: guideMd });

  // Merge capability into site.json
  const mergedCapsIndex = existingSite ? structuredClone(existingSite.capabilities || []) : [];
  const capEntry = {
    id: capId,
    path: capRelPath,
    title: capDoc.title,
    description: capDoc.description,
    status: 'draft',
  };
  const capPos = mergedCapsIndex.findIndex((c) => c.id === capId);
  if (capPos >= 0) mergedCapsIndex[capPos] = capEntry;
  else mergedCapsIndex.push(capEntry);

  const siteDoc = {
    v: 1,
    id: siteId,
    root_domain: rootDomain,
    ...(subapp ? { subapp } : {}),
    title: (existingSite && existingSite.title) || opts.siteTitle || `${rootDomain}${subapp ? ` (${subapp})` : ''}`,
    description:
      (existingSite && existingSite.description) ||
      opts.siteDescription ||
      `Compiled WebsiteGPS site map for ${siteId}.`,
    domains: hostnames,
    ...(existingSite && existingSite.path_prefixes ? { path_prefixes: existingSite.path_prefixes } : {}),
    ...(existingSite && existingSite.auth_redirect_hosts ? { auth_redirect_hosts: existingSite.auth_redirect_hosts } : {}),
    ...(existingSite && existingSite.default_locale ? { default_locale: existingSite.default_locale } : {}),
    ...(locales.length ? { supported_locales: locales } : {}),
    status: (existingSite && existingSite.status) || 'draft',
    health_score: (existingSite && existingSite.health_score) ?? 0.5,
    ...(existingSite && existingSite.shared ? { shared: existingSite.shared } : {}),
    pages: mergedPagesIndex,
    capabilities: mergedCapsIndex,
    ...(existingSite && existingSite.cross_site_refs ? { cross_site_refs: existingSite.cross_site_refs } : {}),
    updated_at: now,
  };

  fileOps.push({ path: siteJsonPath, content: JSON.stringify(siteDoc, null, 2) + '\n' });

  // Apply frozen-snapshot atomic write + fail-closed validation (rollback 100% on any violation)
  const tx = applyAtomicPatchWithRollback(fileOps, () => {
    const valRes = validateSites({
      repoRoot: opts.repoRoot || REPO_ROOT,
      sitesDir: targetSitesDir,
      allowRemovals: 0,
      writeRegistry: Boolean(opts.writeRegistry),
    });
    if (valRes.securityViolations.length > 0) {
      throw new WebsiteGPSError(
        ERROR_CODES.SECURITY_BLOCK,
        `Compiled output blocked by security scanner (${valRes.securityViolations.length} violation(s)); rolled back.`,
        { details: valRes.securityViolations }
      );
    }
    if (!valRes.ok) {
      throw new WebsiteGPSError(
        ERROR_CODES.ARGUMENT_ERROR,
        `Compiled output failed schema/cross-file validation (${valRes.errors.length} error(s)); rolled back.`,
        { details: valRes.errors }
      );
    }
    return valRes;
  });

  return {
    compiled: true,
    status: 'draft',
    site_id: siteId,
    capability_id: capId,
    sitesDir: targetSitesDir,
    pages: templated.pages.map((p) => ({ id: p.id, kind: p.kind, url_patterns: p.url_patterns })),
    leanStats: leanResult.stats,
    warnings: tx.verifyResult.warnings,
    filesWritten: fileOps.map((f) => f.path),
  };
}

/**
 * Draft -> Verified zero-recovery promotion gate (grounded in SkillWeaver):
 * Requires an exception-free replay with selfHeal disabled, 0 self-heals triggered, and verify_passed === true.
 */
export function promoteDraftToVerified(opts = {}) {
  const { siteId, capabilityId, replay } = opts;
  if (!siteId || !capabilityId || !replay || typeof replay !== 'object') {
    throw new WebsiteGPSError(
      ERROR_CODES.ARGUMENT_ERROR,
      'Promotion requires siteId, capabilityId, and replay report object'
    );
  }

  const sitesDir = path.resolve(opts.sitesDir || path.join(opts.workspaceDir || getDefaultWorkspaceDir(), 'compiled-sites'));
  if (isProtectedSkillPath(sitesDir)) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Refusing to promote inside protected read-only skill path: ${sitesDir}`
    );
  }

  // Zero-recovery gate checks
  const gateFailures = [];
  if (replay.verify_passed !== true) gateFailures.push('verify_passed must be true');
  if (replay.outcome !== 'ok') gateFailures.push(`outcome must be "ok" (got "${replay.outcome}")`);
  if (replay.self_heal_disabled !== true) gateFailures.push('replay must run with selfHeal: false (self_heal_disabled: true)');
  if (replay.healed === true || Number(replay.healed_count || 0) > 0) {
    gateFailures.push('zero-recovery gate requires 0 self-heals during replay');
  }
  if (gateFailures.length > 0) {
    return {
      promoted: false,
      status: 'draft',
      site_id: siteId,
      capability_id: capabilityId,
      reasons: gateFailures,
    };
  }

  const siteDir = path.join(sitesDir, ...siteId.split('/'));
  const siteJsonPath = path.join(siteDir, 'site.json');
  if (!fs.existsSync(siteJsonPath)) {
    throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Site not found for promotion: ${siteId}`);
  }

  const siteDoc = JSON.parse(fs.readFileSync(siteJsonPath, 'utf8'));
  const capMeta = (siteDoc.capabilities || []).find((c) => c.id === capabilityId);
  if (!capMeta) {
    throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Capability "${capabilityId}" not found under ${siteId}`);
  }
  const capAbsPath = path.join(siteDir, capMeta.path);
  if (!fs.existsSync(capAbsPath)) {
    throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Capability file missing: ${capAbsPath}`);
  }

  const now = opts.now || new Date().toISOString();
  const capDoc = JSON.parse(fs.readFileSync(capAbsPath, 'utf8'));
  capDoc.status = 'verified';
  capDoc.verify_count = (capDoc.verify_count || 0) + 1;
  capDoc.updated_at = now;

  const fileOps = [{ path: capAbsPath, content: JSON.stringify(capDoc, null, 2) + '\n' }];

  // Promote referenced local pages & their locators
  const localPages = (capDoc.pages || []).filter((p) => typeof p === 'string');
  for (const pageId of localPages) {
    const pMeta = (siteDoc.pages || []).find((p) => p.id === pageId);
    if (!pMeta) continue;
    const pAbs = path.join(siteDir, pMeta.path);
    if (!fs.existsSync(pAbs)) continue;
    const pDoc = JSON.parse(fs.readFileSync(pAbs, 'utf8'));
    pDoc.status = 'verified';
    pDoc.verify_count = (pDoc.verify_count || 0) + 1;
    pDoc.updated_at = now;
    for (const loc of Object.values(pDoc.locators || {})) {
      loc.status = 'verified';
      loc.verify_count = (loc.verify_count || 0) + 1;
    }
    pMeta.status = 'verified';
    fileOps.push({ path: pAbs, content: JSON.stringify(pDoc, null, 2) + '\n' });
  }

  capMeta.status = 'verified';
  const allCapsVerified = (siteDoc.capabilities || []).every((c) => c.status === 'verified');
  if (allCapsVerified) siteDoc.status = 'verified';
  const verifiedRatio =
    (siteDoc.capabilities || []).filter((c) => c.status === 'verified').length /
    Math.max(1, (siteDoc.capabilities || []).length);
  siteDoc.health_score = Number(Math.max(siteDoc.health_score || 0, Math.min(1, 0.5 + verifiedRatio * 0.45)).toFixed(2));
  siteDoc.updated_at = now;

  fileOps.push({ path: siteJsonPath, content: JSON.stringify(siteDoc, null, 2) + '\n' });

  const tx = applyAtomicPatchWithRollback(fileOps, () => {
    const valRes = validateSites({
      repoRoot: opts.repoRoot || REPO_ROOT,
      sitesDir,
      allowRemovals: 0,
      writeRegistry: Boolean(opts.writeRegistry),
    });
    if (valRes.securityViolations.length > 0) {
      throw new WebsiteGPSError(ERROR_CODES.SECURITY_BLOCK, 'Promotion blocked by security check; rolled back.', {
        details: valRes.securityViolations,
      });
    }
    if (!valRes.ok) {
      throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Promotion failed validation; rolled back.', {
        details: valRes.errors,
      });
    }
    return valRes;
  });

  return {
    promoted: true,
    status: 'verified',
    site_id: siteId,
    capability_id: capabilityId,
    verify_count: capDoc.verify_count,
    site_status: siteDoc.status,
    health_score: siteDoc.health_score,
    registryUpdated: Boolean(opts.writeRegistry),
    warnings: tx.verifyResult.warnings,
  };
}
