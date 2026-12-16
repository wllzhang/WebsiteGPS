/**
 * WebsiteGPS core/dom_radar.js (v1.0)
 * Zero-dependency pure W3C/DOM in-page radar, multi-root locator engine,
 * compact snapshot, orthogonal interaction atoms, visual ref overlay, and passive network tap.
 * Exposes non-enumerable `window.__gps`. Idempotent on re-injection.
 */
(function installWebsiteGPS(global) {
  'use strict';

  const VERSION = '1.0.0';
  const MAX_NODES = 100000;
  const MAX_DEPTH = 512;
  const COMPOUND_SELECT_OPTIONS_CAP = 50;
  const COMPOUND_LABEL_CAP = 80;
  const ZERO_WIDTH_RE = /[\uFEFF\u200B\u200C\u200D\u2060]/g;

  // ── 1. Prototype-Safe DOM Access (DOM Clobbering Defense) ─────────────────
  const domToString = Object.prototype.toString;
  const domDescriptors = new WeakMap();

  function isDomNamedHost(o) {
    if (!o || typeof o !== 'object') return false;
    const tag = domToString.call(o);
    if (tag === '[object HTMLFormElement]' || tag === '[object HTMLDocument]' || tag === '[object Document]' || tag === '[object XMLDocument]') {
      return true;
    }
    try {
      if ((global.HTMLFormElement && o instanceof global.HTMLFormElement) || (global.Document && o instanceof global.Document)) return true;
    } catch (_) {}
    return false;
  }

  function domDescriptor(o, prop) {
    const proto = Object.getPrototypeOf(o);
    if (!proto) return null;
    let props = domDescriptors.get(proto);
    if (!props) {
      props = new Map();
      domDescriptors.set(proto, props);
    }
    if (!props.has(prop)) {
      let found = null;
      for (let p = proto; p; p = Object.getPrototypeOf(p)) {
        const d = Object.getOwnPropertyDescriptor(p, prop);
        if (d) { found = d; break; }
      }
      props.set(prop, found);
    }
    return props.get(prop);
  }

  function domGet(o, prop) {
    if (o == null) return undefined;
    if (!isDomNamedHost(o)) return o[prop];
    const d = domDescriptor(o, prop);
    return d ? (d.get ? d.get.call(o) : d.value) : undefined;
  }

  function domCall(o, prop) {
    if (o == null) return undefined;
    const args = [];
    for (let i = 2; i < arguments.length; i++) args.push(arguments[i]);
    const fn = !isDomNamedHost(o)
      ? o[prop]
      : ((d) => (d ? (d.get ? d.get.call(o) : d.value) : undefined))(domDescriptor(o, prop));
    return typeof fn === 'function' ? fn.apply(o, args) : undefined;
  }

  function cleanText(s) {
    return typeof s === 'string' ? s.replace(ZERO_WIDTH_RE, '').replace(/\s+/g, ' ').trim() : '';
  }

  function getTag(el) {
    if (!el) return '';
    const ln = domGet(el, 'localName');
    if (typeof ln === 'string' && ln) return ln.toLowerCase();
    const tn = domGet(el, 'tagName');
    return typeof tn === 'string' ? tn.toLowerCase() : '';
  }

  function getAttr(el, name) {
    const v = domCall(el, 'getAttribute', name);
    return typeof v === 'string' ? v : null;
  }

  function hasAttr(el, name) {
    return Boolean(domCall(el, 'hasAttribute', name));
  }

  function getOwnerDoc(el) {
    if (!el) return global.document;
    return domGet(el, 'nodeType') === 9 ? el : domGet(el, 'ownerDocument') || global.document;
  }

  function getOwnerWin(el) {
    const doc = getOwnerDoc(el);
    return (doc && domGet(doc, 'defaultView')) || global;
  }

  const EMPTY_STYLE = Object.freeze({
    display: '', visibility: 'visible', cursor: 'auto', opacity: '1', position: 'static', zIndex: 'auto',
    borderLeftWidth: '0', borderTopWidth: '0', borderRightWidth: '0', borderBottomWidth: '0',
    paddingLeft: '0', paddingTop: '0', paddingRight: '0', paddingBottom: '0',
  });

  function getStyle(el, styleCache) {
    if (styleCache && styleCache.has(el)) return styleCache.get(el);
    let cs = null;
    try {
      const win = getOwnerWin(el);
      cs = win.getComputedStyle ? win.getComputedStyle(el) : null;
    } catch (_) {}
    const res = cs || EMPTY_STYLE;
    if (styleCache) styleCache.set(el, res);
    return res;
  }

  function getDocLang(doc) {
    const d = doc || global.document;
    const html = d ? domGet(d, 'documentElement') : null;
    let lang = html ? (getAttr(html, 'lang') || domGet(html, 'lang') || '') : '';
    if (!lang && d) {
      const body = domGet(d, 'body');
      if (body) lang = getAttr(body, 'lang') || '';
    }
    if (!lang && d) {
      try {
        const meta = domCall(d, 'querySelector', 'meta[http-equiv="content-language" i], meta[http-equiv="Content-Language"]');
        if (meta) lang = getAttr(meta, 'content') || '';
      } catch (_) {}
    }
    return String(lang).split(',')[0].trim();
  }

  function baseLang(lang) {
    return String(lang || '').trim().toLowerCase().split(/[-_]/)[0];
  }

  function isElementNode(n) {
    return Boolean(n && domGet(n, 'nodeType') === 1);
  }

  function isShadowRootNode(n) {
    if (!n || typeof n !== 'object') return false;
    try { if (global.ShadowRoot && n instanceof global.ShadowRoot) return true; } catch (_) {}
    return domGet(n, 'nodeType') === 11 && Boolean(domGet(n, 'host'));
  }

  // ── 2. Pure W3C Constants & Opt-In Site DOM Hints ─────────────────────────
  const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'head', 'meta', 'link', 'title', 'base']);
  const LAYOUT_CONTAINER_TAGS = new Set([
    'html', 'body', 'main', 'nav', 'aside', 'header', 'footer', 'section', 'article', 'form', 'ul', 'ol', 'table', 'tbody', 'thead',
  ]);
  const INTERACTIVE_DESCENDANT_SELECTOR =
    'a[href], button, input:not([type="hidden"]), textarea, select, [contenteditable=""], [contenteditable="true"], [role="button"], [role="link"], [role="textbox"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"]';
  const INTERACTIVE_ROLES = new Set([
    'button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'listbox',
    'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'searchbox',
    'slider', 'spinbutton', 'switch', 'tab', 'treeitem',
  ]);
  const CONTEXT_ROLES = new Set(['heading', 'img', 'image', 'cell', 'gridcell', 'columnheader', 'rowheader', 'caption', 'figure']);
  const NAME_FROM_CONTENT_ROLES = new Set([
    'button', 'link', 'heading', 'cell', 'gridcell', 'columnheader', 'rowheader',
    'option', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'checkbox',
    'radio', 'switch', 'treeitem', 'tooltip',
  ]);
  const NATIVE_INTERACTIVE_TAGS = new Set(['a', 'button', 'input', 'select', 'textarea', 'details', 'summary']);

  function safeTextContent(el, maxChars) {
    if (!el) return '';
    const cap = maxChars > 0 ? maxChars : 4096;
    const chunks = [];
    let len = 0;
    function walk(node, depth) {
      if (!node || depth > 64 || len >= cap) return;
      const nt = domGet(node, 'nodeType');
      if (nt === 3) {
        const raw = domGet(node, 'data') || '';
        if (raw) { chunks.push(raw); len += raw.length; }
        return;
      }
      if (nt === 1 && SKIP_TAGS.has(getTag(node))) return;
      if (nt === 1 || nt === 11) {
        const kids = domGet(node, 'childNodes') || [];
        for (let i = 0; i < kids.length && len < cap; i++) walk(kids[i], depth + 1);
      }
    }
    walk(el, 0);
    return cleanText(chunks.join(' '));
  }

  function createEmptyDomHints() {
    return { overlay_containers: [], aria_hidden_visible_wrappers: [], disabled_classes: [], feedback_classes: [], hash_class_prefixes: [] };
  }

  function normalizeHintArray(arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    const seen = new Set();
    for (let i = 0; i < arr.length; i++) {
      const s = typeof arr[i] === 'string' ? arr[i].trim() : '';
      if (s && !seen.has(s)) { seen.add(s); out.push(s); }
    }
    return out;
  }

  let domHintsConfig = createEmptyDomHints();
  let ariaHiddenWrapperSet = new Set();
  let disabledClassSet = new Set();
  let feedbackHintTokens = [];
  let hashClassPrefixes = [];

  function resetDomHints() {
    domHintsConfig = createEmptyDomHints();
    ariaHiddenWrapperSet = new Set();
    disabledClassSet = new Set();
    feedbackHintTokens = [];
    hashClassPrefixes = [];
  }

  function configure(domHints) {
    resetDomHints();
    if (domHints && typeof domHints === 'object' && !Array.isArray(domHints)) {
      domHintsConfig = {
        overlay_containers: normalizeHintArray(domHints.overlay_containers),
        aria_hidden_visible_wrappers: normalizeHintArray(domHints.aria_hidden_visible_wrappers),
        disabled_classes: normalizeHintArray(domHints.disabled_classes),
        feedback_classes: normalizeHintArray(domHints.feedback_classes),
        hash_class_prefixes: normalizeHintArray(domHints.hash_class_prefixes),
      };
      ariaHiddenWrapperSet = new Set(domHintsConfig.aria_hidden_visible_wrappers);
      disabledClassSet = new Set(domHintsConfig.disabled_classes);
      feedbackHintTokens = domHintsConfig.feedback_classes.map((s) => s.toLowerCase());
      hashClassPrefixes = domHintsConfig.hash_class_prefixes.map((s) => s.toLowerCase());
    }
    return {
      ok: true,
      dom_hints: {
        overlay_containers: domHintsConfig.overlay_containers.slice(),
        aria_hidden_visible_wrappers: domHintsConfig.aria_hidden_visible_wrappers.slice(),
        disabled_classes: domHintsConfig.disabled_classes.slice(),
        feedback_classes: domHintsConfig.feedback_classes.slice(),
        hash_class_prefixes: domHintsConfig.hash_class_prefixes.slice(),
      },
    };
  }

  function matchesConfiguredPrefix(lowerToken, list) {
    for (let i = 0; i < list.length; i++) {
      const hint = list[i];
      if (!hint) continue;
      if (lowerToken === hint || ((hint.endsWith('-') || hint.endsWith('_')) && lowerToken.startsWith(hint))) return true;
      if (lowerToken.startsWith(hint + '-') || lowerToken.startsWith(hint + '_')) return true;
    }
    return false;
  }

  function isHashClass(cls) {
    if (!cls || cls.length > 64) return true;
    if (/^(?:css-[a-z0-9]{4,}|sc-[a-zA-Z]{5,}|jsx-\d{5,}|_[a-zA-Z0-9]{6,})$/i.test(cls)) return true;
    if (/__[a-zA-Z0-9_-]+___[a-zA-Z0-9]{4,}$/.test(cls) || /^[a-zA-Z][a-zA-Z0-9_-]*[-_][0-9a-f]{6,}$/i.test(cls)) return true;
    if (hashClassPrefixes.length > 0) {
      const lower = cls.toLowerCase();
      for (let i = 0; i < hashClassPrefixes.length; i++) {
        const p = hashClassPrefixes[i];
        if (lower.startsWith(p) && /^[a-z0-9]{5,}$/i.test(cls.slice(p.length))) return true;
      }
    }
    const m = cls.match(/[-_]([a-zA-Z0-9]{5,})$/);
    if (m) {
      const suf = m[1];
      if (/[0-9]/.test(suf) && /[a-zA-Z]/.test(suf) && !/^(v\d+|h[1-6]|col\d+|row\d+|size\d+|lg\d+|md\d+|sm\d+|xs\d+|xl\d+|2xl|3xl|mt\d+|mb\d+|px\d+|py\d+|w\d+|h\d+)$/i.test(suf)) {
        return true;
      }
    }
    return false;
  }

  function isHashId(id) {
    if (!id) return true;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || /^:r[0-9a-z]+:$/i.test(id)) return true;
    if (hashClassPrefixes.length > 0) {
      const lower = id.toLowerCase();
      for (let i = 0; i < hashClassPrefixes.length; i++) {
        const p = hashClassPrefixes[i];
        if (lower.startsWith(p) && /^[a-z0-9_-]*\d{2,}$/i.test(id.slice(p.length))) return true;
      }
    }
    return /^[a-zA-Z_-]*\d{5,}$/.test(id) || isHashClass(id);
  }

  // ── 3. Multi-Root Traversal & Exact Iframe Geometry ───────────────────────
  const docToFrameEl = new WeakMap();

  function getComposedParent(el) {
    if (!el) return null;
    const slot = domGet(el, 'assignedSlot');
    if (slot) return slot;
    const pe = domGet(el, 'parentElement');
    if (pe) return pe;
    const pn = domGet(el, 'parentNode');
    return pn && isShadowRootNode(pn) ? domGet(pn, 'host') || null : null;
  }

  function getComposedChildren(node) {
    if (!node) return [];
    const tag = getTag(node);
    const sr = isElementNode(node) ? domGet(node, 'shadowRoot') : null;
    if (sr) return Array.from(domGet(sr, 'childNodes') || []);
    if (tag === 'slot') {
      try {
        const assigned = domCall(node, 'assignedNodes', { flatten: true });
        if (assigned && assigned.length > 0) return Array.from(assigned);
      } catch (_) {}
      return Array.from(domGet(node, 'childNodes') || []);
    }
    if (tag === 'iframe' || tag === 'frame') {
      try {
        const cdoc = domGet(node, 'contentDocument');
        if (cdoc) {
          docToFrameEl.set(cdoc, node);
          const croot = domGet(cdoc, 'body') || domGet(cdoc, 'documentElement');
          if (croot) return [croot];
        }
      } catch (_) {}
      return [];
    }
    return Array.from(domGet(node, 'childNodes') || []);
  }

  function getElementRectLocal(el, styleCache) {
    const cs = getStyle(el, styleCache);
    if (cs.display === 'contents') {
      try {
        const range = domCall(getOwnerDoc(el), 'createRange');
        range.selectNodeContents(el);
        const r = range.getBoundingClientRect();
        const w = r.width || 0;
        const h = r.height || 0;
        const l = r.left || 0;
        const t = r.top || 0;
        return { left: l, top: t, right: l + w, bottom: t + h, width: w, height: h };
      } catch (_) {}
    }
    const r = domCall(el, 'getBoundingClientRect') || {};
    const left = typeof r.left === 'number' ? r.left : (typeof r.x === 'number' ? r.x : 0);
    const top = typeof r.top === 'number' ? r.top : (typeof r.y === 'number' ? r.y : 0);
    const width = typeof r.width === 'number' ? r.width : 0;
    const height = typeof r.height === 'number' ? r.height : 0;
    return { left, top, right: left + width, bottom: top + height, width, height };
  }

  function getShadowHostDocument(el) {
    let cur = el;
    let hostDoc = null;
    for (let guard = 0; cur && guard < 32; guard++) {
      let root = null;
      try { root = domCall(cur, 'getRootNode'); } catch (_) {}
      if (!root || root === cur) {
        let p = cur;
        for (let pg = 0; p && pg < MAX_DEPTH; pg++) {
          const pn = domGet(p, 'parentNode');
          if (!pn) { root = p; break; }
          p = pn;
        }
      }
      if (root && isShadowRootNode(root)) {
        const host = domGet(root, 'host');
        if (!host) break;
        hostDoc = getOwnerDoc(host);
        cur = host;
      } else {
        break;
      }
    }
    return hostDoc;
  }

  function getViewportRect(el, styleCache) {
    const local = getElementRectLocal(el, styleCache);
    let { left, top, width, height } = local;
    let cx = left + width / 2;
    let cy = top + height / 2;

    const doc = getOwnerDoc(el);
    let curDoc = doc;
    let ownWin = (curDoc && domGet(curDoc, 'defaultView')) || global;

    // Micro-frontend compatibility: nodes mounted into a host ShadowRoot but created inside a 0x0 sandbox iframe
    const shadowHostDoc = getShadowHostDocument(el);
    if (shadowHostDoc && shadowHostDoc !== doc) {
      let ownFe = null;
      try { ownFe = (ownWin && ownWin.frameElement) || (curDoc ? docToFrameEl.get(curDoc) : null) || null; } catch (_) { ownFe = (curDoc ? docToFrameEl.get(curDoc) : null) || null; }
      if (ownFe) {
        const fr = getElementRectLocal(ownFe, styleCache);
        if (fr.width === 0 && fr.height === 0) {
          curDoc = shadowHostDoc;
          ownWin = (curDoc && domGet(curDoc, 'defaultView')) || global;
        }
      }
    }

    let inView = cx >= 0 && cy >= 0 && cx < (ownWin.innerWidth || 1280) && cy < (ownWin.innerHeight || 800);
    const frames = [];
    let win = ownWin;

    for (let guard = 0; (win || curDoc) && guard < 16; guard++) {
      let fe = null;
      try { fe = (win && win.frameElement) || (curDoc ? docToFrameEl.get(curDoc) : null) || null; } catch (_) { fe = (curDoc ? docToFrameEl.get(curDoc) : null) || null; }
      if (!fe) break;
      const fr = getElementRectLocal(fe, styleCache);
      const ownerWin = getOwnerWin(fe) || win.parent || global;
      const fs = getStyle(fe, styleCache);
      const offW = domGet(fe, 'offsetWidth') || 0;
      const offH = domGet(fe, 'offsetHeight') || 0;
      const sx = offW > 0 ? fr.width / offW : 1;
      const sy = offH > 0 ? fr.height / offH : 1;
      const bL = parseFloat(fs.borderLeftWidth) || 0;
      const bT = parseFloat(fs.borderTopWidth) || 0;
      const bR = parseFloat(fs.borderRightWidth) || 0;
      const bB = parseFloat(fs.borderBottomWidth) || 0;
      const pL = parseFloat(fs.paddingLeft) || 0;
      const pT = parseFloat(fs.paddingTop) || 0;
      const pR = parseFloat(fs.paddingRight) || 0;
      const pB = parseFloat(fs.paddingBottom) || 0;
      const cLeft = fr.left + (bL + pL) * sx;
      const cTop = fr.top + (bT + pT) * sy;
      const clW = domGet(fe, 'clientWidth') || 0;
      const clH = domGet(fe, 'clientHeight') || 0;
      const cW = clW > 0 ? Math.max(0, clW - pL - pR) : Math.max(0, (sx ? fr.width / sx : fr.width) - bL - bR - pL - pR);
      const cH = clH > 0 ? Math.max(0, clH - pT - pB) : Math.max(0, (sy ? fr.height / sy : fr.height) - bT - bB - pT - pB);
      const renW = cW * sx;
      const renH = cH * sy;
      const vw = win.innerWidth || cW || 1;
      const vh = win.innerHeight || cH || 1;
      const rx = renW > 0 && vw > 0 ? renW / vw : sx;
      const ry = renH > 0 && vh > 0 ? renH / vh : sy;

      left = cLeft + left * rx;
      top = cTop + top * ry;
      width *= rx;
      height *= ry;
      cx = cLeft + cx * rx;
      cy = cTop + cy * ry;

      const parentWin = win.parent || ownerWin;
      inView = inView && renW > 0 && renH > 0 && cx >= cLeft && cx < cLeft + renW && cy >= cTop && cy < cTop + renH &&
        cx >= 0 && cy >= 0 && cx < (parentWin.innerWidth || 1280) && cy < (parentWin.innerHeight || 800);
      frames.push(fe);
      const nextDoc = getOwnerDoc(fe);
      if (parentWin === win && nextDoc === curDoc) break;
      win = parentWin;
      curDoc = nextDoc;
    }

    return { left, top, right: left + width, bottom: top + height, width, height, x: cx, y: cy, inView, frames, hasBox: local.width > 0 || local.height > 0 };
  }

  function isElementInert(cur) {
    return Boolean(domGet(cur, 'inert') || getAttr(cur, 'inert') !== null);
  }

  function isVisibleAriaHiddenOverlayAncestor(cur, styleCache) {
    if (!ariaHiddenWrapperSet.size || !cur || !isElementNode(cur) || isElementInert(cur)) return false;
    const cls = typeof domGet(cur, 'className') === 'string' ? domGet(cur, 'className') : getAttr(cur, 'class') || '';
    if (!cls.trim() || !cls.trim().split(/\s+/).some((t) => ariaHiddenWrapperSet.has(t))) return false;
    const cs = getStyle(cur, styleCache);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || cs.opacity === '0' || parseFloat(cs.opacity) === 0) {
      return false;
    }
    const rect = getElementRectLocal(cur, styleCache);
    if (rect.width > 0 && rect.height > 0) return true;
    const body = getOwnerDoc(cur) ? domGet(getOwnerDoc(cur), 'body') || domGet(getOwnerDoc(cur), 'documentElement') : null;
    if (body) {
      const br = domCall(body, 'getBoundingClientRect');
      if (br && br.width === 0 && br.height === 0) return cs.width !== '0px' && cs.height !== '0px';
    }
    return false;
  }

  function hasHiddenAncestor(el, styleCache) {
    let cur = el;
    for (let guard = 0; cur && guard < MAX_DEPTH; guard++) {
      if (isElementNode(cur)) {
        if (domGet(cur, 'hidden') || isElementInert(cur)) return true;
        if (getAttr(cur, 'aria-hidden') === 'true' && (cur === el || !isVisibleAriaHiddenOverlayAncestor(cur, styleCache))) return true;
        if (getStyle(cur, styleCache).display === 'none') return true;
      }
      cur = getComposedParent(cur);
    }
    return false;
  }

  function isElementVisible(el, styleCache, opts) {
    if (!isElementNode(el) || domGet(el, 'isConnected') === false || hasHiddenAncestor(el, styleCache)) return false;
    const cs = getStyle(el, styleCache);
    if (cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    if (opts && opts.ignoreZeroRect) return true;
    const rect = getElementRectLocal(el, styleCache);
    if (rect.width > 0 && rect.height > 0) return true;
    const doc = getOwnerDoc(el);
    const body = doc ? (domGet(doc, 'body') || domGet(doc, 'documentElement')) : null;
    if (body) {
      const br = domCall(body, 'getBoundingClientRect');
      if (br && br.width === 0 && br.height === 0) return cs.width !== '0px' && cs.height !== '0px';
    }
    return false;
  }

  function collectComposedElements(startRoot, opts) {
    const out = [];
    const seen = new Set();
    const includeFrames = !opts || opts.includeFrames !== false;
    const start = startRoot || (global.document ? domGet(global.document, 'body') || domGet(global.document, 'documentElement') : null);
    if (!start) return out;

    function visit(node, depth, inShadow, frameDepth) {
      if (!node || depth > MAX_DEPTH || out.length >= MAX_NODES) return;
      const nt = domGet(node, 'nodeType');
      if (nt === 1) {
        if (seen.has(node) || getAttr(node, 'data-gps-overlay') === '1') return;
        const tag = getTag(node);
        if (SKIP_TAGS.has(tag)) return;
        seen.add(node);
        out.push({ el: node, inShadow, frameDepth });
        if (tag === 'select' || ((tag === 'iframe' || tag === 'frame') && !includeFrames)) return;
        const children = getComposedChildren(node);
        const nextShadow = inShadow || Boolean(domGet(node, 'shadowRoot'));
        const nextFrame = tag === 'iframe' || tag === 'frame' ? frameDepth + 1 : frameDepth;
        for (let i = 0; i < children.length; i++) visit(children[i], depth + 1, nextShadow, nextFrame);
      } else if (nt === 9 || nt === 11) {
        const nextShadow = inShadow || isShadowRootNode(node);
        const rootTarget = nt === 9 ? domGet(node, 'body') || domGet(node, 'documentElement') : node;
        if (!rootTarget) return;
        if (nt === 9 && isElementNode(rootTarget)) visit(rootTarget, depth + 1, nextShadow, frameDepth);
        else {
          const kids = Array.from(domGet(rootTarget, 'childNodes') || []);
          for (let i = 0; i < kids.length; i++) visit(kids[i], depth + 1, nextShadow, frameDepth);
        }
      }
    }
    visit(start, 0, isShadowRootNode(start), 0);
    return out;
  }

  function queryAllInRoot(root, selector) {
    const found = [];
    const seen = new Set();
    const rootsToSearch = [];
    const visitedRoots = new Set();

    function collectSubRoots(r, depth) {
      if (!r || depth > 32 || visitedRoots.has(r)) return;
      visitedRoots.add(r);
      rootsToSearch.push(r);
      const els = collectComposedElements(r, { includeFrames: true });
      for (let i = 0; i < els.length; i++) {
        const el = els[i].el;
        const sr = domGet(el, 'shadowRoot');
        if (sr && !visitedRoots.has(sr)) { visitedRoots.add(sr); rootsToSearch.push(sr); }
        const tag = getTag(el);
        if (tag === 'iframe' || tag === 'frame') {
          try {
            const cdoc = domGet(el, 'contentDocument');
            if (cdoc && !visitedRoots.has(cdoc)) { visitedRoots.add(cdoc); rootsToSearch.push(cdoc); }
          } catch (_) {}
        }
      }
    }
    collectSubRoots(root, 0);
    for (let i = 0; i < rootsToSearch.length; i++) {
      try {
        const matches = domCall(rootsToSearch[i], 'querySelectorAll', selector);
        if (matches) {
          for (let j = 0; j < matches.length; j++) {
            if (!seen.has(matches[j])) { seen.add(matches[j]); found.push(matches[j]); }
          }
        }
      } catch (_) {}
    }
    return found;
  }

  function resolveRoots(rootHint) {
    const doc = global.document;
    if (!doc) return [];
    if (!rootHint || typeof rootHint !== 'string' || !rootHint.trim()) return [doc];
    const steps = rootHint.split('>>').map((s) => s.trim()).filter(Boolean);
    let currentRoots = [doc];
    for (let s = 0; s < steps.length; s++) {
      const step = steps[s];
      const nextRoots = [];
      const seen = new Set();
      let kind = 'css';
      let selector = step;
      if (step.startsWith('shadow:')) { kind = 'shadow'; selector = step.slice(7).trim(); }
      else if (step.startsWith('iframe:')) { kind = 'iframe'; selector = step.slice(7).trim(); }
      for (let r = 0; r < currentRoots.length; r++) {
        const hosts = queryAllInRoot(currentRoots[r], selector);
        for (let h = 0; h < hosts.length; h++) {
          let target = hosts[h];
          if (kind === 'shadow') target = domGet(target, 'shadowRoot');
          else if (kind === 'iframe') {
            try { target = domGet(target, 'contentDocument'); if (target) docToFrameEl.set(target, hosts[h]); } catch (_) { target = null; }
          }
          if (target && !seen.has(target)) { seen.add(target); nextRoots.push(target); }
        }
      }
      currentRoots = nextRoots;
      if (!currentRoots.length) break;
    }
    return currentRoots;
  }

  // ── 4. Role, Accessible Name, Hidden Radio Promotion & Compound Info ──────
  function getHiddenRadioCheckbox(el, styleCache) {
    const tag = getTag(el);
    if (tag === 'input' || LAYOUT_CONTAINER_TAGS.has(tag)) return null;
    let inp = null;
    try { inp = domCall(el, 'querySelector', 'input[type="radio"], input[type="checkbox"]'); } catch (_) { return null; }
    if (!inp) return null;
    const cs = getStyle(inp, styleCache);
    if (!(cs.display === 'none' || cs.visibility === 'hidden' || Boolean(domGet(inp, 'hidden')))) return null;
    if (tag !== 'label') {
      try {
        const desc = domCall(el, 'querySelectorAll', INTERACTIVE_DESCENDANT_SELECTOR);
        if (desc && desc.length > 1) return null;
      } catch (_) {}
    }
    const type = (getAttr(inp, 'type') || '').toLowerCase();
    return { input: inp, role: type === 'radio' ? 'radio' : 'checkbox', checked: domGet(inp, 'indeterminate') ? 'mixed' : Boolean(domGet(inp, 'checked')) };
  }

  const TAB_LIKE_CLASS_TOKEN_RE = /(?:^|[-_])(?:tab|tab-item|tab__nav|tabs-tab|tabs__item)(?:$|[-_])/i;
  const TAB_CONTAINER_SUFFIX_RE = /(?:list|bar|content|panel|pane|wrap|wrapper|container|group|box|header|body|footer)$/i;

  function hasInteractiveEventHint(el) {
    if (
      hasAttr(el, 'onclick') || hasAttr(el, 'onmousedown') || hasAttr(el, 'onpointerdown') ||
      hasAttr(el, 'aria-selected') || hasAttr(el, 'aria-controls') || hasAttr(el, 'aria-expanded') ||
      hasAttr(el, 'aria-haspopup') || hasAttr(el, 'data-action') ||
      domGet(el, 'onclick') != null || domGet(el, 'onmousedown') != null || domGet(el, 'onpointerdown') != null
    ) return true;
    try {
      const vei = el._vei;
      if (vei && typeof vei === 'object' && (vei.onClick || vei.onMousedown || vei.onPointerdown)) return true;
      for (const k of Object.keys(el)) {
        if (k.startsWith('__reactProps$')) {
          const p = el[k];
          if (p && (typeof p.onClick === 'function' || typeof p.onMouseDown === 'function' || typeof p.onPointerDown === 'function')) return true;
        }
      }
    } catch (_) {}
    return false;
  }

  function isTabLikeElement(el) {
    if (hasAttr(el, 'aria-selected')) return true;
    const cls = (typeof domGet(el, 'className') === 'string' ? domGet(el, 'className') : getAttr(el, 'class') || '').trim();
    if (!cls) return false;
    return cls.split(/\s+/).some((tok) => tok && !TAB_CONTAINER_SUFFIX_RE.test(tok) && TAB_LIKE_CLASS_TOKEN_RE.test(tok));
  }

  function isCustomClickable(el, styleCache, baseRole) {
    const tag = getTag(el);
    if (NATIVE_INTERACTIVE_TAGS.has(tag) && baseRole && baseRole !== 'generic') return null;
    const explicitRole = (getAttr(el, 'role') || '').trim().toLowerCase().split(/\s+/)[0] || '';
    if (INTERACTIVE_ROLES.has(explicitRole)) return null;

    const cs = getStyle(el, styleCache);
    const hasCursorPointer = cs.cursor === 'pointer';
    const hasOnClick = hasAttr(el, 'onclick') || domGet(el, 'onclick') != null;
    const hasEventHint = hasInteractiveEventHint(el);
    const tabIndex = getAttr(el, 'tabindex');
    const hasTabIndex = tabIndex !== null && tabIndex !== '-1';
    const ce = getAttr(el, 'contenteditable');
    const isEditable = ce === '' || (ce && ce.toLowerCase() === 'true');
    const tabLikeRaw = isTabLikeElement(el);
    if (LAYOUT_CONTAINER_TAGS.has(tag) && !isEditable) return null;

    const hiddenInput = tag === 'label' || hasCursorPointer || hasOnClick ? getHiddenRadioCheckbox(el, styleCache) : null;
    if (!hasCursorPointer && !hasOnClick && !hasEventHint && !hasTabIndex && !isEditable && !hiddenInput && !tabLikeRaw) return null;

    let descCount = 0;
    if (!isEditable && tag !== 'label') {
      try { const desc = domCall(el, 'querySelectorAll', INTERACTIVE_DESCENDANT_SELECTOR); descCount = desc ? desc.length : 0; } catch (_) {}
      if (descCount >= 2) return null;
      const textLen = safeTextContent(el, 300).length;
      if (descCount === 1 && textLen > 160) return null;
      if (descCount === 0 && !hasOnClick && !hasTabIndex && !hiddenInput && textLen > 260) return null;
      if (tabLikeRaw && !hasCursorPointer && !hasOnClick && !hasEventHint && !hasTabIndex && (textLen === 0 || textLen > 60)) return null;
    }
    if (hasCursorPointer && !hasOnClick && !hasEventHint && !hasTabIndex && !isEditable && !hiddenInput && !tabLikeRaw) {
      const parent = getComposedParent(el);
      if (parent && isElementNode(parent) && getStyle(parent, styleCache).cursor === 'pointer') return null;
    }
    return { isTabLike: Boolean(tabLikeRaw && !isEditable && !hiddenInput && descCount <= 1), isEditable, hiddenInput };
  }

  const TAG_ROLE_MAP = {
    button: 'button', summary: 'button', textarea: 'textbox', option: 'option', img: 'img',
    table: 'table', tr: 'row', td: 'cell', caption: 'caption', figure: 'figure', dialog: 'dialog',
    nav: 'navigation', main: 'main', form: 'form', ul: 'list', ol: 'list',
  };

  function computeRole(el, styleCache) {
    const explicit = (getAttr(el, 'role') || '').trim().toLowerCase().split(/\s+/)[0];
    if (explicit) return explicit === 'none' || explicit === 'presentation' ? 'generic' : explicit;
    const tag = getTag(el);
    if (TAG_ROLE_MAP[tag]) return TAG_ROLE_MAP[tag];
    if (tag === 'a') {
      if (hasAttr(el, 'href')) return 'link';
      const ca = isCustomClickable(el, styleCache, 'generic');
      return ca ? (ca.isTabLike ? 'tab' : 'button') : 'generic';
    }
    if (tag === 'select') return hasAttr(el, 'multiple') || parseInt(getAttr(el, 'size') || '1', 10) > 1 ? 'listbox' : 'combobox';
    if (tag === 'input') {
      const t = (getAttr(el, 'type') || 'text').toLowerCase();
      if (t === 'hidden' || t === 'checkbox' || t === 'radio') return t;
      if (t === 'button' || t === 'submit' || t === 'reset' || t === 'image') return 'button';
      if (t === 'range') return 'slider';
      if (t === 'number') return 'spinbutton';
      if (t === 'search') return 'searchbox';
      return 'textbox';
    }
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'th') return getAttr(el, 'scope') === 'row' ? 'rowheader' : 'columnheader';
    if (tag === 'li') {
      const cl = isCustomClickable(el, styleCache, 'listitem');
      return cl ? (cl.hiddenInput ? cl.hiddenInput.role : cl.isTabLike ? 'tab' : 'button') : 'listitem';
    }
    const ce = getAttr(el, 'contenteditable');
    if (ce === '' || (ce && ce.toLowerCase() === 'true')) return 'textbox';
    const hidden = getHiddenRadioCheckbox(el, styleCache);
    if (hidden) return hidden.role;
    const custom = isCustomClickable(el, styleCache, 'generic');
    if (custom) return custom.isEditable ? 'textbox' : custom.hiddenInput ? custom.hiddenInput.role : custom.isTabLike ? 'tab' : 'button';
    return 'generic';
  }

  function lookupByIdInRoot(el, id) {
    if (!id) return null;
    const root = domCall(el, 'getRootNode');
    if (root && typeof root.getElementById === 'function') {
      const hit = domCall(root, 'getElementById', id);
      if (hit) return hit;
    }
    const doc = getOwnerDoc(el);
    return doc && typeof doc.getElementById === 'function' ? domCall(doc, 'getElementById', id) : null;
  }

  function computeAccessibleName(el, role, styleCache, visitedIds) {
    if (!el) return '';
    const seen = visitedIds || new Set();
    if (seen.has(el)) return '';
    seen.add(el);

    const labelledBy = getAttr(el, 'aria-labelledby');
    if (labelledBy) {
      const texts = labelledBy.trim().split(/\s+/).map((id) => {
        const refEl = lookupByIdInRoot(el, id);
        return refEl ? cleanText(domGet(refEl, 'textContent') || '') : '';
      }).filter(Boolean);
      if (texts.length) return texts.join(' ');
    }
    const ariaLabel = cleanText(getAttr(el, 'aria-label') || '');
    if (ariaLabel) return ariaLabel;

    const tag = getTag(el);
    if (tag === 'input') {
      const t = (getAttr(el, 'type') || 'text').toLowerCase();
      if (t === 'button' || t === 'submit' || t === 'reset') {
        const v = cleanText(domGet(el, 'value') || getAttr(el, 'value') || '');
        if (v) return v;
      }
    }
    if (tag === 'img' || tag === 'area' || (tag === 'input' && (getAttr(el, 'type') || '').toLowerCase() === 'image')) {
      const alt = cleanText(getAttr(el, 'alt') || '');
      if (alt) return alt;
    }
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const labels = domGet(el, 'labels');
      if (labels && labels.length) {
        const lt = Array.from(labels).map((l) => cleanText(domGet(l, 'textContent') || '')).filter(Boolean).join(' ');
        if (lt) return lt;
      }
      const id = getAttr(el, 'id');
      if (id) {
        try {
          const lbl = domCall(domCall(el, 'getRootNode') || getOwnerDoc(el), 'querySelector', 'label[for="' + id.replace(/"/g, '\\"') + '"]');
          const lt = lbl ? cleanText(domGet(lbl, 'textContent') || '') : '';
          if (lt) return lt;
        } catch (_) {}
      }
      const enc = domCall(el, 'closest', 'label');
      const lt = enc ? cleanText(domGet(enc, 'textContent') || '') : '';
      if (lt) return lt;
    }
    if (tag === 'fieldset' || tag === 'table' || tag === 'figure') {
      try {
        const c = domCall(el, 'querySelector', tag === 'fieldset' ? 'legend' : tag === 'table' ? 'caption' : 'figcaption');
        const ct = c ? cleanText(domGet(c, 'textContent') || '') : '';
        if (ct) return ct;
      } catch (_) {}
    }
    try {
      const st = domCall(el, 'querySelector', 'svg title');
      if (st) { const t = cleanText(domGet(st, 'textContent') || ''); if (t) return t; }
    } catch (_) {}
    if (NAME_FROM_CONTENT_ROLES.has(role) || tag === 'label') {
      const tc = safeTextContent(el, 256);
      if (tc) return tc;
    }
    return cleanText(getAttr(el, 'placeholder') || '') || cleanText(getAttr(el, 'title') || '');
  }

  function isPasswordInput(el) {
    if (getTag(el) !== 'input') return false;
    const type = (getAttr(el, 'type') || 'text').toLowerCase();
    return type === 'password' || /\b(current-password|new-password)\b/.test((getAttr(el, 'autocomplete') || '').toLowerCase());
  }

  function computeValue(el, role) {
    const tag = getTag(el);
    if (isPasswordInput(el)) return '••••••••';
    if (tag === 'select') {
      const opts = domGet(el, 'selectedOptions');
      if (opts && opts.length) return cleanText(domGet(opts[0], 'text') || domGet(opts[0], 'label') || '');
      const v = domGet(el, 'value');
      return v != null ? String(v) : null;
    }
    if (tag === 'input' || tag === 'textarea') {
      const t = (getAttr(el, 'type') || 'text').toLowerCase();
      if (t === 'checkbox' || t === 'radio' || t === 'button' || t === 'submit' || t === 'reset') return null;
      const v = domGet(el, 'value');
      return v != null && String(v) !== '' ? String(v) : null;
    }
    const ce = getAttr(el, 'contenteditable');
    if (ce === '' || (ce && ce.toLowerCase() === 'true')) return cleanText(domGet(el, 'textContent') || '') || null;
    return role === 'slider' || role === 'spinbutton' ? getAttr(el, 'aria-valuenow') || null : null;
  }

  function compoundInfoOf(el) {
    if (!el || !isElementNode(el)) return null;
    const tag = getTag(el);
    if (tag === 'input') {
      const type = (getAttr(el, 'type') || 'text').toLowerCase();
      const fmts = { date: 'YYYY-MM-DD', time: 'HH:MM', 'datetime-local': 'YYYY-MM-DDTHH:MM', month: 'YYYY-MM', week: 'YYYY-W##' };
      if (fmts[type]) {
        const info = { control: type, format: fmts[type], current: domGet(el, 'value') == null ? '' : String(domGet(el, 'value')) };
        const min = getAttr(el, 'min'); if (min) info.min = min;
        const max = getAttr(el, 'max'); if (max) info.max = max;
        return info;
      }
      if (type === 'file') {
        const info = { control: 'file', multiple: Boolean(domGet(el, 'multiple') || hasAttr(el, 'multiple')), current: [] };
        const accept = getAttr(el, 'accept'); if (accept) info.accept = accept;
        try {
          const files = domGet(el, 'files');
          if (files && files.length) {
            for (let i = 0; i < files.length; i++) info.current.push(String(files[i].name || '').slice(0, COMPOUND_LABEL_CAP));
          }
        } catch (_) {}
        return info;
      }
      return null;
    }
    if (tag === 'select') {
      const multiple = Boolean(domGet(el, 'multiple') || hasAttr(el, 'multiple'));
      const options = [];
      const selectedLabels = [];
      let total = 0;
      try {
        const rawOpts = domGet(el, 'options') || domCall(el, 'querySelectorAll', 'option') || [];
        total = rawOpts.length;
        for (let i = 0; i < rawOpts.length; i++) {
          const o = rawOpts[i];
          const label = cleanText(domGet(o, 'label') || domGet(o, 'text') || domGet(o, 'textContent') || '').slice(0, COMPOUND_LABEL_CAP);
          const value = String(domGet(o, 'value') != null ? domGet(o, 'value') : label);
          const selected = Boolean(domGet(o, 'selected'));
          if (selected) selectedLabels.push(label || value);
          if (options.length < COMPOUND_SELECT_OPTIONS_CAP) {
            const item = { label, value, selected };
            if (domGet(o, 'disabled')) item.disabled = true;
            options.push(item);
          }
        }
      } catch (_) {}
      return { control: 'select', multiple, current: multiple ? selectedLabels : selectedLabels[0] || '', options, options_total: total };
    }
    return null;
  }

  // ── 5. RefBook, DomEpoch & Modal Auto-Scoping ─────────────────────────────
  let epochCounter = 1;
  let epochId = 'ep_1_' + Date.now();
  let refCounter = 0;
  let elToRef = new WeakMap();
  let refToEl = new Map();

  function resetEpoch() {
    epochCounter += 1;
    epochId = 'ep_' + epochCounter + '_' + Date.now();
    refCounter = 0;
    elToRef = new WeakMap();
    refToEl = new Map();
    return epochId;
  }

  function assignRef(el) {
    if (!el || !isElementNode(el)) return null;
    const existing = elToRef.get(el);
    if (existing) return existing;
    const ref = 'e' + refCounter++;
    elToRef.set(el, ref);
    refToEl.set(ref, typeof WeakRef === 'function' ? new WeakRef(el) : { deref: () => el });
    return ref;
  }

  function resolveRef(ref, expectedEpoch) {
    if (expectedEpoch && expectedEpoch !== epochId) return { el: null, stale: true, reason: 'epoch_mismatch', epochId };
    const key = typeof ref === 'string' && /^@e\d+$/.test(ref) ? ref.slice(1) : ref;
    const wr = refToEl.get(key);
    if (!wr) return { el: null, stale: true, reason: 'unknown_ref', epochId };
    const el = wr.deref();
    if (!el || !domGet(el, 'isConnected')) return { el: null, stale: true, reason: 'detached', epochId };
    return { el, stale: false, epochId };
  }

  function findTopmostModal(root, styleCache) {
    const els = collectComposedElements(root, { includeFrames: false });
    const modals = [];
    for (let i = 0; i < els.length; i++) {
      const el = els[i].el;
      if (!isElementVisible(el, styleCache)) continue;
      const isNative = getTag(el) === 'dialog' && (domGet(el, 'open') || hasAttr(el, 'open'));
      const isAria = getAttr(el, 'aria-modal') === 'true';
      if (isNative || isAria) {
        const z = parseInt(getStyle(el, styleCache).zIndex, 10);
        modals.push({ el, native: isNative, zIndex: Number.isNaN(z) ? 0 : z, order: i });
      }
    }
    if (!modals.length) return null;
    modals.sort((a, b) => (a.native !== b.native ? (a.native ? -1 : 1) : b.zIndex !== a.zIndex ? b.zIndex - a.zIndex : b.order - a.order));
    return modals[0].el;
  }

  // ── 6. Compact Snapshot (JSON + indexed_text) & Find ──────────────────────
  function renderIndexedTextLine(n) {
    const refPart = n.ref ? '@' + n.ref + ' ' : '';
    const roleOrTag = n.role && n.role !== 'generic' && n.role !== 'text' ? n.role : (n.tag || 'node');
    const label = (n.name || '').replace(/\s+/g, ' ').trim().slice(0, 48).replace(/"/g, '\\"');
    const states = [];
    if (n.checked !== undefined) states.push('checked=' + String(n.checked));
    if (n.selected) states.push('selected');
    if (n.expanded) states.push('expanded');
    if (n.disabled) states.push('disabled');
    if (n.required) states.push('required');
    if (n.value !== null && n.value !== undefined && String(n.value) !== '') {
      states.push('val="' + String(n.value).slice(0, 24).replace(/"/g, '\\"') + '"');
    }
    if (n.inShadow) states.push('shadow');
    if (n.frameDepth > 0) states.push('iframe:' + n.frameDepth);
    return refPart + roleOrTag + ' "' + label + '"' + (states.length ? ' [' + states.join(' ') + ']' : '');
  }

  function snapshot(opts) {
    const options = opts || {};
    const isIndexed = options.format === 'indexed_text' || options.compactTable === true;
    const interactiveOnly = options.interactiveOnly !== undefined ? Boolean(options.interactiveOnly) : isIndexed;
    const maxNodes = typeof options.maxNodes === 'number' && options.maxNodes > 0 ? Math.floor(options.maxNodes) : 0;
    const maxBytes = typeof options.maxBytes === 'number' && options.maxBytes > 0
      ? Math.floor(options.maxBytes)
      : options.maxTokens > 0
        ? Math.floor(options.maxTokens * 4)
        : isIndexed ? 2048 : 0;

    const styleCache = new Map();
    const roots = resolveRoots(options.root_hint);
    let modalScoped = false;
    let effectiveRoots = roots;
    if (!options.ignoreModal && roots.length === 1 && roots[0] === global.document) {
      const topModal = findTopmostModal(global.document, styleCache);
      if (topModal) { effectiveRoots = [topModal]; modalScoped = true; }
    }

    const collected = [];
    for (let r = 0; r < effectiveRoots.length; r++) {
      const entries = collectComposedElements(effectiveRoots[r], { includeFrames: true });
      for (let i = 0; i < entries.length; i++) {
        const { el, inShadow, frameDepth } = entries[i];
        if (!isElementVisible(el, styleCache)) continue;
        const tag = getTag(el);
        const role = computeRole(el, styleCache);
        if (role === 'hidden') continue;
        const isInteractive = INTERACTIVE_ROLES.has(role);
        const isContext = CONTEXT_ROLES.has(role);
        if (interactiveOnly && !isInteractive) continue;

        let name = computeAccessibleName(el, role, styleCache);
        if (role === 'generic' && !isInteractive && !isContext) {
          let insideNamed = false;
          let anc = getComposedParent(el);
          for (let dg = 0; anc && dg < 8; dg++, anc = getComposedParent(anc)) {
            if (isElementNode(anc)) {
              const ar = computeRole(anc, styleCache);
              if (NAME_FROM_CONTENT_ROLES.has(ar) && (INTERACTIVE_ROLES.has(ar) || ar === 'heading')) { insideNamed = true; break; }
            }
          }
          if (insideNamed) continue;
          const parts = [];
          const cnodes = domGet(el, 'childNodes') || [];
          for (let c = 0; c < cnodes.length; c++) {
            if (domGet(cnodes[c], 'nodeType') === 3) {
              const t = cleanText(domGet(cnodes[c], 'data') || '');
              if (t) parts.push(t);
            }
          }
          if (!parts.length) continue;
          name = parts.join(' ').slice(0, 160);
        }

        const node = {
          ref: isInteractive || isContext ? assignRef(el) : null,
          role: role === 'generic' ? 'text' : role,
          tag,
          name: name.slice(0, 120),
        };
        const val = computeValue(el, role);
        if (val !== null && val !== undefined) node.value = val;
        const hiddenPromoted = getHiddenRadioCheckbox(el, styleCache);
        if (tag === 'input' && ((getAttr(el, 'type') || '').toLowerCase() === 'checkbox' || (getAttr(el, 'type') || '').toLowerCase() === 'radio')) {
          node.checked = domGet(el, 'indeterminate') ? 'mixed' : Boolean(domGet(el, 'checked'));
        } else if (hiddenPromoted) {
          node.checked = hiddenPromoted.checked;
          node.promotedHiddenInput = true;
        } else if (hasAttr(el, 'aria-checked')) {
          const ac = getAttr(el, 'aria-checked');
          node.checked = ac === 'mixed' ? 'mixed' : ac === 'true';
        }
        if (domGet(el, 'disabled') || getAttr(el, 'aria-disabled') === 'true') node.disabled = true;
        if (domGet(el, 'required') || getAttr(el, 'aria-required') === 'true') node.required = true;
        if (getAttr(el, 'aria-selected') === 'true' || (role === 'tab' && /(?:^|\s)[^\s]*(?:active|current|selected)(?:\s|$)/i.test(getAttr(el, 'class') || ''))) {
          node.selected = true;
        }
        if (getAttr(el, 'aria-expanded') === 'true') node.expanded = true;
        if (role === 'link' && options.withUrls !== false) {
          const href = getAttr(el, 'href'); if (href) node.href = href;
        }
        const compound = compoundInfoOf(el);
        if (compound) node.compound = compound;
        if (inShadow) node.inShadow = true;
        if (frameDepth > 0) node.frameDepth = frameDepth;
        collected.push({ node, isInteractive });
      }
    }

    const totalNodes = collected.length;
    let kept = collected;
    let truncated = false;
    if (maxNodes > 0 && kept.length > maxNodes) {
      kept = kept.slice(0, maxNodes);
      truncated = true;
    }

    const lines = [];
    const nodes = [];
    let bytesUsed = 0;
    const renderedAll = kept.map((k) => renderIndexedTextLine(k.node));
    const totalRenderedBytes = renderedAll.reduce((acc, s, i) => acc + s.length + (i > 0 ? 1 : 0), 0);

    if (maxBytes > 0 && totalRenderedBytes > maxBytes) {
      truncated = true;
      const keepFlags = new Array(kept.length).fill(false);
      // Keep interactive controls before passive text when tight on budget, then preserve document order
      for (const passInteractive of [true, false]) {
        for (let i = 0; i < kept.length; i++) {
          if (keepFlags[i] || kept[i].isInteractive !== passInteractive) continue;
          const cost = renderedAll[i].length + (bytesUsed > 0 ? 1 : 0);
          if (bytesUsed + cost <= maxBytes) { keepFlags[i] = true; bytesUsed += cost; }
        }
      }
      for (let i = 0; i < kept.length; i++) {
        if (keepFlags[i]) { nodes.push(kept[i].node); lines.push(renderedAll[i]); }
      }
    } else {
      for (let i = 0; i < kept.length; i++) { nodes.push(kept[i].node); lines.push(renderedAll[i]); }
    }

    const text = lines.join('\n');
    return {
      version: VERSION,
      epochId,
      format: isIndexed ? 'indexed_text' : 'json',
      url: global.location ? global.location.href : '',
      lang: getDocLang(global.document),
      modalScoped,
      truncated,
      totalNodes,
      keptNodes: nodes.length,
      bytes: text.length,
      nodes,
      text,
    };
  }

  function find(query, opts) {
    const options = opts || {};
    const styleCache = new Map();
    if (query && typeof query === 'object' && !(query instanceof RegExp) && query.type) {
      const els = resolvePrimitive(query, options);
      const matches = els.map((el) => {
        const role = computeRole(el, styleCache);
        return { ref: assignRef(el), role, tag: getTag(el), name: computeAccessibleName(el, role, styleCache), value: computeValue(el, role), rect: getViewportRect(el, styleCache) };
      });
      return { epochId, count: matches.length, matches };
    }
    const snap = snapshot(Object.assign({}, options, { format: 'json', maxBytes: 0, maxTokens: 0 }));
    const isRe = query instanceof RegExp;
    const needle = typeof query === 'string' ? query.toLowerCase() : '';
    const matches = snap.nodes.filter((n) => {
      if (isRe) return query.test(n.name || '') || query.test(String(n.value || ''));
      if (typeof query === 'string') return (n.name || '').toLowerCase().includes(needle) || (n.role || '').toLowerCase() === needle;
      if (query && typeof query === 'object') {
        const rOk = !query.role || n.role === query.role;
        const nOk = !query.name || matchTextSpec(n.name || '', query.name, { exact: query.exact, lang: getDocLang() }).matched;
        const tOk = !query.text || matchTextSpec(n.name || '', query.text, { exact: false, lang: getDocLang() }).matched;
        return rOk && nOk && tOk;
      }
      return false;
    });
    return { epochId, count: matches.length, matches };
  }

  // ── 7. Four Deterministic Locator Primitives, Audit & Aim ─────────────────
  function matchSinglePattern(actual, pattern, exact) {
    const a = cleanText(actual);
    const p = cleanText(pattern);
    return Boolean(p) && (exact ? a === p : a.includes(p));
  }

  function matchTextSpec(actual, spec, opts) {
    const options = opts || {};
    const exact = options.exact !== undefined ? options.exact : true;
    const actualClean = cleanText(actual);
    if (typeof spec === 'string') return { matched: matchSinglePattern(actualClean, spec, exact), localeMatched: true, locale: null };
    if (spec && typeof spec === 'object' && typeof spec.pattern === 'string') {
      try { return { matched: new RegExp(spec.pattern, spec.flags || '').test(actualClean), localeMatched: true, locale: null }; }
      catch (_) { return { matched: false, localeMatched: false, locale: null }; }
    }
    if (spec && typeof spec === 'object') {
      const docLang = options.lang || getDocLang(global.document);
      const docLow = docLang.toLowerCase();
      const docBase = baseLang(docLang);
      const keys = Object.keys(spec);
      const ordered = [];
      let covered = false;
      for (const k of keys) if (k.toLowerCase() === docLow) { ordered.push(k); covered = true; }
      for (const k of keys) if (!ordered.includes(k) && docBase && baseLang(k) === docBase) { ordered.push(k); covered = true; }
      for (const k of keys) if (!ordered.includes(k)) ordered.push(k);
      for (const k of ordered) {
        const vals = Array.isArray(spec[k]) ? spec[k] : [spec[k]];
        for (let j = 0; j < vals.length; j++) {
          if (matchSinglePattern(actualClean, vals[j], exact)) return { matched: true, localeMatched: covered, locale: k };
        }
      }
      return { matched: false, localeMatched: covered, locale: null };
    }
    return { matched: false, localeMatched: false, locale: null };
  }

  function mergeI18nText(primaryText, extraI18n) {
    if (!extraI18n || typeof extraI18n !== 'object') return primaryText;
    if (typeof primaryText === 'string') {
      const merged = Object.assign({}, extraI18n);
      merged._default = (merged._default ? [].concat(merged._default) : []).concat(primaryText);
      return merged;
    }
    if (primaryText && typeof primaryText === 'object' && !primaryText.pattern) {
      const merged = Object.assign({}, extraI18n);
      for (const k of Object.keys(primaryText)) {
        const a = Array.isArray(merged[k]) ? merged[k] : merged[k] ? [merged[k]] : [];
        const b = Array.isArray(primaryText[k]) ? primaryText[k] : [primaryText[k]];
        merged[k] = Array.from(new Set(a.concat(b)));
      }
      return merged;
    }
    return primaryText;
  }

  function matchesBounds(el, bounds, styleCache) {
    if (!bounds) return true;
    const r = getViewportRect(el, styleCache);
    if (bounds.min_width !== undefined && r.width < bounds.min_width) return false;
    if (bounds.max_width !== undefined && r.width > bounds.max_width) return false;
    if (bounds.min_height !== undefined && r.height < bounds.min_height) return false;
    if (bounds.max_height !== undefined && r.height > bounds.max_height) return false;
    const vw = global.innerWidth || 1280;
    const vh = global.innerHeight || 800;
    if (Array.isArray(bounds.x_ratio) && (r.x / vw < bounds.x_ratio[0] || r.x / vw > bounds.x_ratio[1])) return false;
    if (Array.isArray(bounds.y_ratio) && (r.y / vh < bounds.y_ratio[0] || r.y / vh > bounds.y_ratio[1])) return false;
    return true;
  }

  function resolvePrimitiveInRoots(prim, roots, opts) {
    if (!prim || !prim.type) return [];
    const options = opts || {};
    const styleCache = options.styleCache || new Map();
    const docLang = getDocLang(global.document);
    const out = [];
    const seen = new Set();
    const pushUnique = (el) => { if (el && isElementNode(el) && !seen.has(el)) { seen.add(el); out.push(el); } };

    if (prim.type === 'css') {
      for (let r = 0; r < roots.length; r++) {
        const hits = queryAllInRoot(roots[r], prim.selector);
        for (let i = 0; i < hits.length; i++) pushUnique(hits[i]);
      }
    } else if (prim.type === 'role_name') {
      const wantRole = String(prim.role || '').toLowerCase();
      const exact = prim.exact !== undefined ? prim.exact : true;
      const nameSpec = options.extraI18n ? mergeI18nText(prim.name, options.extraI18n) : prim.name;
      for (let r = 0; r < roots.length; r++) {
        const entries = collectComposedElements(roots[r], { includeFrames: true });
        for (let i = 0; i < entries.length; i++) {
          const el = entries[i].el;
          if (!isElementVisible(el, styleCache)) continue;
          const role = computeRole(el, styleCache);
          if (role !== wantRole) continue;
          if (nameSpec !== undefined && !matchTextSpec(computeAccessibleName(el, role, styleCache), nameSpec, { exact, lang: docLang }).matched) continue;
          pushUnique(el);
        }
      }
    } else if (prim.type === 'text_bounds') {
      const mode = prim.match || 'exact';
      const leafOnly = prim.leaf_only !== false;
      const textSpec = options.extraI18n ? mergeI18nText(prim.text, options.extraI18n) : prim.text;
      const wantTag = prim.tag ? prim.tag.toLowerCase() : null;
      const textMatches = (str) => {
        if (mode === 'regex' && typeof textSpec === 'string') {
          try { return new RegExp(textSpec).test(cleanText(str)); } catch (_) { return false; }
        }
        return matchTextSpec(str, textSpec, { exact: mode === 'exact', lang: docLang }).matched;
      };
      for (let r = 0; r < roots.length; r++) {
        const entries = collectComposedElements(roots[r], { includeFrames: true });
        for (let i = 0; i < entries.length; i++) {
          const el = entries[i].el;
          if (!isElementVisible(el, styleCache)) continue;
          if (wantTag && getTag(el) !== wantTag) continue;
          const tc = cleanText(domGet(el, 'textContent') || '');
          if (!tc || !textMatches(tc)) continue;
          if (leafOnly) {
            const kids = getComposedChildren(el);
            if (kids.some((c) => isElementNode(c) && textMatches(domGet(c, 'textContent') || ''))) continue;
          }
          if (matchesBounds(el, prim.bounds, styleCache)) pushUnique(el);
        }
      }
    } else if (prim.type === 'anchored') {
      const anchor = prim.anchor || {};
      const targetHasText = Boolean(prim.target && (prim.target.name || prim.target.text));
      const anchorI18n = targetHasText ? anchor.i18n : (anchor.i18n || options.extraI18n);
      let anchorEls = [];
      if (anchor.css) anchorEls = resolvePrimitiveInRoots({ type: 'css', selector: anchor.css }, roots, { styleCache });
      else if (anchor.role) anchorEls = resolvePrimitiveInRoots({ type: 'role_name', role: anchor.role, name: anchor.text, exact: anchor.exact !== false }, roots, { styleCache, extraI18n: anchorI18n });
      else if (anchor.text) anchorEls = resolvePrimitiveInRoots({ type: 'text_bounds', text: anchor.text, match: anchor.exact === false ? 'contains' : 'exact', leaf_only: true }, roots, { styleCache, extraI18n: anchorI18n });

      const cSpec = prim.container || {};
      const maxDepth = cSpec.max_depth || 6;
      for (let a = 0; a < anchorEls.length; a++) {
        let cur = anchorEls[a];
        for (let d = 0; d <= maxDepth && cur; d++, cur = getComposedParent(cur)) {
          let ok = true;
          if (cSpec.selector) { try { ok = Boolean(domCall(cur, 'matches', cSpec.selector)); } catch (_) { ok = false; } }
          if (ok && cSpec.tag && getTag(cur) !== cSpec.tag.toLowerCase()) ok = false;
          if (ok && cSpec.role && computeRole(cur, styleCache) !== cSpec.role.toLowerCase()) ok = false;
          if (ok && (cSpec.min_width !== undefined || cSpec.max_height !== undefined)) {
            const cr = getViewportRect(cur, styleCache);
            if (cSpec.min_width !== undefined && cr.width > 0 && cr.width < cSpec.min_width) ok = false;
            if (cSpec.max_height !== undefined && cr.height > 0 && cr.height > cSpec.max_height) ok = false;
          }
          if (ok) {
            const hits = resolvePrimitiveInRoots(prim.target, [cur], { styleCache, extraI18n: options.extraI18n });
            if (hits.length > 0) { hits.forEach(pushUnique); break; }
          }
        }
      }
    }
    return typeof prim.nth === 'number' && prim.nth >= 0 ? (out[prim.nth] ? [out[prim.nth]] : []) : out;
  }

  function resolvePrimitive(prim, opts) {
    const options = opts || {};
    return resolvePrimitiveInRoots(prim, resolveRoots((prim && prim.root_hint) || options.root_hint), options);
  }

  function resolveLocator(locatorSpec, opts) {
    const options = opts || {};
    const styleCache = new Map();
    const spec = locatorSpec || {};
    const rootHint = spec.root_hint || options.root_hint;
    if (spec.primary) {
      const hits = resolvePrimitive(spec.primary, { root_hint: rootHint, styleCache, extraI18n: spec.i18n });
      if (hits.length > 0) return { found: true, match_level: 'exact', el: hits[0], matches: hits, ref: assignRef(hits[0]), source: 'primary' };
    }
    if (Array.isArray(spec.fallbacks)) {
      for (let i = 0; i < spec.fallbacks.length; i++) {
        const fb = spec.fallbacks[i];
        const fbPrim = fb && fb.locator ? fb.locator : fb;
        if (!fbPrim) continue;
        const hits = resolvePrimitive(fbPrim, { root_hint: rootHint, styleCache, extraI18n: spec.i18n });
        if (hits.length > 0) return { found: true, match_level: 'stable', el: hits[0], matches: hits, ref: assignRef(hits[0]), source: 'fallback_' + i };
      }
    }
    return { found: false, match_level: null, el: null, matches: [], ref: null, source: null };
  }

  function serializeViewportRect(rect) {
    if (!rect || typeof rect !== 'object') return rect;
    const safeFrames = (Array.isArray(rect.frames) ? rect.frames : []).map((fe) => {
      if (typeof fe === 'string') return fe;
      const tag = getTag(fe) || 'iframe';
      const id = getAttr(fe, 'id');
      const name = getAttr(fe, 'name');
      return id ? tag + '#' + id : name ? tag + '[name="' + name + '"]' : tag;
    });
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height, x: rect.x, y: rect.y, inView: rect.inView, frames: safeFrames, hasBox: rect.hasBox };
  }

  function audit(locators, opts) {
    const options = opts || {};
    const results = {};
    const summary = { total: 0, ok: 0, broken: 0 };
    const entries = Array.isArray(locators)
      ? locators.map((spec, i) => [spec.id || spec.name || 'loc_' + i, spec])
      : locators && typeof locators === 'object' ? Object.entries(locators) : [];
    for (let i = 0; i < entries.length; i++) {
      const [key, spec] = entries[i];
      const resolved = resolveLocator(spec, options);
      const res = resolved.found
        ? Object.assign(
            { name: key, status: 'ok', match_level: resolved.match_level, source: resolved.source, ref: resolved.ref, matches_count: resolved.matches.length },
            options.includeRect && resolved.el ? { rect: serializeViewportRect(getViewportRect(resolved.el)) } : {}
          )
        : { name: key, status: 'broken', match_level: null, reason: 'not_found' };
      results[key] = res;
      summary.total++;
      summary[res.status] = (summary[res.status] || 0) + 1;
    }
    return { epochId, summary, results };
  }

  function aim(locators, opts) {
    return audit(locators, Object.assign({}, opts, { includeRect: true }));
  }

  // ── 8. Orthogonal Page Interaction Atoms ──────────────────────────────────
  let readOnlyMode = false;
  function setReadOnly(flag) { readOnlyMode = Boolean(flag); return readOnlyMode; }
  function isReadOnly() { return readOnlyMode; }
  function isBlockedByReadOnly(opts) { return Boolean(readOnlyMode || (opts && opts.readOnly)); }

  function resolveTargetEl(target, opts) {
    if (!target) return null;
    if (isElementNode(target)) return target;
    if (typeof target === 'string') {
      const cleanRef = target.startsWith('@') ? target.slice(1) : target;
      if (/^e\d+$/.test(cleanRef)) {
        const r = resolveRef(cleanRef, opts && opts.epochId);
        if (r.el) return r.el;
      }
      return resolvePrimitive({ type: 'css', selector: target }, opts)[0] || null;
    }
    if (typeof target === 'object') {
      if (target.primary) return resolveLocator(target, opts).el;
      if (target.type) return resolvePrimitive(target, opts)[0] || null;
    }
    return null;
  }

  function setControlledValue(target, value, opts) {
    const el = resolveTargetEl(target, opts);
    if (!el) return { ok: false, error: 'TARGET_NOT_FOUND' };
    if (isBlockedByReadOnly(opts)) return { ok: false, error: 'READ_ONLY_MODE', ref: assignRef(el), rect: serializeViewportRect(getViewportRect(el)) };

    const win = getOwnerWin(el);
    const tag = getTag(el);
    const strVal = value == null ? '' : String(value);
    const prevVal = domGet(el, 'value');
    if (!opts || opts.focus !== false) { try { if (typeof el.focus === 'function') el.focus({ preventScroll: true }); } catch (_) {} }

    let setter = null;
    try {
      const proto = tag === 'textarea' ? win.HTMLTextAreaElement?.prototype : tag === 'select' ? win.HTMLSelectElement?.prototype : tag === 'input' ? win.HTMLInputElement?.prototype : null;
      const desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
      if (desc && typeof desc.set === 'function') setter = desc.set;
    } catch (_) {}
    if (setter) setter.call(el, strVal);
    else el.value = strVal;

    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
      try { el._valueTracker.setValue(prevVal == null ? '' : String(prevVal)); } catch (_) {}
    }
    try {
      const InputEv = win.InputEvent || win.Event;
      el.dispatchEvent(new InputEv('input', { bubbles: true, composed: true, data: strVal, inputType: strVal ? 'insertText' : 'deleteContentBackward' }));
    } catch (_) {
      el.dispatchEvent(new win.Event('input', { bubbles: true, composed: true }));
    }
    el.dispatchEvent(new win.Event('change', { bubbles: true, composed: true }));
    return { ok: true, ref: assignRef(el), value: isPasswordInput(el) ? '••••••••' : strVal };
  }

  const FILL_RICH_STRATEGIES = new Set(['auto', 'dom', 'execCommand']);

  function resolveFillStrategy(target, opts) {
    if (opts && typeof opts.strategy === 'string' && opts.strategy.trim()) return opts.strategy.trim();
    if (target && typeof target === 'object' && !isElementNode(target)) {
      if (typeof target.fill_strategy === 'string' && target.fill_strategy.trim()) return target.fill_strategy.trim();
      if (typeof target.strategy === 'string' && target.strategy.trim()) return target.strategy.trim();
    }
    return 'auto';
  }

  function fillRichParagraphs(target, paragraphsOrText, opts) {
    const el = resolveTargetEl(target, opts);
    if (!el) return { ok: false, error: 'TARGET_NOT_FOUND' };
    if (isBlockedByReadOnly(opts)) return { ok: false, error: 'READ_ONLY_MODE', ref: assignRef(el), rect: serializeViewportRect(getViewportRect(el)) };

    const fillStrategy = resolveFillStrategy(target, opts);
    if (!FILL_RICH_STRATEGIES.has(fillStrategy)) {
      return { ok: false, error: 'UNSUPPORTED_FILL_STRATEGY', reason: 'unsupported_fill_strategy', strategy: fillStrategy, ref: assignRef(el) };
    }

    const doc = getOwnerDoc(el);
    const win = getOwnerWin(el);
    const lines = Array.isArray(paragraphsOrText) ? paragraphsOrText.map((p) => String(p == null ? '' : p)) : String(paragraphsOrText == null ? '' : paragraphsOrText).split(/\r?\n/);
    const fullText = lines.join('\n');
    const ceAttr = getAttr(el, 'contenteditable');
    const isEditable = ceAttr === '' || (ceAttr && ceAttr.toLowerCase() === 'true') || Boolean(domGet(el, 'isContentEditable'));
    let fallbackFrom = null;
    let fallbackReason = null;

    if (fillStrategy !== 'dom' && isEditable && doc && typeof doc.execCommand === 'function' && typeof doc.createRange === 'function' && win && typeof win.getSelection === 'function') {
      let inserted = false;
      let threw = false;
      try {
        if (typeof el.focus === 'function') el.focus({ preventScroll: true });
        const range = doc.createRange();
        range.selectNodeContents(el);
        const sel = win.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(range); }
        if (fullText === '') inserted = Boolean(doc.execCommand('delete', false, null));
        else if (lines.length === 1) inserted = Boolean(doc.execCommand('insertText', false, lines[0]));
        else {
          for (let i = 0; i < lines.length; i++) {
            if (i > 0) {
              const broke = Boolean(doc.execCommand('insertParagraph', false, null)) || Boolean(doc.execCommand('insertLineBreak', false, null)) || Boolean(doc.execCommand('insertText', false, '\n'));
              if (broke) inserted = true;
            }
            if (lines[i] !== '') { if (doc.execCommand('insertText', false, lines[i])) inserted = true; }
            else if (i === 0 && doc.execCommand('delete', false, null)) inserted = true;
          }
        }
      } catch (_) { threw = true; }

      if (threw && inserted) return { ok: false, error: 'exec_threw_partial', reason: 'exec_threw_partial', ref: assignRef(el), paragraphs: lines.length, method: 'execCommand' };

      if (!threw && inserted) {
        const normRich = (s) => String(s == null ? '' : s).replace(ZERO_WIDTH_RE, '').replace(/[\t\n\r ]+/g, '');
        const expectedLines = lines.map(normRich).filter((l) => l.length > 0);
        const blockTags = new Set(['p', 'div', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
        const collectSegments = (root) => {
          const segs = [];
          let buf = '';
          const flush = () => { const n = normRich(buf); if (n.length) segs.push(n); buf = ''; };
          const walk = (node) => {
            const kids = domGet(node, 'childNodes') || [];
            for (let ci = 0; ci < kids.length; ci++) {
              const ch = kids[ci];
              if (!ch) continue;
              const nt = domGet(ch, 'nodeType');
              if (nt === 3) buf += domGet(ch, 'nodeValue') || '';
              else if (isElementNode(ch)) {
                const t = getTag(ch);
                if (t === 'br') flush();
                else if (blockTags.has(t)) { flush(); walk(ch); flush(); }
                else walk(ch);
              }
            }
          };
          walk(root);
          flush();
          return segs;
        };
        let verified = false;
        if (lines.length > 1) {
          const segs = collectSegments(el);
          verified = segs.length > 0
            ? segs.length === expectedLines.length && segs.every((s, idx) => s === expectedLines[idx])
            : normRich(domGet(el, 'textContent') || '') === normRich(fullText);
        } else {
          verified = normRich(domGet(el, 'textContent') || '') === normRich(fullText);
        }
        if (verified) {
          el.dispatchEvent(new win.Event('change', { bubbles: true, composed: true }));
          return { ok: true, ref: assignRef(el), paragraphs: lines.length, method: 'execCommand' };
        }
        if (fillStrategy === 'execCommand') {
          return { ok: false, error: 'verify_mismatch', reason: 'verify_mismatch', ref: assignRef(el), paragraphs: lines.length, method: 'execCommand' };
        }
        fallbackFrom = 'execCommand';
        fallbackReason = 'verify_mismatch';
      }
    }

    const InputEv = win.InputEvent || win.Event;
    try { el.dispatchEvent(new InputEv('beforeinput', { bubbles: true, composed: true, cancelable: true, data: fullText, inputType: fullText ? 'insertReplacementText' : 'deleteContentBackward' })); } catch (_) {}
    while (domGet(el, 'firstChild')) domCall(el, 'removeChild', domGet(el, 'firstChild'));
    for (let i = 0; i < lines.length; i++) {
      const p = domCall(doc, 'createElement', 'p');
      p.appendChild(lines[i] === '' ? domCall(doc, 'createElement', 'br') : domCall(doc, 'createTextNode', lines[i]));
      domCall(el, 'appendChild', p);
    }
    try { el.dispatchEvent(new InputEv('input', { bubbles: true, composed: true, data: fullText, inputType: fullText ? 'insertReplacementText' : 'deleteContentBackward' })); }
    catch (_) { el.dispatchEvent(new win.Event('input', { bubbles: true, composed: true })); }
    el.dispatchEvent(new win.Event('change', { bubbles: true, composed: true }));
    const res = { ok: true, ref: assignRef(el), paragraphs: lines.length, method: 'dom' };
    if (fallbackFrom) { res.fallback_from = fallbackFrom; if (fallbackReason) res.fallback_reason = fallbackReason; }
    return res;
  }

  function dispatchMouseSequence(target, opts) {
    const el = resolveTargetEl(target, opts);
    if (!el) return { ok: false, error: 'TARGET_NOT_FOUND' };
    if (isBlockedByReadOnly(opts)) return { ok: false, error: 'READ_ONLY_MODE', ref: assignRef(el), rect: serializeViewportRect(getViewportRect(el)) };
    const win = getOwnerWin(el);
    const rect = getViewportRect(el);
    const evInit = { bubbles: true, cancelable: true, composed: true, view: win, clientX: rect.x, clientY: rect.y, button: (opts && opts.button) || 0, buttons: 1 };
    const PointerEv = win.PointerEvent || win.MouseEvent || win.Event;
    const MouseEv = win.MouseEvent || win.Event;
    try { el.dispatchEvent(new PointerEv('pointerdown', evInit)); } catch (_) {}
    el.dispatchEvent(new MouseEv('mousedown', evInit));
    try { el.dispatchEvent(new PointerEv('pointerup', Object.assign({}, evInit, { buttons: 0 }))); } catch (_) {}
    el.dispatchEvent(new MouseEv('mouseup', Object.assign({}, evInit, { buttons: 0 })));
    el.dispatchEvent(new MouseEv('click', Object.assign({}, evInit, { buttons: 0 })));
    return { ok: true, ref: assignRef(el), point: { x: rect.x, y: rect.y } };
  }

  const UI_DISABLED_CLASS_RE = /(?:^|\s)is-disabled(?:\s|$)/;
  function isControlDisabled(el) {
    if (!el) return true;
    if (domGet(el, 'disabled') || getAttr(el, 'aria-disabled') === 'true') return true;
    const cls = typeof domGet(el, 'className') === 'string' ? domGet(el, 'className') : getAttr(el, 'class') || '';
    if (!cls) return false;
    if (UI_DISABLED_CLASS_RE.test(cls)) return true;
    return disabledClassSet.size > 0 && cls.trim().split(/\s+/).some((t) => disabledClassSet.has(t));
  }

  function isSelectOptionEnabled(optEl) {
    if (!optEl || domGet(optEl, 'disabled')) return false;
    const parent = domGet(optEl, 'parentElement');
    return !(parent && getTag(parent) === 'optgroup' && domGet(parent, 'disabled'));
  }

  function normalizeWaitBounds(options) {
    const rt = options && options.timeoutMs;
    const ri = options && options.intervalMs;
    return {
      timeoutMs: rt !== undefined && rt !== null && rt !== '' && Number.isFinite(Number(rt)) ? Math.max(0, Number(rt)) : 5000,
      intervalMs: ri !== undefined && ri !== null && ri !== '' && Number.isFinite(Number(ri)) ? Math.max(10, Math.min(Number(ri), 60000)) : 50,
    };
  }

  function selectOption(target, valueOrLabel, opts) {
    const el = resolveTargetEl(target, opts);
    if (!el) return { ok: false, error: 'TARGET_NOT_FOUND' };
    if (isBlockedByReadOnly(opts)) return { ok: false, error: 'READ_ONLY_MODE', ref: assignRef(el), rect: serializeViewportRect(getViewportRect(el)) };
    const wanted = String(valueOrLabel == null ? '' : valueOrLabel).trim();
    if (!wanted) return { ok: false, error: 'OPTION_NOT_FOUND', ref: assignRef(el), wanted };
    const wantedLower = wanted.toLowerCase();
    const allowCI = !opts || opts.caseInsensitive !== false;
    const win = getOwnerWin(el);

    if (getTag(el) === 'select') {
      if (isControlDisabled(el)) return { ok: false, error: 'TARGET_DISABLED', ref: assignRef(el) };
      const list = Array.from(domCall(el, 'querySelectorAll', 'option') || []).filter(isSelectOptionEnabled);
      const matchOpt = (ci) =>
        list.find((o) => {
          const vals = [String(domGet(o, 'value') ?? ''), cleanText(domGet(o, 'textContent') || ''), getAttr(o, 'label') !== null ? cleanText(getAttr(o, 'label') || '') : null];
          return vals.some((v) => v !== null && (ci ? v.toLowerCase() === wantedLower : v === wanted));
        });
      const matched = matchOpt(false) || (allowCI ? matchOpt(true) : null);
      if (!matched) return { ok: false, error: 'OPTION_NOT_FOUND', ref: assignRef(el), wanted };
      const nextVal = String(domGet(matched, 'value') ?? '');
      let setter = null;
      try { setter = win.HTMLSelectElement && Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, 'value')?.set; } catch (_) {}
      if (setter) setter.call(el, nextVal); else el.value = nextVal;
      el.dispatchEvent(new win.Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new win.Event('change', { bubbles: true, composed: true }));
      return { ok: true, ref: assignRef(el), value: nextVal, label: cleanText(domGet(matched, 'textContent') || getAttr(matched, 'label') || '') };
    }

    const styleCache = new Map();
    const items = Array.from(domCall(el, 'querySelectorAll', '[role="option"], [role="menuitem"], [role="menuitemradio"], [role="radio"]') || [])
      .filter((item) => isElementVisible(item, styleCache) && !isControlDisabled(item));
    const matchAria = (ci) =>
      items.find((o) => {
        const attrVal = getAttr(o, 'data-value') ?? getAttr(o, 'value');
        const vals = [attrVal, cleanText(domGet(o, 'textContent') || ''), getAttr(o, 'aria-label') !== null ? cleanText(getAttr(o, 'aria-label') || '') : null];
        return vals.some((v) => v !== null && (ci ? v.toLowerCase() === wantedLower : v === wanted));
      });
    const matchedItem = matchAria(false) || (allowCI ? matchAria(true) : null);
    if (!matchedItem) return { ok: false, error: 'OPTION_NOT_FOUND', ref: assignRef(el), wanted };
    return Object.assign({}, dispatchMouseSequence(matchedItem, opts), {
      label: cleanText(domGet(matchedItem, 'textContent') || getAttr(matchedItem, 'aria-label') || ''),
    });
  }

  function pollCondition(targetOrLocator, opts, predicate) {
    const options = opts || {};
    const { timeoutMs, intervalMs } = normalizeWaitBounds(options);
    const start = Date.now();
    return new Promise((resolve) => {
      function check() {
        const el = resolveTargetEl(targetOrLocator, options);
        const res = predicate(el, new Map());
        if (res) { resolve(Object.assign({ ok: true, elapsedMs: Date.now() - start }, res === true ? {} : res)); return; }
        if (Date.now() - start >= timeoutMs) { resolve({ ok: false, error: 'TIMEOUT', elapsedMs: Date.now() - start }); return; }
        setTimeout(check, intervalMs);
      }
      check();
    });
  }

  function waitVisible(t, o) { return pollCondition(t, o, (el, sc) => (el && isElementVisible(el, sc) ? { ref: assignRef(el) } : null)); }
  function waitGone(t, o) { return pollCondition(t, o, (el, sc) => (!el || !isElementVisible(el, sc))); }
  function waitEnabled(t, o) { return pollCondition(t, o, (el, sc) => (el && isElementVisible(el, sc) && !isControlDisabled(el) ? { ref: assignRef(el) } : null)); }

  // ── 9. MutationObserver DOM Settle & Floating Feedback Probe ──────────────
  const activeSettleHandles = new Set();
  function cancelAllSettles() {
    for (const h of activeSettleHandles) { try { h.cancel('disposed'); } catch (_) {} }
    activeSettleHandles.clear();
  }

  function isGpsOverlayMutationTarget(node) {
    let cur = node;
    for (let g = 0; cur && g < 16; g++, cur = domGet(cur, 'parentNode')) {
      if (isElementNode(cur) && getAttr(cur, 'data-gps-overlay') === '1') return true;
    }
    return false;
  }

  function matchesAnyIgnoreSelector(node, selectors) {
    if (!selectors.length) return false;
    const el = isElementNode(node) ? node : domGet(node, 'parentElement');
    if (!el || !isElementNode(el)) return false;
    return selectors.some((sel) => { try { return Boolean(domCall(el, 'closest', sel)); } catch (_) { return false; } });
  }

  function collectOpenShadowRootsUnder(rootNode) {
    const out = [];
    const seen = new Set();
    const walk = (c) => {
      let all = [];
      try { all = domCall(c, 'querySelectorAll', '*') || []; } catch (_) { return; }
      for (let i = 0; i < all.length; i++) {
        const sr = domGet(all[i], 'shadowRoot');
        if (sr && !seen.has(sr)) { seen.add(sr); out.push(sr); walk(sr); }
      }
    };
    walk(rootNode);
    return out;
  }

  function settle(opts) {
    const options = opts || {};
    const start = Date.now();
    const quietMs = Number.isFinite(Number(options.quietMs)) ? Math.max(10, Math.min(30000, Number(options.quietMs))) : 350;
    const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Math.max(20, Math.min(120000, Number(options.timeoutMs))) : 5000;
    const MO = global.MutationObserver || (global.window && global.window.MutationObserver);
    if (typeof MO !== 'function') {
      return Promise.resolve({ settled: false, elapsedMs: 0, mutations: 0, ignoredMutations: 0, observedRoots: 0, reason: 'unsupported' });
    }

    const rootArg = options.root !== undefined ? options.root : options.root_hint;
    const targets = [];
    const seen = new Set();
    const addTarget = (node) => {
      if (!node || seen.has(node)) return;
      const nt = domGet(node, 'nodeType');
      const t = nt === 9 ? domGet(node, 'documentElement') || domGet(node, 'body') || node : (nt === 1 || nt === 11 ? node : null);
      if (t && !seen.has(t)) { seen.add(t); targets.push(t); }
    };
    if (rootArg && typeof rootArg === 'object' && domGet(rootArg, 'nodeType')) addTarget(rootArg);
    else if (typeof rootArg === 'string' && rootArg.trim()) resolveRoots(rootArg.trim()).forEach(addTarget);
    else if (global.document) {
      addTarget(global.document);
      if (options.includeShadow !== false) collectOpenShadowRootsUnder(global.document).forEach(addTarget);
    }
    if (!targets.length) {
      return Promise.resolve({ settled: false, elapsedMs: Date.now() - start, mutations: 0, ignoredMutations: 0, observedRoots: 0, reason: 'root_not_found' });
    }

    const ignoreAllAttr = options.ignoreAttributes === true;
    const ignoredAttrs = new Set(
      options.ignoreAttributes === undefined
        ? ['style', 'class']
        : Array.isArray(options.ignoreAttributes) ? options.ignoreAttributes.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean) : []
    );
    const ignoreChar = Boolean(options.ignoreCharacterData);
    const ignoreSelectors = Array.isArray(options.ignoreSelectors) ? options.ignoreSelectors.map((s) => String(s || '').trim()).filter(Boolean) : [];
    const observeCfg = { childList: true, subtree: true, attributes: !ignoreAllAttr, characterData: !ignoreChar };

    return new Promise((resolve) => {
      let finished = false;
      let mutations = 0;
      let ignoredMutations = 0;
      let quietTimer = null;
      let timeoutTimer = null;
      const observers = [];
      const finish = (settled, reason) => {
        if (finished) return;
        finished = true;
        if (quietTimer !== null) clearTimeout(quietTimer);
        if (timeoutTimer !== null) clearTimeout(timeoutTimer);
        observers.forEach((o) => { try { o.disconnect(); } catch (_) {} });
        activeSettleHandles.delete(handle);
        const payload = { settled, elapsedMs: Date.now() - start, mutations, ignoredMutations, observedRoots: targets.length };
        if (reason) payload.reason = reason;
        resolve(payload);
      };
      const scheduleQuiet = () => { if (!finished) { if (quietTimer !== null) clearTimeout(quietTimer); quietTimer = setTimeout(() => finish(true), quietMs); } };
      const handle = { cancel: (reason) => finish(false, reason || 'cancelled') };
      activeSettleHandles.add(handle);

      const onRecords = (records) => {
        if (finished) return;
        let substantial = 0;
        for (let i = 0; i < records.length; i++) {
          const rec = records[i];
          if (!rec) continue;
          if (isGpsOverlayMutationTarget(rec.target) || matchesAnyIgnoreSelector(rec.target, ignoreSelectors)) { ignoredMutations++; continue; }
          if (rec.type === 'attributes' && (ignoreAllAttr || ignoredAttrs.has(String(rec.attributeName || '').toLowerCase()))) { ignoredMutations++; continue; }
          if (rec.type === 'characterData' && ignoreChar) { ignoredMutations++; continue; }
          if (rec.type === 'childList') {
            const added = rec.addedNodes || [];
            const removed = rec.removedNodes || [];
            if (added.length + removed.length > 0 && Array.from(added).every(isGpsOverlayMutationTarget) && Array.from(removed).every(isGpsOverlayMutationTarget)) {
              ignoredMutations++;
              continue;
            }
          }
          substantial++;
        }
        if (substantial > 0) { mutations += substantial; scheduleQuiet(); }
      };

      try {
        targets.forEach((t) => { const o = new MO(onRecords); o.observe(t, observeCfg); observers.push(o); });
      } catch (_) {
        finish(false, 'observe_failed');
        return;
      }
      timeoutTimer = setTimeout(() => finish(false, 'timeout'), timeoutMs);
      scheduleQuiet();
    });
  }

  function isInsideEditable(el) {
    let cur = el;
    for (let g = 0; cur && g < 32; g++, cur = getComposedParent(cur)) {
      if (isElementNode(cur)) {
        const tag = getTag(cur);
        const ce = getAttr(cur, 'contenteditable');
        if (tag === 'textarea' || tag === 'input' || ce === '' || (ce && ce.toLowerCase() === 'true') || (getAttr(cur, 'role') || '').toLowerCase() === 'textbox') {
          return true;
        }
      }
    }
    return false;
  }

  function probeFloatingFeedback(opts) {
    const options = opts || {};
    const styleCache = new Map();
    const roots = resolveRoots(options.root_hint);
    const items = [];
    const seenText = new Set();
    const FEEDBACK_CLASS_RE = /(toast|message|notice|notify|snackbar|alert|popup|modal)/i;

    const matchesFb = (cls) =>
      Boolean(cls) && (FEEDBACK_CLASS_RE.test(cls) || (feedbackHintTokens.length > 0 && cls.trim().split(/\s+/).some((t) => matchesConfiguredPrefix(t.toLowerCase(), feedbackHintTokens))));

    for (let r = 0; r < roots.length; r++) {
      const entries = collectComposedElements(roots[r], { includeFrames: true });
      for (let i = 0; i < entries.length; i++) {
        const el = entries[i].el;
        if (!isElementVisible(el, styleCache) || isInsideEditable(el)) continue;
        const tag = getTag(el);
        const role = (getAttr(el, 'role') || '').toLowerCase();
        const ariaLive = (getAttr(el, 'aria-live') || '').toLowerCase();
        const ariaModal = getAttr(el, 'aria-modal') === 'true';
        const cs = getStyle(el, styleCache);
        const z = parseInt(cs.zIndex, 10);
        const isContainer = role === 'alert' || role === 'status' || role === 'alertdialog' || ariaLive === 'polite' || ariaLive === 'assertive' ||
          ariaModal || (tag === 'dialog' && (domGet(el, 'open') || hasAttr(el, 'open'))) || matchesFb(getAttr(el, 'class') || '') ||
          ((cs.position === 'fixed' || cs.position === 'sticky') && !Number.isNaN(z) && z >= 100);
        if (!isContainer) continue;

        const textParts = [];
        const walkClean = (node) => {
          const nt = domGet(node, 'nodeType');
          if (nt === 3) { const t = cleanText(domGet(node, 'data') || ''); if (t) textParts.push(t); }
          else if (nt === 1 && !isInsideEditable(node)) getComposedChildren(node).forEach(walkClean);
        };
        walkClean(el);
        const text = cleanText(textParts.join(' '));
        if (!text || seenText.has(text)) continue;
        seenText.add(text);
        items.push({ ref: assignRef(el), kind: ariaModal || tag === 'dialog' || role === 'alertdialog' ? 'modal' : 'toast', role: role || tag, text: text.slice(0, 300), inShadow: entries[i].inShadow });
      }
    }
    return { ok: true, count: items.length, items };
  }

  // ── 10. Visual Ref Overlay (Set-of-Marks) ─────────────────────────────────
  const VISUAL_OVERLAY_ID = '__gps_visual_ref_overlay';
  const OVERLAY_PALETTE = [
    { stroke: '#e11d48', fill: 'rgba(225,29,72,0.08)' },
    { stroke: '#2563eb', fill: 'rgba(37,99,235,0.08)' },
    { stroke: '#059669', fill: 'rgba(5,150,105,0.08)' },
    { stroke: '#d97706', fill: 'rgba(217,119,6,0.08)' },
    { stroke: '#7c3aed', fill: 'rgba(124,58,237,0.08)' },
  ];

  function hideOverlay() {
    const doc = global.document;
    if (!doc) return false;
    try {
      const existing = domCall(doc, 'getElementById', VISUAL_OVERLAY_ID);
      if (existing && domGet(existing, 'parentNode')) {
        domCall(domGet(existing, 'parentNode'), 'removeChild', existing);
        return true;
      }
    } catch (_) {}
    return false;
  }

  function showOverlay(opts) {
    const options = opts || {};
    const doc = global.document;
    if (!doc) return { ok: false, error: 'DOCUMENT_UNAVAILABLE', reason: 'document_unavailable', annotated: 0, truncated: false, refs: [] };
    const host = domGet(doc, 'documentElement') || domGet(doc, 'body');
    if (!host) return { ok: false, error: 'HOST_NOT_FOUND', reason: 'host_not_found', annotated: 0, truncated: false, refs: [] };

    hideOverlay();
    if (refToEl.size === 0 && !Array.isArray(options.refs) && options.autoSnapshot !== false) {
      snapshot({ interactiveOnly: options.interactiveOnly !== false, maxTokens: options.maxTokens || 2400, root_hint: options.root_hint, ignoreModal: options.ignoreModal });
    }
    const maxRefs = Math.max(1, Math.min(Number(options.maxRefs) || 120, 500));
    const filterSet = Array.isArray(options.refs) ? new Set(options.refs.map((r) => String(r).replace(/^@/, ''))) : null;
    const vw = Number(global.innerWidth) || 1280;
    const vh = Number(global.innerHeight) || 800;
    const styleCache = new Map();
    const entries = [];

    refToEl.forEach((wr, refKey) => {
      if (filterSet && !filterSet.has(refKey)) return;
      const el = wr && typeof wr.deref === 'function' ? wr.deref() : null;
      if (!el || !isElementNode(el) || getAttr(el, 'data-gps-overlay') === '1' || domGet(el, 'isConnected') === false) return;
      const rect = getViewportRect(el, styleCache);
      const inVp = rect.width >= 2 && rect.height >= 2 && rect.bottom >= 0 && rect.right >= 0 && rect.top <= vh && rect.left <= vw;
      if (!inVp && !options.includeZeroRect) return;
      const num = parseInt(refKey.slice(1), 10);
      entries.push({ ref: refKey, num: Number.isFinite(num) ? num : 0, rect });
    });

    entries.sort((a, b) => a.num - b.num);
    const truncated = entries.length > maxRefs;
    const chosen = entries.slice(0, maxRefs);
    const overlay = domCall(doc, 'createElement', 'div');
    domCall(overlay, 'setAttribute', 'id', VISUAL_OVERLAY_ID);
    domCall(overlay, 'setAttribute', 'aria-hidden', 'true');
    domCall(overlay, 'setAttribute', 'data-gps-overlay', '1');
    Object.assign(overlay.style, { position: 'fixed', inset: '0', zIndex: '2147483647', pointerEvents: 'none', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' });

    const rendered = [];
    for (let i = 0; i < chosen.length; i++) {
      const item = chosen[i];
      const colors = OVERLAY_PALETTE[i % OVERLAY_PALETTE.length];
      const left = Math.max(0, Math.min(vw - 1, item.rect.left));
      const top = Math.max(0, Math.min(vh - 1, item.rect.top));
      const width = Math.max(2, Math.min(vw, item.rect.right) - left);
      const height = Math.max(2, Math.min(vh, item.rect.bottom) - top);

      const box = domCall(doc, 'createElement', 'div');
      domCall(box, 'setAttribute', 'data-gps-overlay', '1');
      domCall(box, 'setAttribute', 'data-gps-box', item.ref);
      Object.assign(box.style, { position: 'fixed', left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px', border: '2px solid ' + colors.stroke, borderRadius: '4px', boxSizing: 'border-box', boxShadow: '0 0 0 1px rgba(255,255,255,.9)', background: colors.fill });

      const badge = domCall(doc, 'createElement', 'div');
      domCall(badge, 'setAttribute', 'data-gps-overlay', '1');
      domCall(badge, 'setAttribute', 'data-gps-badge', item.ref);
      badge.textContent = item.ref;
      Object.assign(badge.style, { position: 'fixed', left: left + 'px', top: Math.max(0, top - 18) + 'px', minWidth: '20px', height: '18px', padding: '0 4px', borderRadius: '999px', border: '1px solid rgba(255,255,255,.95)', background: colors.stroke, color: '#ffffff', fontSize: '11px', fontWeight: '700', lineHeight: '18px', textAlign: 'center' });

      domCall(overlay, 'appendChild', box);
      domCall(overlay, 'appendChild', badge);
      rendered.push({ ref: item.ref, rect: { left: Math.round(left), top: Math.round(top), width: Math.round(width), height: Math.round(height) } });
    }
    domCall(host, 'appendChild', overlay);
    return { ok: true, epochId, annotated: rendered.length, truncated, refs: rendered };
  }

  // ── 11. Passive Network Tap & JSON Shape Inference ────────────────────────
  const SENSITIVE_QUERY_KEY_RE = /^(token|access_token|refresh_token|id_token|sid|session|session_id|sessionid|cookie|auth|authorization|key|api_key|apikey|secret|password|pwd|sig|sign|signature|csrf|xsrf|_csrf|ticket|credential|credentials|st|skey|p_skey|uin)$/i;

  function inferShape(value, opts) {
    const options = opts || {};
    const maxDepth = options.maxDepth !== undefined ? options.maxDepth : 6;
    const maxBytes = options.maxBytes !== undefined ? options.maxBytes : 2048;
    const sampleStringLen = options.sampleStringLen !== undefined ? options.sampleStringLen : 80;
    const out = {};
    let bytes = 2;
    let truncated = false;

    const add = (p, desc) => {
      if (truncated) return false;
      const eb = JSON.stringify(p).length + JSON.stringify(desc).length + 2;
      if (bytes + eb > maxBytes) { out['(truncated)'] = 'reached ' + maxBytes + 'B budget'; truncated = true; return false; }
      out[p] = desc;
      bytes += eb;
      return true;
    };

    const walk = (node, p, depth, seenObjs) => {
      if (truncated) return;
      if (node === null) { add(p, 'null'); return; }
      const t = typeof node;
      if (t === 'string') { add(p, node.length > sampleStringLen ? 'string(len=' + node.length + ')' : 'string'); return; }
      if (t !== 'object') { add(p, t); return; }
      if (seenObjs.has(node)) { add(p, '(circular)'); return; }
      seenObjs.add(node);
      if (Array.isArray(node)) {
        if (node.length === 0 || depth >= maxDepth) { add(p, 'array(' + node.length + ')'); return; }
        if (add(p, 'array(' + node.length + ')')) walk(node[0], p + '[0]', depth + 1, seenObjs);
        return;
      }
      const keys = Object.keys(node);
      if (keys.length === 0) { add(p, 'object(empty)'); return; }
      if (depth >= maxDepth) { add(p, 'object(keys=' + keys.length + ')'); return; }
      if (!add(p, 'object')) return;
      for (let i = 0; i < keys.length && !truncated; i++) {
        const k = keys[i];
        walk(node[k], /^[A-Za-z_$][\w$]*$/.test(k) ? p + '.' + k : p + '[' + JSON.stringify(k) + ']', depth + 1, seenObjs);
      }
    };
    walk(value, '$', 0, new Set());
    return out;
  }

  function sanitizeTapUrl(rawUrl) {
    if (!rawUrl) return '';
    try {
      const u = new URL(String(rawUrl), (global.location && global.location.href) || 'https://placeholder.invalid/');
      u.username = '';
      u.password = '';
      for (const k of Array.from(u.searchParams.keys())) {
        if (SENSITIVE_QUERY_KEY_RE.test(k)) u.searchParams.set(k, '<redacted>');
      }
      return u.origin === 'https://placeholder.invalid' ? u.pathname + u.search + u.hash : u.toString();
    } catch (_) {
      return String(rawUrl).slice(0, 300);
    }
  }

  let netTapState = null;

  function recordNetTapEntry(url, method, status, contentType, text, cfg) {
    if (!netTapState) return;
    const ct = String(contentType || '').toLowerCase();
    const isJsonLike = ct.includes('json') || /^\s*[\[{]/.test(String(text || '').slice(0, 32));
    if (!isJsonLike && !ct.includes('text') && !ct.includes('javascript') && !ct.includes('xml')) return;
    const fullSize = text ? text.length : 0;
    let parsedJson = null;
    let shape = null;
    if (text && isJsonLike && fullSize <= cfg.maxParseBytes) {
      try { parsedJson = JSON.parse(text); shape = inferShape(parsedJson, cfg.shapeOpts); } catch (_) {}
    }
    const entry = { url: sanitizeTapUrl(url), method: String(method || 'GET').toUpperCase(), status: Number(status) || 0, contentType: ct.split(';')[0].trim(), isJson: shape !== null, size: fullSize, timestamp: Date.now() };
    if (shape !== null) entry.shape = shape;
    if (cfg.includeBody && text) {
      const trunc = fullSize > cfg.maxBodyBytes;
      entry.body = trunc ? text.slice(0, cfg.maxBodyBytes) : parsedJson !== null ? parsedJson : text;
      if (trunc) { entry.bodyTruncated = true; entry.bodyFullSize = fullSize; }
    }
    if (netTapState.entries.length >= cfg.maxEntries) { netTapState.entries.shift(); netTapState.dropped += 1; }
    netTapState.entries.push(entry);
  }

  function netTapStart(opts) {
    const options = opts || {};
    if (netTapState && netTapState.active) return { ok: true, alreadyActive: true, captured: netTapState.entries.length };
    const cfg = {
      maxEntries: Math.max(1, Math.min(Number(options.maxEntries) || 100, 500)),
      maxParseBytes: Math.max(1024, Math.min(Number(options.maxParseBytes) || 1048576, 4194304)),
      maxBodyBytes: Math.max(256, Math.min(Number(options.maxBodyBytes) || 65536, 1048576)),
      includeBody: Boolean(options.includeBody),
      shapeOpts: options.shapeOpts || {},
    };
    const origFetch = typeof global.fetch === 'function' ? global.fetch : null;
    const xhrProto = global.XMLHttpRequest && global.XMLHttpRequest.prototype ? global.XMLHttpRequest.prototype : null;
    const origXhrOpen = xhrProto && typeof xhrProto.open === 'function' ? xhrProto.open : null;
    const origXhrSend = xhrProto && typeof xhrProto.send === 'function' ? xhrProto.send : null;
    netTapState = { active: true, cfg, entries: [], dropped: 0, origFetch, xhrProto, origXhrOpen, origXhrSend };

    if (origFetch) {
      global.fetch = async function gpsTappedFetch() {
        const reqArg = arguments[0];
        const initArg = arguments[1];
        const reqUrl = typeof reqArg === 'string' ? reqArg : reqArg && reqArg.url ? reqArg.url : String(reqArg || '');
        const reqMethod = (initArg && initArg.method) || (reqArg && reqArg.method) || 'GET';
        const res = await origFetch.apply(this, arguments);
        try {
          if (res && typeof res.clone === 'function') {
            const ct = res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') || '' : '';
            res.clone().text().then((t) => recordNetTapEntry(res.url || reqUrl, reqMethod, res.status, ct, t, cfg)).catch(() => {});
          }
        } catch (_) {}
        return res;
      };
    }
    if (xhrProto && origXhrOpen && origXhrSend) {
      xhrProto.open = function gpsTappedXhrOpen(method, url) {
        try { this.__gpsTapMethod = method; this.__gpsTapUrl = url; } catch (_) {}
        return origXhrOpen.apply(this, arguments);
      };
      xhrProto.send = function gpsTappedXhrSend() {
        const xhr = this;
        try {
          xhr.addEventListener('load', function onGpsXhrLoad() {
            try {
              const ct = typeof xhr.getResponseHeader === 'function' ? xhr.getResponseHeader('content-type') || '' : '';
              recordNetTapEntry(xhr.responseURL || xhr.__gpsTapUrl || '', xhr.__gpsTapMethod || 'GET', xhr.status, ct, typeof xhr.responseText === 'string' ? xhr.responseText : '', cfg);
            } catch (_) {}
          });
        } catch (_) {}
        return origXhrSend.apply(this, arguments);
      };
    }
    return { ok: true, alreadyActive: false, captured: 0 };
  }

  function netTapStop() {
    if (!netTapState) return { ok: true, wasActive: false };
    const st = netTapState;
    netTapState = null;
    try { if (st.origFetch) global.fetch = st.origFetch; } catch (_) {}
    try {
      if (st.xhrProto && st.origXhrOpen) st.xhrProto.open = st.origXhrOpen;
      if (st.xhrProto && st.origXhrSend) st.xhrProto.send = st.origXhrSend;
    } catch (_) {}
    return { ok: true, wasActive: st.active, captured: st.entries.length };
  }

  function netTapDump(opts) {
    const options = opts || {};
    if (!netTapState) return { active: false, count: 0, dropped: 0, entries: [] };
    let list = netTapState.entries.slice();
    if (options.urlIncludes) { const n = String(options.urlIncludes).toLowerCase(); list = list.filter((e) => e.url.toLowerCase().includes(n)); }
    if (options.method) { const m = String(options.method).toUpperCase(); list = list.filter((e) => e.method === m); }
    if (options.onlyJson) list = list.filter((e) => e.isJson);
    if (options.shapeOnly !== false) {
      list = list.map((e) => { const c = Object.assign({}, e); delete c.body; delete c.bodyTruncated; delete c.bodyFullSize; return c; });
    }
    const dropped = netTapState.dropped;
    if (options.clear) { netTapState.entries = []; netTapState.dropped = 0; }
    return { active: netTapState.active, count: list.length, dropped, entries: list };
  }

  // ── 12. Expose Non-Enumerable window.__gps ────────────────────────────────
  const api = {
    version: VERSION,
    get epochId() { return epochId; },
    resetEpoch,
    domGet,
    domCall,
    resolveRoots,
    resolvePrimitive,
    resolveLocator,
    resolveRef,
    getViewportRect,
    getClickPoint: getViewportRect,
    compoundInfoOf,
    snapshot,
    find,
    showOverlay,
    hideOverlay,
    inferShape,
    netTapStart,
    netTapStop,
    netTapDump,
    audit,
    aim,
    isHashClass,
    isHashId,
    configure,
    setReadOnly,
    isReadOnly,
    dispose() {
      cancelAllSettles();
      hideOverlay();
      netTapStop();
      resetEpoch();
      resetDomHints();
      readOnlyMode = false;
      try { if (global.__gps === api) delete global.__gps; } catch (_) {}
      return true;
    },
    setControlledValue,
    fillRichParagraphs,
    selectOption,
    dispatchMouseSequence,
    waitVisible,
    waitGone,
    waitEnabled,
    settle,
    probeFloatingFeedback,
  };

  try {
    Object.defineProperty(global, '__gps', { value: api, writable: true, enumerable: false, configurable: true });
  } catch (_) {
    global.__gps = api;
  }
  return api;
})(typeof window !== 'undefined' ? window : globalThis);
