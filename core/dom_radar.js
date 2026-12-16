/**
 * WebsiteGPS core/dom_radar.js (v1.0)
 * Zero-dependency pure browser-standard in-page DOM radar, multi-root locator engine,
 * 0-token local fingerprint self-healer, tiered token-budget snapshot/diff engine,
 * generic page interaction atoms, and W3C WebMCP probe.
 *
 * Exposes `window.__gps`. Idempotent on re-injection. Zero DOM mutation during observation.
 */
(function installWebsiteGPS(global) {
  'use strict';

  const VERSION = '1.0.0';
  const MAX_NODES = 100000;
  const MAX_DEPTH = 512;
  const HINT_COMPONENT_MAX = 48;
  const HINT_ROW_SAMPLE_MAX = 512;
  const HINT_ROW_WINDOW_MAX = HINT_COMPONENT_MAX - 3; // "in:".length
  const MAX_NEIGHBOR_STEPS = 48;
  const COMPOUND_SELECT_OPTIONS_CAP = 50;
  const COMPOUND_LABEL_CAP = 80;
  const DELTA_FALLBACK_RATIO = 0.70;
  const WEBMCP_TITLE_CAP = 160;
  const WEBMCP_DESC_CAP = 512;

  const ZERO_WIDTH_RE = /[\uFEFF\u200B\u200C\u200D\u2060]/g;

  // ── 1. DOM_ACCESS_JS: Prototype-safe DOM access (DOM Clobbering defense) ───
  const domToString = Object.prototype.toString;
  const domDescriptors = new WeakMap();

  function isDomNamedHost(o) {
    if (!o || typeof o !== 'object') return false;
    const tag = domToString.call(o);
    if (
      tag === '[object HTMLFormElement]' ||
      tag === '[object HTMLDocument]' ||
      tag === '[object Document]' ||
      tag === '[object XMLDocument]'
    ) {
      return true;
    }
    try {
      if (global.HTMLFormElement && o instanceof global.HTMLFormElement) return true;
      if (global.Document && o instanceof global.Document) return true;
    } catch (_) {
      // Cross-realm or restricted prototype
    }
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
        if (d) {
          found = d;
          break;
        }
      }
      props.set(prop, found);
    }
    return props.get(prop);
  }

  function domGet(o, prop) {
    if (o == null) return undefined;
    if (!isDomNamedHost(o)) return o[prop];
    const d = domDescriptor(o, prop);
    if (!d) return undefined;
    return d.get ? d.get.call(o) : d.value;
  }

  function domCall(o, prop) {
    if (o == null) return undefined;
    const args = [];
    for (let i = 2; i < arguments.length; i++) args.push(arguments[i]);
    let fn;
    if (!isDomNamedHost(o)) {
      fn = o[prop];
    } else {
      const d = domDescriptor(o, prop);
      fn = d ? (d.get ? d.get.call(o) : d.value) : undefined;
    }
    return typeof fn === 'function' ? fn.apply(o, args) : undefined;
  }

  // Safe helpers
  function cleanText(s) {
    if (typeof s !== 'string') return '';
    return s.replace(ZERO_WIDTH_RE, '').replace(/\s+/g, ' ').trim();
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
    if (domGet(el, 'nodeType') === 9) return el;
    return domGet(el, 'ownerDocument') || global.document;
  }

  function getOwnerWin(el) {
    const doc = getOwnerDoc(el);
    return (doc && domGet(doc, 'defaultView')) || global;
  }

  function getStyle(el, styleCache) {
    if (styleCache && styleCache.has(el)) return styleCache.get(el);
    const win = getOwnerWin(el);
    let cs = null;
    try {
      cs = win.getComputedStyle ? win.getComputedStyle(el) : null;
    } catch (_) {
      cs = null;
    }
    const fallback = cs || {
      display: '',
      visibility: 'visible',
      cursor: 'auto',
      opacity: '1',
      position: 'static',
      zIndex: 'auto',
      borderLeftWidth: '0',
      borderTopWidth: '0',
      borderRightWidth: '0',
      borderBottomWidth: '0',
      paddingLeft: '0',
      paddingTop: '0',
      paddingRight: '0',
      paddingBottom: '0',
    };
    if (styleCache) styleCache.set(el, fallback);
    return fallback;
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
    try {
      if (global.ShadowRoot && n instanceof global.ShadowRoot) return true;
    } catch (_) {}
    return domGet(n, 'nodeType') === 11 && Boolean(domGet(n, 'host'));
  }

  // ── 2. Constants: Roles, Volatile Attributes & Hash-Class Heuristics ──────
  const SKIP_TAGS = new Set([
    'script', 'style', 'noscript', 'template', 'head', 'meta', 'link', 'title', 'base',
  ]);

  const LAYOUT_CONTAINER_TAGS = new Set([
    'html', 'body', 'main', 'nav', 'aside', 'header', 'footer', 'section', 'article', 'form', 'ul', 'ol', 'table', 'tbody', 'thead',
  ]);

  const INTERACTIVE_DESCENDANT_SELECTOR =
    'a[href], button, input:not([type="hidden"]), textarea, select, [contenteditable=""], [contenteditable="true"], [role="button"], [role="link"], [role="textbox"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"]';

  // Extract visible-tag text without leaking inline <script>/<style>/<noscript>/<template> source code.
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
        if (raw) {
          chunks.push(raw);
          len += raw.length;
        }
        return;
      }
      if (nt === 1) {
        const t = getTag(node);
        if (SKIP_TAGS.has(t)) return;
        const kids = domGet(node, 'childNodes') || [];
        for (let i = 0; i < kids.length && len < cap; i++) {
          walk(kids[i], depth + 1);
        }
      } else if (nt === 11) {
        const kids = domGet(node, 'childNodes') || [];
        for (let i = 0; i < kids.length && len < cap; i++) {
          walk(kids[i], depth + 1);
        }
      }
    }

    walk(el, 0);
    return cleanText(chunks.join(' '));
  }

  const INTERACTIVE_ROLES = new Set([
    'button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'listbox',
    'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'searchbox',
    'slider', 'spinbutton', 'switch', 'tab', 'treeitem',
  ]);

  const CONTEXT_ROLES = new Set([
    'heading', 'img', 'image', 'cell', 'gridcell', 'columnheader', 'rowheader', 'caption', 'figure',
  ]);

  const NAME_FROM_CONTENT_ROLES = new Set([
    'button', 'link', 'heading', 'cell', 'gridcell', 'columnheader', 'rowheader',
    'option', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'checkbox',
    'radio', 'switch', 'treeitem', 'tooltip',
  ]);

  const NATIVE_INTERACTIVE_TAGS = new Set([
    'a', 'button', 'input', 'select', 'textarea', 'details', 'summary',
  ]);

  // 14 Healenium volatile attributes + runtime event/framework noise
  const VOLATILE_ATTRS = new Set([
    'style', 'onchange', 'onkeypress', 'onsubmit', 'onreset', 'onclick',
    'onfocus', 'onload', 'media', 'height', 'width', 'formenctype',
    'formnovalidate', 'class', 'id', 'value', 'checked', 'selected',
    'aria-activedescendant', 'data-reactid', 'data-reactroot',
  ]);

  const TRANSIENT_CLASSES = new Set([
    'active', 'selected', 'focus', 'focused', 'hover', 'hovered', 'open', 'opened',
    'closed', 'disabled', 'checked', 'unchecked', 'loading', 'hidden', 'visible',
    'show', 'showing', 'enter', 'leave', 'entering', 'leaving', 'current', 'pressed',
  ]);

  // ── Optional Site DOM Hints (opt-in via window.__gps.configure(domHints)) ─
  // Default state is strictly pure W3C HTML/ARIA + vendor-free semantic terms.
  function createEmptyDomHints() {
    return {
      overlay_containers: [],
      aria_hidden_visible_wrappers: [],
      disabled_classes: [],
      feedback_classes: [],
      hash_class_prefixes: [],
    };
  }

  function normalizeHintArray(arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    const seen = new Set();
    for (let i = 0; i < arr.length; i++) {
      const s = typeof arr[i] === 'string' ? arr[i].trim() : '';
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  }

  let domHintsConfig = createEmptyDomHints();
  let overlayHintTokens = [];
  let ariaHiddenWrapperSet = new Set();
  let disabledClassSet = new Set();
  let feedbackHintTokens = [];
  let hashClassPrefixes = [];

  function resetDomHints() {
    domHintsConfig = createEmptyDomHints();
    overlayHintTokens = [];
    ariaHiddenWrapperSet = new Set();
    disabledClassSet = new Set();
    feedbackHintTokens = [];
    hashClassPrefixes = [];
  }

  function cloneDomHints() {
    return {
      overlay_containers: domHintsConfig.overlay_containers.slice(),
      aria_hidden_visible_wrappers: domHintsConfig.aria_hidden_visible_wrappers.slice(),
      disabled_classes: domHintsConfig.disabled_classes.slice(),
      feedback_classes: domHintsConfig.feedback_classes.slice(),
      hash_class_prefixes: domHintsConfig.hash_class_prefixes.slice(),
    };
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
      overlayHintTokens = domHintsConfig.overlay_containers.map((s) => s.toLowerCase());
      ariaHiddenWrapperSet = new Set(domHintsConfig.aria_hidden_visible_wrappers);
      disabledClassSet = new Set(domHintsConfig.disabled_classes);
      feedbackHintTokens = domHintsConfig.feedback_classes.map((s) => s.toLowerCase());
      hashClassPrefixes = domHintsConfig.hash_class_prefixes.map((s) => s.toLowerCase());
    }
    return { ok: true, dom_hints: cloneDomHints() };
  }

  function matchesConfiguredPrefix(lowerToken, list) {
    for (let i = 0; i < list.length; i++) {
      const hint = list[i];
      if (!hint) continue;
      if (lowerToken === hint) return true;
      if ((hint.endsWith('-') || hint.endsWith('_')) && lowerToken.startsWith(hint)) return true;
      if (lowerToken.startsWith(hint + '-') || lowerToken.startsWith(hint + '_')) return true;
    }
    return false;
  }

  function isHashClass(cls) {
    if (!cls || cls.length > 64) return true;
    if (/^css-[a-z0-9]{4,}$/i.test(cls)) return true;
    if (/^sc-[a-zA-Z]{5,}$/.test(cls)) return true;
    if (/^jsx-\d{5,}$/.test(cls)) return true;
    if (/^_[a-zA-Z0-9]{6,}$/.test(cls)) return true;
    if (/__[a-zA-Z0-9_-]+___[a-zA-Z0-9]{4,}$/.test(cls)) return true;
    if (/^[a-zA-Z][a-zA-Z0-9_-]*[-_][0-9a-f]{6,}$/i.test(cls)) return true;
    if (hashClassPrefixes.length > 0) {
      const lower = cls.toLowerCase();
      for (let i = 0; i < hashClassPrefixes.length; i++) {
        const prefix = hashClassPrefixes[i];
        if (lower.startsWith(prefix) && /^[a-z0-9]{5,}$/i.test(cls.slice(prefix.length))) {
          return true;
        }
      }
    }
    // Detect CSS-module suffix like btn_3x9K2a or card-9aB2cD (must contain BOTH digits and letters in suffix >= 5)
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
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return true;
    if (/^:r[0-9a-z]+:$/i.test(id)) return true; // React useId()
    if (hashClassPrefixes.length > 0) {
      const lower = id.toLowerCase();
      for (let i = 0; i < hashClassPrefixes.length; i++) {
        const prefix = hashClassPrefixes[i];
        if (lower.startsWith(prefix) && /^[a-z0-9_-]*\d{2,}$/i.test(id.slice(prefix.length))) {
          return true;
        }
      }
    }
    if (/^[a-zA-Z_-]*\d{5,}$/.test(id)) return true;
    if (isHashClass(id)) return true;
    return false;
  }

  function extractSemanticClasses(el) {
    const raw = getAttr(el, 'class') || '';
    if (!raw.trim()) return [];
    const out = [];
    const seen = new Set();
    const parts = raw.trim().split(/\s+/);
    for (let i = 0; i < parts.length; i++) {
      const c = parts[i];
      if (!c) continue;
      const lower = c.toLowerCase();
      if (TRANSIENT_CLASSES.has(lower)) continue;
      if (/^(is|has|state)-/i.test(lower)) continue;
      if (isHashClass(c)) continue;
      if (!seen.has(c)) {
        seen.add(c);
        out.push(c);
      }
    }
    return out;
  }

  // ── 3. Multi-Root Traversal & Exact Iframe Geometry ───────────────────────
  function getComposedParent(el) {
    if (!el) return null;
    const slot = domGet(el, 'assignedSlot');
    if (slot) return slot;
    const pe = domGet(el, 'parentElement');
    if (pe) return pe;
    const pn = domGet(el, 'parentNode');
    if (pn && isShadowRootNode(pn)) return domGet(pn, 'host') || null;
    return null;
  }

  // Map iframe contentDocument -> host <iframe> element (defensive fallback when win.frameElement is unavailable)
  const docToFrameEl = new WeakMap();

  function getComposedChildren(node) {
    if (!node) return [];
    const tag = getTag(node);
    // 1. Open shadowRoot takes precedence over light children (slots project light children)
    const sr = isElementNode(node) ? domGet(node, 'shadowRoot') : null;
    if (sr) {
      return Array.from(domGet(sr, 'childNodes') || []);
    }
    // 2. <slot> flattens assigned nodes (or fallback content if unassigned)
    if (tag === 'slot') {
      try {
        const assigned = domCall(node, 'assignedNodes', { flatten: true });
        if (assigned && assigned.length > 0) return Array.from(assigned);
      } catch (_) {}
      return Array.from(domGet(node, 'childNodes') || []);
    }
    // 3. Same-origin <iframe> / <frame>
    if (tag === 'iframe' || tag === 'frame') {
      try {
        const cdoc = domGet(node, 'contentDocument');
        if (cdoc) {
          docToFrameEl.set(cdoc, node);
          const croot = domGet(cdoc, 'body') || domGet(cdoc, 'documentElement');
          if (croot) return [croot];
        }
      } catch (_) {
        // Cross-origin frame — skip safely
      }
      return [];
    }
    return Array.from(domGet(node, 'childNodes') || []);
  }

  function getElementRectLocal(el, styleCache) {
    const cs = getStyle(el, styleCache);
    if (cs.display === 'contents') {
      try {
        const doc = getOwnerDoc(el);
        const range = domCall(doc, 'createRange');
        range.selectNodeContents(el);
        const r = range.getBoundingClientRect();
        return {
          left: r.left || 0,
          top: r.top || 0,
          right: r.right || (r.left || 0) + (r.width || 0),
          bottom: r.bottom || (r.top || 0) + (r.height || 0),
          width: r.width || 0,
          height: r.height || 0,
        };
      } catch (_) {}
    }
    const r = domCall(el, 'getBoundingClientRect') || { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    const left = typeof r.left === 'number' ? r.left : (typeof r.x === 'number' ? r.x : 0);
    const top = typeof r.top === 'number' ? r.top : (typeof r.y === 'number' ? r.y : 0);
    const width = typeof r.width === 'number' ? r.width : 0;
    const height = typeof r.height === 'number' ? r.height : 0;
    return { left, top, right: left + width, bottom: top + height, width, height };
  }

  function getShadowHostDocument(el) {
    let cur = el;
    let guard = 0;
    let hostDoc = null;
    while (cur && guard < 32) {
      guard++;
      let root = null;
      try {
        root = domCall(cur, 'getRootNode');
      } catch (_) {
        root = null;
      }
      if (!root || root === cur) {
        let p = cur;
        let pGuard = 0;
        while (p && pGuard < MAX_DEPTH) {
          pGuard++;
          const pn = domGet(p, 'parentNode');
          if (!pn) {
            root = p;
            break;
          }
          p = pn;
        }
      }
      if (root && isShadowRootNode(root)) {
        const host = domGet(root, 'host');
        if (!host) break;
        hostDoc = getOwnerDoc(host);
        cur = host;
        continue;
      }
      break;
    }
    return hostDoc;
  }

  function getViewportRect(el, styleCache) {
    const local = getElementRectLocal(el, styleCache);
    let left = local.left;
    let top = local.top;
    let width = local.width;
    let height = local.height;
    let cx = left + width / 2;
    let cy = top + height / 2;

    const doc = getOwnerDoc(el);
    let curDoc = doc;
    let ownWin = (curDoc && domGet(curDoc, 'defaultView')) || global;

    // Wujie / micro-frontend compatibility: nodes created by a hidden 0x0 JS-sandbox iframe
    // (e.g. iframe[name="content"]) but mounted into a host document's ShadowRoot
    // (e.g. <wujie-app>.shadowRoot) still report ownerDocument === sandboxIframe.contentDocument.
    // Their getBoundingClientRect() is already in the shadow host document's viewport coordinates;
    // skip clipping against the 0x0 sandbox iframe so visible shadow nodes are not marked inView=false.
    const shadowHostDoc = getShadowHostDocument(el);
    if (shadowHostDoc && shadowHostDoc !== doc) {
      let ownFe = null;
      try {
        ownFe = (ownWin && ownWin.frameElement) || (curDoc ? docToFrameEl.get(curDoc) : null) || null;
      } catch (_) {
        ownFe = (curDoc ? docToFrameEl.get(curDoc) : null) || null;
      }
      if (ownFe) {
        const ownFrameRect = getElementRectLocal(ownFe, styleCache);
        if (ownFrameRect.width === 0 && ownFrameRect.height === 0) {
          curDoc = shadowHostDoc;
          ownWin = (curDoc && domGet(curDoc, 'defaultView')) || global;
        }
      }
    }

    const ownW = ownWin.innerWidth || 1280;
    const ownH = ownWin.innerHeight || 800;
    let inView = cx >= 0 && cy >= 0 && cx < ownW && cy < ownH;
    const frames = [];

    let win = ownWin;
    let guard = 0;
    while ((win || curDoc) && guard < 16) {
      guard++;
      let fe = null;
      try {
        fe = (win && win.frameElement) || (curDoc ? docToFrameEl.get(curDoc) : null) || null;
      } catch (_) {
        fe = (curDoc ? docToFrameEl.get(curDoc) : null) || null;
      }
      if (!fe) break;
      const frameRect = getElementRectLocal(fe, styleCache);
      const ownerWin = getOwnerWin(fe) || win.parent || global;
      const fStyle = getStyle(fe, styleCache);
      const offsetW = domGet(fe, 'offsetWidth') || 0;
      const offsetH = domGet(fe, 'offsetHeight') || 0;
      const scaleX = offsetW > 0 ? frameRect.width / offsetW : 1;
      const scaleY = offsetH > 0 ? frameRect.height / offsetH : 1;
      const borderLeft = parseFloat(fStyle.borderLeftWidth) || 0;
      const borderTop = parseFloat(fStyle.borderTopWidth) || 0;
      const borderRight = parseFloat(fStyle.borderRightWidth) || 0;
      const borderBottom = parseFloat(fStyle.borderBottomWidth) || 0;
      const padLeft = parseFloat(fStyle.paddingLeft) || 0;
      const padTop = parseFloat(fStyle.paddingTop) || 0;
      const padRight = parseFloat(fStyle.paddingRight) || 0;
      const padBottom = parseFloat(fStyle.paddingBottom) || 0;

      const contentLeft = frameRect.left + (borderLeft + padLeft) * scaleX;
      const contentTop = frameRect.top + (borderTop + padTop) * scaleY;

      const clientW = domGet(fe, 'clientWidth') || 0;
      const clientH = domGet(fe, 'clientHeight') || 0;
      const contentWidth =
        clientW > 0
          ? Math.max(0, clientW - padLeft - padRight)
          : Math.max(0, (scaleX ? frameRect.width / scaleX : frameRect.width) - borderLeft - borderRight - padLeft - padRight);
      const contentHeight =
        clientH > 0
          ? Math.max(0, clientH - padTop - padBottom)
          : Math.max(0, (scaleY ? frameRect.height / scaleY : frameRect.height) - borderTop - borderBottom - padTop - padBottom);

      const renderedWidth = contentWidth * scaleX;
      const renderedHeight = contentHeight * scaleY;

      const vw = win.innerWidth || contentWidth || 1;
      const vh = win.innerHeight || contentHeight || 1;
      const rx = renderedWidth > 0 && vw > 0 ? renderedWidth / vw : scaleX;
      const ry = renderedHeight > 0 && vh > 0 ? renderedHeight / vh : scaleY;

      left = contentLeft + left * rx;
      top = contentTop + top * ry;
      width = width * rx;
      height = height * ry;
      cx = contentLeft + cx * rx;
      cy = contentTop + cy * ry;

      const parentWin = win.parent || ownerWin;
      const pw = parentWin.innerWidth || 1280;
      const ph = parentWin.innerHeight || 800;
      inView =
        inView &&
        renderedWidth > 0 &&
        renderedHeight > 0 &&
        cx >= contentLeft &&
        cx < contentLeft + renderedWidth &&
        cy >= contentTop &&
        cy < contentTop + renderedHeight &&
        cx >= 0 &&
        cy >= 0 &&
        cx < pw &&
        cy < ph;

      frames.push(fe);
      const nextDoc = getOwnerDoc(fe);
      if (parentWin === win && nextDoc === curDoc) break;
      win = parentWin;
      curDoc = nextDoc;
    }

    return {
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height,
      x: cx,
      y: cy,
      inView,
      frames,
      hasBox: local.width > 0 || local.height > 0,
    };
  }

  // Pure W3C/semantic overlay container matcher used for self-healing cross-layer guards
  // (excludes trigger/reference/close/button/icon tokens so in-page triggers aren't misclassified).
  // Vendor-specific UI library classes are strictly opt-in via configure({ overlay_containers }).
  const OVERLAY_NON_CONTAINER_SUFFIX_RE =
    /[-_]+(?:trigger|reference(?:-wrapper)?|close|btn|button|icon|arrow|link|toggle|anchor|open)$/i;
  const OVERLAY_CONTAINER_CLASS_RE =
    /^(?!.*[-_]+(?:trigger|reference(?:-wrapper)?|close|btn|button|icon|arrow|link|toggle|anchor|open)$)(?:modal-dialog|popover)$/i;
  const OVERLAY_TAG_RE = /(?:^dialog$|-(?:popover|dialog|modal)(?:-|$))/i;
  const OVERLAY_ROLES = new Set(['dialog', 'alertdialog', 'menu', 'listbox']);

  function isOverlayContainerToken(token) {
    if (typeof token !== 'string' || !token) return false;
    if (OVERLAY_NON_CONTAINER_SUFFIX_RE.test(token)) return false;
    if (OVERLAY_CONTAINER_CLASS_RE.test(token)) return true;
    if (overlayHintTokens.length > 0 && matchesConfiguredPrefix(token.toLowerCase(), overlayHintTokens)) {
      return true;
    }
    return false;
  }

  function hasOverlayClass(clsOrTokens) {
    if (Array.isArray(clsOrTokens)) {
      for (let i = 0; i < clsOrTokens.length; i++) {
        if (isOverlayContainerToken(clsOrTokens[i])) return true;
      }
      return false;
    }
    if (typeof clsOrTokens !== 'string' || !clsOrTokens.trim()) return false;
    const parts = clsOrTokens.trim().split(/\s+/);
    for (let i = 0; i < parts.length; i++) {
      if (isOverlayContainerToken(parts[i])) return true;
    }
    return false;
  }

  function isOverlayAncestorEntry(a) {
    if (!a || typeof a !== 'object') return false;
    if (a.role && OVERLAY_ROLES.has(a.role)) return true;
    if (a.tag && OVERLAY_TAG_RE.test(a.tag)) return true;
    if (Array.isArray(a.semanticClasses) && hasOverlayClass(a.semanticClasses)) return true;
    return false;
  }

  function hasOverlayAncestor(ancSig) {
    if (!Array.isArray(ancSig) || !ancSig.length) return false;
    for (let i = 0; i < ancSig.length; i++) {
      if (isOverlayAncestorEntry(ancSig[i])) return true;
    }
    return false;
  }

  function isElementInert(cur) {
    return Boolean(domGet(cur, 'inert') || getAttr(cur, 'inert') !== null);
  }

  function isVisibleAriaHiddenOverlayAncestor(cur, styleCache) {
    // Pure W3C default: aria-hidden="true" hides ancestors unless explicitly exempted via
    // configure({ aria_hidden_visible_wrappers: [...] }) for exact class tokens.
    if (!ariaHiddenWrapperSet.size) return false;
    if (!cur || !isElementNode(cur)) return false;
    if (isElementInert(cur)) return false;
    const cls = typeof domGet(cur, 'className') === 'string' ? domGet(cur, 'className') : getAttr(cur, 'class') || '';
    if (!cls || !cls.trim()) return false;
    const tokens = cls.trim().split(/\s+/);
    let matched = false;
    for (let i = 0; i < tokens.length; i++) {
      if (ariaHiddenWrapperSet.has(tokens[i])) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      return false;
    }
    const cs = getStyle(cur, styleCache);
    if (
      cs.display === 'none' ||
      cs.visibility === 'hidden' ||
      cs.visibility === 'collapse' ||
      cs.opacity === '0' ||
      Number.parseFloat(cs.opacity) === 0
    ) {
      return false;
    }
    const rect = getElementRectLocal(cur, styleCache);
    if (rect.width > 0 && rect.height > 0) return true;
    const doc = getOwnerDoc(cur);
    const body = doc ? domGet(doc, 'body') || domGet(doc, 'documentElement') : null;
    if (body) {
      const br = domCall(body, 'getBoundingClientRect');
      if (br && br.width === 0 && br.height === 0) {
        return cs.width !== '0px' && cs.height !== '0px';
      }
    }
    return false;
  }

  function hasHiddenAncestor(el, styleCache) {
    let cur = el;
    let guard = 0;
    while (cur && guard < MAX_DEPTH) {
      guard++;
      if (isElementNode(cur)) {
        if (domGet(cur, 'hidden') || isElementInert(cur)) return true;
        if (getAttr(cur, 'aria-hidden') === 'true') {
          // Optional site-configured exemption for UI frameworks that leave aria-hidden="true"
          // on active, visually rendered overlay wrappers (configured via dom_hints).
          if (cur === el || !isVisibleAriaHiddenOverlayAncestor(cur, styleCache)) {
            return true;
          }
        }
        const cs = getStyle(cur, styleCache);
        if (cs.display === 'none') return true;
      }
      cur = getComposedParent(cur);
    }
    return false;
  }

  function isElementVisible(el, styleCache, opts) {
    if (!isElementNode(el)) return false;
    if (domGet(el, 'isConnected') === false) return false;
    if (hasHiddenAncestor(el, styleCache)) return false;
    const cs = getStyle(el, styleCache);
    if (cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    if (opts && opts.ignoreZeroRect) return true;
    const rect = getElementRectLocal(el, styleCache);
    if (rect.width > 0 && rect.height > 0) return true;
    // Detect layout-less headless DOM (e.g. happy-dom without CSS layout engine):
    // if neither documentElement nor body has a non-zero rect, fall back to CSS visibility only.
    const doc = getOwnerDoc(el);
    const body = doc ? (domGet(doc, 'body') || domGet(doc, 'documentElement')) : null;
    if (body) {
      const br = domCall(body, 'getBoundingClientRect');
      if (br && br.width === 0 && br.height === 0) {
        // Explicit inline 0px check still respected
        if (cs.width === '0px' || cs.height === '0px') return false;
        return true;
      }
    }
    return false;
  }

  // Collect all elements in composed order across a root (document, shadowRoot, or element)
  function collectComposedElements(startRoot, opts) {
    const out = [];
    const seen = new Set();
    const includeFrames = !opts || opts.includeFrames !== false;
    const start =
      startRoot ||
      (global.document ? domGet(global.document, 'body') || domGet(global.document, 'documentElement') : null);
    if (!start) return out;

    function visit(node, depth, inShadow, frameDepth) {
      if (!node || depth > MAX_DEPTH || out.length >= MAX_NODES) return;
      const nt = domGet(node, 'nodeType');
      if (nt === 1) {
        if (seen.has(node)) return;
        if (getAttr(node, 'data-gps-overlay') === '1') return;
        const tag = getTag(node);
        if (SKIP_TAGS.has(tag)) return;
        seen.add(node);
        out.push({ el: node, inShadow, frameDepth });
        if (tag === 'select') return; // options are exposed via compoundInfoOf(el)
        if ((tag === 'iframe' || tag === 'frame') && !includeFrames) return;
        const children = getComposedChildren(node);
        const nextShadow = inShadow || Boolean(domGet(node, 'shadowRoot'));
        const nextFrame = tag === 'iframe' || tag === 'frame' ? frameDepth + 1 : frameDepth;
        for (let i = 0; i < children.length; i++) {
          visit(children[i], depth + 1, nextShadow, nextFrame);
        }
      } else if (nt === 9 || nt === 11) {
        const nextShadow = inShadow || isShadowRootNode(node);
        const rootTarget = nt === 9 ? domGet(node, 'body') || domGet(node, 'documentElement') : node;
        if (!rootTarget) return;
        if (nt === 9 && isElementNode(rootTarget)) {
          visit(rootTarget, depth + 1, nextShadow, frameDepth);
        } else {
          const children = Array.from(domGet(rootTarget, 'childNodes') || []);
          for (let i = 0; i < children.length; i++) {
            visit(children[i], depth + 1, nextShadow, frameDepth);
          }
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
        if (sr && !visitedRoots.has(sr)) {
          visitedRoots.add(sr);
          rootsToSearch.push(sr);
        }
        const tag = getTag(el);
        if (tag === 'iframe' || tag === 'frame') {
          try {
            const cdoc = domGet(el, 'contentDocument');
            if (cdoc && !visitedRoots.has(cdoc)) {
              visitedRoots.add(cdoc);
              rootsToSearch.push(cdoc);
            }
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
            if (!seen.has(matches[j])) {
              seen.add(matches[j]);
              found.push(matches[j]);
            }
          }
        }
      } catch (_) {}
    }
    return found;
  }

  function resolveRoots(rootHint) {
    const doc = global.document;
    if (!doc) return [];
    if (!rootHint || typeof rootHint !== 'string' || !rootHint.trim()) {
      return [doc];
    }
    const steps = rootHint
      .split('>>')
      .map((s) => s.trim())
      .filter(Boolean);
    let currentRoots = [doc];

    for (let s = 0; s < steps.length; s++) {
      const step = steps[s];
      const nextRoots = [];
      const seen = new Set();
      let kind = 'css';
      let selector = step;
      if (step.startsWith('shadow:')) {
        kind = 'shadow';
        selector = step.slice('shadow:'.length).trim();
      } else if (step.startsWith('iframe:')) {
        kind = 'iframe';
        selector = step.slice('iframe:'.length).trim();
      }

      for (let r = 0; r < currentRoots.length; r++) {
        const hosts = queryAllInRoot(currentRoots[r], selector);
        for (let h = 0; h < hosts.length; h++) {
          const host = hosts[h];
          let targetRoot = host;
          if (kind === 'shadow') {
            targetRoot = domGet(host, 'shadowRoot');
          } else if (kind === 'iframe') {
            try {
              targetRoot = domGet(host, 'contentDocument');
              if (targetRoot) docToFrameEl.set(targetRoot, host);
            } catch (_) {
              targetRoot = null;
            }
          }
          if (targetRoot && !seen.has(targetRoot)) {
            seen.add(targetRoot);
            nextRoots.push(targetRoot);
          }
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
    try {
      inp = domCall(el, 'querySelector', 'input[type="radio"], input[type="checkbox"]');
    } catch (_) {
      return null;
    }
    if (!inp) return null;
    const cs = getStyle(inp, styleCache);
    // Strictly display:none / visibility:hidden / [hidden], NOT opacity:0 or sr-only
    const isHidden = cs.display === 'none' || cs.visibility === 'hidden' || Boolean(domGet(inp, 'hidden'));
    if (!isHidden) return null;
    // Never promote a multi-control layout wrapper just because one hidden radio/checkbox lives deep inside it
    if (tag !== 'label') {
      try {
        const desc = domCall(el, 'querySelectorAll', INTERACTIVE_DESCENDANT_SELECTOR);
        if (desc && desc.length > 1) return null;
      } catch (_) {}
    }
    const type = (getAttr(inp, 'type') || '').toLowerCase();
    return {
      input: inp,
      role: type === 'radio' ? 'radio' : 'checkbox',
      checked: domGet(inp, 'indeterminate') ? 'mixed' : Boolean(domGet(inp, 'checked')),
    };
  }

  const TAB_LIKE_CLASS_TOKEN_RE = /(?:^|[-_])(?:tab|tab-item|tab__nav|tabs-tab|tabs__item)(?:$|[-_])/i;
  const TAB_CONTAINER_SUFFIX_RE = /(?:list|bar|content|panel|pane|wrap|wrapper|container|group|box|header|body|footer)$/i;

  function hasInteractiveEventHint(el) {
    if (
      hasAttr(el, 'onclick') ||
      hasAttr(el, 'onmousedown') ||
      hasAttr(el, 'onpointerdown') ||
      hasAttr(el, 'aria-selected') ||
      hasAttr(el, 'aria-controls') ||
      hasAttr(el, 'aria-expanded') ||
      hasAttr(el, 'aria-haspopup') ||
      hasAttr(el, 'data-action') ||
      domGet(el, 'onclick') != null ||
      domGet(el, 'onmousedown') != null ||
      domGet(el, 'onpointerdown') != null
    ) {
      return true;
    }
    try {
      const vei = el._vei;
      if (vei && typeof vei === 'object' && (vei.onClick || vei.onMousedown || vei.onPointerdown)) {
        return true;
      }
      const ownKeys = Object.keys(el);
      for (let i = 0; i < ownKeys.length; i++) {
        const k = ownKeys[i];
        if (k.startsWith('__reactProps$')) {
          const props = el[k];
          if (props && (typeof props.onClick === 'function' || typeof props.onMouseDown === 'function' || typeof props.onPointerDown === 'function')) {
            return true;
          }
        }
      }
    } catch (_) {}
    return false;
  }

  function isTabLikeElement(el) {
    if (hasAttr(el, 'aria-selected')) return true;
    const cls = (typeof domGet(el, 'className') === 'string' ? domGet(el, 'className') : getAttr(el, 'class') || '').trim();
    if (!cls) return false;
    const tokens = cls.split(/\s+/);
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok || TAB_CONTAINER_SUFFIX_RE.test(tok)) continue;
      if (TAB_LIKE_CLASS_TOKEN_RE.test(tok)) return true;
    }
    return false;
  }

  function isCustomClickable(el, styleCache, explicitOrImplicitRole) {
    const tag = getTag(el);
    if (NATIVE_INTERACTIVE_TAGS.has(tag) && explicitOrImplicitRole && explicitOrImplicitRole !== 'generic') {
      return null;
    }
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

    // Never heuristically promote semantic layout landmarks/containers to clickable buttons
    if (LAYOUT_CONTAINER_TAGS.has(tag) && !isEditable) {
      return null;
    }

    // Hidden radio/checkbox inside a <label> is always promoted even without inline cursor:pointer
    const hiddenInput = tag === 'label' || hasCursorPointer || hasOnClick ? getHiddenRadioCheckbox(el, styleCache) : null;

    if (!hasCursorPointer && !hasOnClick && !hasEventHint && !hasTabIndex && !isEditable && !hiddenInput && !tabLikeRaw) {
      return null;
    }

    // Guard against giant SPA wrapper <div>s with cursor:pointer / tabindex / onclick swallowing whole-page text
    let descCount = 0;
    if (!isEditable && tag !== 'label') {
      try {
        const desc = domCall(el, 'querySelectorAll', INTERACTIVE_DESCENDANT_SELECTOR);
        descCount = desc ? desc.length : 0;
      } catch (_) {}
      if (descCount >= 2) return null;
      const textLen = safeTextContent(el, 300).length;
      if (descCount === 1 && textLen > 160) return null;
      if (descCount === 0 && !hasOnClick && !hasTabIndex && !hiddenInput && textLen > 260) {
        return null;
      }
      // Tab-like promotion without explicit click/cursor requires compact non-empty label text
      if (tabLikeRaw && !hasCursorPointer && !hasOnClick && !hasEventHint && !hasTabIndex && (textLen === 0 || textLen > 60)) {
        return null;
      }
    }

    // Composed-parent cursor:pointer inheritance deduplication
    if (hasCursorPointer && !hasOnClick && !hasEventHint && !hasTabIndex && !isEditable && !hiddenInput && !tabLikeRaw) {
      const parent = getComposedParent(el);
      if (parent && isElementNode(parent) && getStyle(parent, styleCache).cursor === 'pointer') {
        return null;
      }
    }

    const isTabLike = Boolean(tabLikeRaw && !isEditable && !hiddenInput && descCount <= 1);

    return {
      hasCursorPointer,
      hasOnClick,
      hasEventHint,
      hasTabIndex,
      isTabLike,
      isEditable,
      hiddenInput,
    };
  }

  function computeRole(el, styleCache) {
    const explicitRaw = (getAttr(el, 'role') || '').trim().toLowerCase();
    if (explicitRaw) {
      const tok = explicitRaw.split(/\s+/)[0];
      if (tok === 'none' || tok === 'presentation') return 'generic';
      return tok;
    }
    const tag = getTag(el);
    if (tag === 'a') {
      if (hasAttr(el, 'href')) return 'link';
      const customA = isCustomClickable(el, styleCache, 'generic');
      if (customA) return customA.isTabLike ? 'tab' : 'button';
      return 'generic';
    }
    if (tag === 'button') return 'button';
    if (tag === 'summary') return 'button';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'select') {
      const mult = hasAttr(el, 'multiple');
      const sz = parseInt(getAttr(el, 'size') || '1', 10);
      return mult || sz > 1 ? 'listbox' : 'combobox';
    }
    if (tag === 'option') return 'option';
    if (tag === 'input') {
      const t = (getAttr(el, 'type') || 'text').toLowerCase();
      if (t === 'hidden') return 'hidden';
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'button' || t === 'submit' || t === 'reset' || t === 'image') return 'button';
      if (t === 'range') return 'slider';
      if (t === 'number') return 'spinbutton';
      if (t === 'search') return 'searchbox';
      return 'textbox';
    }
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'img') return 'img';
    if (tag === 'table') return 'table';
    if (tag === 'tr') return 'row';
    if (tag === 'td') return 'cell';
    if (tag === 'th') return getAttr(el, 'scope') === 'row' ? 'rowheader' : 'columnheader';
    if (tag === 'caption') return 'caption';
    if (tag === 'figure') return 'figure';
    if (tag === 'dialog') return 'dialog';
    if (tag === 'nav') return 'navigation';
    if (tag === 'main') return 'main';
    if (tag === 'form') return 'form';
    if (tag === 'ul' || tag === 'ol') return 'list';
    if (tag === 'li') {
      const customLi = isCustomClickable(el, styleCache, 'listitem');
      if (customLi) {
        if (customLi.hiddenInput) return customLi.hiddenInput.role;
        return customLi.isTabLike ? 'tab' : 'button';
      }
      return 'listitem';
    }

    const ce = getAttr(el, 'contenteditable');
    if (ce === '' || (ce && ce.toLowerCase() === 'true')) return 'textbox';

    const hidden = getHiddenRadioCheckbox(el, styleCache);
    if (hidden) return hidden.role;

    const custom = isCustomClickable(el, styleCache, 'generic');
    if (custom) {
      if (custom.isEditable) return 'textbox';
      if (custom.hiddenInput) return custom.hiddenInput.role;
      if (custom.isTabLike) return 'tab';
      return 'button';
    }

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
    if (doc && typeof doc.getElementById === 'function') {
      return domCall(doc, 'getElementById', id);
    }
    return null;
  }

  function computeAccessibleName(el, role, styleCache, visitedIds) {
    if (!el) return '';
    const seen = visitedIds || new Set();
    if (seen.has(el)) return '';
    seen.add(el);

    // 1. aria-labelledby (shadow-root first, then document)
    const labelledBy = getAttr(el, 'aria-labelledby');
    if (labelledBy) {
      const parts = labelledBy.trim().split(/\s+/);
      const texts = [];
      for (let i = 0; i < parts.length; i++) {
        const refEl = lookupByIdInRoot(el, parts[i]);
        if (refEl) {
          const t = cleanText(domGet(refEl, 'textContent') || '');
          if (t) texts.push(t);
        }
      }
      if (texts.length) return texts.join(' ');
    }

    // 2. aria-label
    const ariaLabel = cleanText(getAttr(el, 'aria-label') || '');
    if (ariaLabel) return ariaLabel;

    const tag = getTag(el);
    // 3. Native button/submit/reset input value
    if (tag === 'input') {
      const t = (getAttr(el, 'type') || 'text').toLowerCase();
      if (t === 'button' || t === 'submit' || t === 'reset') {
        const v = cleanText(domGet(el, 'value') || getAttr(el, 'value') || '');
        if (v) return v;
      }
    }

    // 4. alt (img / input[type=image])
    if (tag === 'img' || tag === 'area' || (tag === 'input' && (getAttr(el, 'type') || '').toLowerCase() === 'image')) {
      const alt = cleanText(getAttr(el, 'alt') || '');
      if (alt) return alt;
    }

    // 5. Associated <label> (el.labels, label[for=id], enclosing <label>)
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const labels = domGet(el, 'labels');
      if (labels && labels.length) {
        const lt = Array.from(labels)
          .map((l) => cleanText(domGet(l, 'textContent') || ''))
          .filter(Boolean)
          .join(' ');
        if (lt) return lt;
      }
      const id = getAttr(el, 'id');
      if (id) {
        const root = domCall(el, 'getRootNode') || getOwnerDoc(el);
        try {
          const lbl = domCall(root, 'querySelector', 'label[for="' + id.replace(/"/g, '\\"') + '"]');
          if (lbl) {
            const lt = cleanText(domGet(lbl, 'textContent') || '');
            if (lt) return lt;
          }
        } catch (_) {}
      }
      const encLabel = domCall(el, 'closest', 'label');
      if (encLabel) {
        const lt = cleanText(domGet(encLabel, 'textContent') || '');
        if (lt) return lt;
      }
    }

    // 6. <fieldset><legend>, <table><caption>, <figure><figcaption>
    if (tag === 'fieldset' || tag === 'table' || tag === 'figure') {
      const childTag = tag === 'fieldset' ? 'legend' : tag === 'table' ? 'caption' : 'figcaption';
      try {
        const c = domCall(el, 'querySelector', childTag);
        if (c) {
          const ct = cleanText(domGet(c, 'textContent') || '');
          if (ct) return ct;
        }
      } catch (_) {}
    }

    // 7. <svg><title>
    try {
      const svgTitle = domCall(el, 'querySelector', 'svg title');
      if (svgTitle) {
        const st = cleanText(domGet(svgTitle, 'textContent') || '');
        if (st) return st;
      }
    } catch (_) {}

    // 8. Name from content (skipping <script>/<style>/<noscript>/<template> source code)
    if (NAME_FROM_CONTENT_ROLES.has(role) || tag === 'label') {
      const tc = safeTextContent(el, 256);
      if (tc) return tc;
    }

    // 9. placeholder & title
    const ph = cleanText(getAttr(el, 'placeholder') || '');
    if (ph) return ph;
    const title = cleanText(getAttr(el, 'title') || '');
    if (title) return title;

    return '';
  }

  function isPasswordInput(el) {
    if (getTag(el) !== 'input') return false;
    const type = (getAttr(el, 'type') || 'text').toLowerCase();
    if (type === 'password') return true;
    const ac = (getAttr(el, 'autocomplete') || '').toLowerCase();
    return /\b(current-password|new-password)\b/.test(ac);
  }

  function computeValue(el, role) {
    const tag = getTag(el);
    if (isPasswordInput(el)) {
      return '••••••••';
    }
    if (tag === 'select') {
      const opts = domGet(el, 'selectedOptions');
      if (opts && opts.length) {
        return cleanText(domGet(opts[0], 'text') || domGet(opts[0], 'label') || '');
      }
      const v = domGet(el, 'value');
      return v != null ? String(v) : null;
    }
    if (tag === 'input' || tag === 'textarea') {
      const t = (getAttr(el, 'type') || 'text').toLowerCase();
      if (t === 'checkbox' || t === 'radio' || t === 'button' || t === 'submit' || t === 'reset') {
        return null;
      }
      const v = domGet(el, 'value');
      return v != null && String(v) !== '' ? String(v) : null;
    }
    const ce = getAttr(el, 'contenteditable');
    if (ce === '' || (ce && ce.toLowerCase() === 'true')) {
      const tc = cleanText(domGet(el, 'textContent') || '');
      return tc || null;
    }
    if (role === 'slider' || role === 'spinbutton') {
      return getAttr(el, 'aria-valuenow') || null;
    }
    return null;
  }

  function compoundInfoOf(el) {
    if (!el || !isElementNode(el)) return null;
    const tag = getTag(el);
    if (tag === 'input') {
      const type = (getAttr(el, 'type') || 'text').toLowerCase();
      const FORMATS = {
        date: 'YYYY-MM-DD',
        time: 'HH:MM',
        'datetime-local': 'YYYY-MM-DDTHH:MM',
        month: 'YYYY-MM',
        week: 'YYYY-W##',
      };
      if (FORMATS[type]) {
        const info = {
          control: type,
          format: FORMATS[type],
          current: domGet(el, 'value') == null ? '' : String(domGet(el, 'value')),
        };
        const min = getAttr(el, 'min');
        if (min) info.min = min;
        const max = getAttr(el, 'max');
        if (max) info.max = max;
        return info;
      }
      if (type === 'file') {
        const info = {
          control: 'file',
          multiple: Boolean(domGet(el, 'multiple') || hasAttr(el, 'multiple')),
          current: [],
        };
        const accept = getAttr(el, 'accept');
        if (accept) info.accept = accept;
        try {
          const files = domGet(el, 'files');
          if (files && files.length) {
            for (let i = 0; i < files.length; i++) {
              info.current.push(String(files[i].name || '').slice(0, COMPOUND_LABEL_CAP));
            }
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
          const label = cleanText(domGet(o, 'label') || domGet(o, 'text') || domGet(o, 'textContent') || '').slice(
            0,
            COMPOUND_LABEL_CAP
          );
          const value = String(domGet(o, 'value') != null ? domGet(o, 'value') : label);
          const selected = Boolean(domGet(o, 'selected'));
          const disabled = Boolean(domGet(o, 'disabled'));
          if (selected) selectedLabels.push(label || value);
          if (options.length < COMPOUND_SELECT_OPTIONS_CAP) {
            const item = { label, value, selected };
            if (disabled) item.disabled = true;
            options.push(item);
          }
        }
      } catch (_) {}
      return {
        control: 'select',
        multiple,
        current: multiple ? selectedLabels : selectedLabels[0] || '',
        options,
        options_total: total,
      };
    }
    return null;
  }

  // ── 5. HINT_FUNCTION Disambiguation (Empty/Colliding Interactive Controls) ─
  function extractIconSig(el) {
    if (!el) return '';
    const dataIcon = getAttr(el, 'data-icon');
    if (dataIcon) return dataIcon.trim();
    try {
      const svg = getTag(el) === 'svg' ? el : domCall(el, 'querySelector', 'svg');
      if (svg) {
        const sdi = getAttr(svg, 'data-icon') || getAttr(svg, 'aria-label');
        if (sdi) return cleanText(sdi);
        const use = domCall(svg, 'querySelector', 'use');
        if (use) {
          const href = getAttr(use, 'href') || getAttr(use, 'xlink:href') || '';
          if (href) return href.replace(/^#/, '').slice(0, 40);
        }
        const cls = extractSemanticClasses(svg).find((c) => /icon|svg|lucide|fa-/i.test(c));
        if (cls) return cls;
      }
      const iconEl = domCall(el, 'querySelector', '[data-icon], i[class*="icon"], span[class*="icon"]');
      if (iconEl) {
        const di = getAttr(iconEl, 'data-icon');
        if (di) return di.trim();
        const ic = extractSemanticClasses(iconEl).find((c) => /icon/i.test(c));
        if (ic) return ic;
      }
    } catch (_) {}
    return '';
  }

  function extractRowContext(el) {
    let cur = getComposedParent(el);
    let depth = 0;
    while (cur && depth < 6) {
      depth++;
      const tag = getTag(cur);
      const role = (getAttr(cur, 'role') || '').toLowerCase();
      if (
        tag === 'tr' ||
        tag === 'li' ||
        tag === 'article' ||
        role === 'row' ||
        role === 'listitem' ||
        role === 'article' ||
        hasAttr(cur, 'data-row-key') ||
        extractSemanticClasses(cur).some((c) => /(row|item|card|record|entry)/i.test(c))
      ) {
        const txt = cleanText(domGet(cur, 'textContent') || '');
        if (txt) return txt.slice(0, HINT_ROW_SAMPLE_MAX);
      }
      cur = getComposedParent(cur);
    }
    return '';
  }

  function extractHintParts(el) {
    const icon = extractIconSig(el);
    let img = '';
    try {
      const imgEl = getTag(el) === 'img' ? el : domCall(el, 'querySelector', 'img');
      if (imgEl) {
        const alt = cleanText(getAttr(imgEl, 'alt') || '');
        const src = getAttr(imgEl, 'src') || '';
        const stem = src ? src.split('?')[0].split('/').pop() : '';
        img = alt || stem || '';
      }
    } catch (_) {}
    let key = '';
    const testId = getAttr(el, 'data-testid') || getAttr(el, 'data-e2e') || getAttr(el, 'name') || '';
    if (testId) {
      key = testId.trim();
    } else {
      const id = getAttr(el, 'id') || '';
      if (id && !isHashId(id)) key = id;
    }
    const row = extractRowContext(el);
    if (!icon && !img && !key && !row) return null;
    return { icon, img, key, row };
  }

  function clipStr(s, max) {
    const arr = Array.from(String(s || ''));
    return arr.length <= max ? String(s || '') : arr.slice(0, max).join('');
  }

  function formatHintDisplay(parts, rowOverride) {
    const row = rowOverride !== undefined ? rowOverride : parts.row;
    const comps = [];
    if (parts.icon) comps.push(clipStr('icon:' + parts.icon, HINT_COMPONENT_MAX));
    if (parts.img) comps.push(clipStr('img:' + parts.img, HINT_COMPONENT_MAX));
    if (parts.key) comps.push(clipStr(parts.key, HINT_COMPONENT_MAX));
    if (row) comps.push(clipStr('in:' + row, HINT_COMPONENT_MAX));
    return comps.length ? comps.join('; ') : '';
  }

  function firstDifferenceIdx(aChars, bChars) {
    const minLen = Math.min(aChars.length, bChars.length);
    for (let i = 0; i < minLen; i++) {
      if (aChars[i] !== bChars[i]) return i;
    }
    return aChars.length !== bChars.length ? minLen : 0;
  }

  function differingWindowStart(chars, diffIdx) {
    let start = Math.max(0, diffIdx - Math.floor(HINT_ROW_WINDOW_MAX / 2));
    if (start > 0 && !/\s/.test(chars[start - 1])) {
      let cand = start;
      while (cand < diffIdx && !/\s/.test(chars[cand])) cand++;
      if (cand < diffIdx) {
        while (cand < diffIdx && /\s/.test(chars[cand])) cand++;
        start = cand;
      }
    }
    const maxStart = Math.max(0, chars.length - HINT_ROW_WINDOW_MAX);
    return Math.min(start, maxStart);
  }

  function rowWindow(chars, start) {
    const s = Math.min(start, chars.length);
    const e = Math.min(s + HINT_ROW_WINDOW_MAX, chars.length);
    return chars.slice(s, e).join('').trim();
  }

  function applyHintDisambiguation(nodes) {
    // Identify controls that need hints: empty name OR colliding (role, name)
    const groups = new Map();
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!INTERACTIVE_ROLES.has(n.role)) continue;
      const k = n.role + '\x00' + (n.name || '');
      let list = groups.get(k);
      if (!list) {
        list = [];
        groups.set(k, list);
      }
      list.push(i);
    }

    const usedHints = new Set();
    for (const [k, idxs] of groups.entries()) {
      const nameEmpty = k.endsWith('\x00');
      if (!nameEmpty && idxs.length < 2) continue;

      const withParts = [];
      for (let i = 0; i < idxs.length; i++) {
        const node = nodes[idxs[i]];
        const parts = extractHintParts(node._el);
        if (parts) {
          node._hintParts = parts;
          withParts.push(idxs[i]);
        }
      }
      if (!withParts.length) continue;

      // Deduplicate rows within the group to find minimal differing windows
      const sampleRows = [];
      const sampleOf = [];
      const rowMap = new Map();
      for (let i = 0; i < withParts.length; i++) {
        const idx = withParts[i];
        const r = nodes[idx]._hintParts.row || '';
        if (rowMap.has(r)) {
          sampleOf.push(rowMap.get(r));
        } else {
          const sid = sampleRows.length;
          sampleRows.push({ row: r, idx });
          rowMap.set(r, sid);
          sampleOf.push(sid);
        }
      }

      const windows = [];
      for (let s = 0; s < sampleRows.length; s++) {
        const cur = sampleRows[s];
        const parts = nodes[cur.idx]._hintParts;
        const chars = Array.from(cur.row);
        if (!chars.length) {
          windows.push('');
          continue;
        }
        const refChars =
          sampleRows.length > 1
            ? Array.from(sampleRows[s === 0 ? 1 : 0].row)
            : [];
        const diffIdx = sampleRows.length > 1 ? firstDifferenceIdx(chars, refChars) : 0;
        const pref = differingWindowStart(chars, diffIdx);
        const lastStart = Math.max(0, chars.length - HINT_ROW_WINDOW_MAX);
        let chosen = null;

        const tryAt = (pos) => {
          const w = rowWindow(chars, pos);
          const disp = formatHintDisplay(parts, w);
          return !usedHints.has(disp) ? w : null;
        };

        chosen = tryAt(pref);
        if (chosen === null) {
          for (let d = 1; d <= MAX_NEIGHBOR_STEPS; d++) {
            if (pref - d >= 0) {
              chosen = tryAt(pref - d);
              if (chosen !== null) break;
            }
            if (pref + d <= lastStart) {
              chosen = tryAt(pref + d);
              if (chosen !== null) break;
            }
          }
        }
        if (chosen === null) {
          // Short deterministic hash suffix fallback
          let h = 2166136261;
          for (let c = 0; c < cur.row.length; c++) {
            h ^= cur.row.charCodeAt(c);
            h = Math.imul(h, 16777619);
          }
          const hex = (h >>> 0).toString(16).padStart(8, '0');
          chosen = clipStr(rowWindow(chars, pref), HINT_ROW_WINDOW_MAX - 10) + '#' + hex;
        }
        usedHints.add(formatHintDisplay(parts, chosen));
        windows.push(chosen);
      }

      for (let i = 0; i < withParts.length; i++) {
        const idx = withParts[i];
        const parts = nodes[idx]._hintParts;
        const disp = formatHintDisplay(parts, windows[sampleOf[i]]);
        if (disp) nodes[idx].hint = disp;
      }
    }
  }

  // ── 6. RefBook + DomEpoch (Zero DOM Mutation) ─────────────────────────────
  let epochCounter = 1;
  let epochId = 'ep_1_' + Date.now();
  let refCounter = 0;
  let elToRef = new WeakMap();
  let refToEl = new Map(); // ref -> WeakRef<Element> (or direct ref fallback if WeakRef absent)
  let lastSnapshotState = null;

  function resetEpoch() {
    epochCounter += 1;
    epochId = 'ep_' + epochCounter + '_' + Date.now();
    refCounter = 0;
    elToRef = new WeakMap();
    refToEl = new Map();
    lastSnapshotState = null;
    return epochId;
  }

  function assignRef(el) {
    if (!el || !isElementNode(el)) return null;
    let existing = elToRef.get(el);
    if (existing) return existing;
    const ref = 'e' + refCounter++;
    elToRef.set(el, ref);
    refToEl.set(ref, typeof WeakRef === 'function' ? new WeakRef(el) : { deref: () => el });
    return ref;
  }

  function resolveRef(ref, expectedEpoch) {
    if (expectedEpoch && expectedEpoch !== epochId) {
      return { el: null, stale: true, reason: 'epoch_mismatch', epochId };
    }
    const key = typeof ref === 'string' && /^@e\d+$/.test(ref) ? ref.slice(1) : ref;
    const wr = refToEl.get(key);
    if (!wr) return { el: null, stale: true, reason: 'unknown_ref', epochId };
    const el = wr.deref();
    if (!el || !domGet(el, 'isConnected')) {
      return { el: null, stale: true, reason: 'detached', epochId };
    }
    return { el, stale: false, epochId };
  }

  // ── 7. Modal Auto-Scoping ─────────────────────────────────────────────────
  function findTopmostModal(root, styleCache) {
    const els = collectComposedElements(root, { includeFrames: false });
    const modals = [];
    for (let i = 0; i < els.length; i++) {
      const el = els[i].el;
      if (!isElementVisible(el, styleCache)) continue;
      const tag = getTag(el);
      const role = (getAttr(el, 'role') || '').toLowerCase();
      let isNativeModal = false;
      if (tag === 'dialog' && (domGet(el, 'open') || hasAttr(el, 'open'))) {
        isNativeModal = true;
        try {
          if (domCall(el, 'matches', ':modal')) isNativeModal = true;
        } catch (_) {}
      }
      const isAriaModal = getAttr(el, 'aria-modal') === 'true' || ((role === 'dialog' || role === 'alertdialog') && getAttr(el, 'aria-modal') === 'true');
      if (isNativeModal || isAriaModal) {
        const cs = getStyle(el, styleCache);
        const z = parseInt(cs.zIndex, 10);
        modals.push({ el, native: isNativeModal, zIndex: Number.isNaN(z) ? 0 : z, order: i });
      }
    }
    if (!modals.length) return null;
    modals.sort((a, b) => {
      if (a.native !== b.native) return a.native ? -1 : 1;
      if (a.zIndex !== b.zIndex) return b.zIndex - a.zIndex;
      return b.order - a.order;
    });
    return modals[0].el;
  }

  // ── 8. Tiered Token-Budget Snapshot, Find & Diff ──────────────────────────
  function renderCompactLine(n) {
    let line = n.ref ? '[' + n.ref + '] ' : '';
    line += n.role;
    if (n.name) line += ' "' + n.name.replace(/"/g, '\\"') + '"';
    if (n.value !== null && n.value !== undefined) {
      line += ' val="' + String(n.value).replace(/"/g, '\\"') + '"';
    }
    if (n.checked !== undefined) line += ' checked=' + String(n.checked);
    if (n.disabled) line += ' disabled';
    if (n.required) line += ' required';
    if (n.href) line += ' href="' + n.href + '"';
    if (n.hint) line += ' (' + n.hint + ')';
    if (n.compound) {
      if (n.compound.control === 'select') {
        line += ' [select:' + n.compound.options_total + ' opts]';
      } else if (n.compound.control === 'file') {
        line += ' [file' + (n.compound.accept ? ':' + n.compound.accept : '') + ']';
      } else {
        line += ' [' + n.compound.control + ':' + n.compound.format + ']';
      }
    }
    if (n.inShadow) line += ' {shadow}';
    if (n.frameDepth > 0) line += ' {iframe:' + n.frameDepth + '}';
    return line;
  }

  function renderIndexedTextLine(n) {
    const refPart = n.ref ? '@' + n.ref + ' ' : '';
    const roleOrTag = n.role && n.role !== 'generic' && n.role !== 'text' ? n.role : (n.tag || 'node');
    const rawLabel = (n.name || n.hint || '').replace(/\s+/g, ' ').trim();
    const label = rawLabel.slice(0, 48).replace(/"/g, '\\"');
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

  function estimateTokens(strOrBytes) {
    const len = typeof strOrBytes === 'number' ? strOrBytes : String(strOrBytes || '').length;
    return Math.ceil(len / 4);
  }

  function budgetTier(node) {
    if (INTERACTIVE_ROLES.has(node.role) || node.isActionable) return 0; // actionable
    if (CONTEXT_ROLES.has(node.role) || node.webmcpForm) return 1; // context
    return 2; // remainder
  }

  function packNodesToMaxTokens(nodes, maxTokens, renderFn, maxBytesOverride) {
    const renderer = typeof renderFn === 'function' ? renderFn : renderCompactLine;
    const rendered = nodes.map((n) => renderer(n));
    const totalBytes = rendered.reduce((acc, s, i) => acc + s.length + (i > 0 ? 1 : 0), 0);
    const maxBytes =
      typeof maxBytesOverride === 'number' && maxBytesOverride > 0
        ? Math.floor(maxBytesOverride)
        : maxTokens > 0
          ? Math.floor(maxTokens * 4)
          : 0;
    if (!maxBytes || totalBytes <= maxBytes) {
      return { keptIndices: nodes.map((_, i) => i), rendered, truncated: false, totalTokens: estimateTokens(totalBytes) };
    }

    const keep = new Array(nodes.length).fill(false);
    let bytesUsed = 0;

    for (let tier = 0; tier <= 2; tier++) {
      for (let i = 0; i < nodes.length; i++) {
        if (keep[i] || budgetTier(nodes[i]) !== tier) continue;
        const cost = rendered[i].length + (bytesUsed > 0 ? 1 : 0);
        if (bytesUsed + cost <= maxBytes) {
          keep[i] = true;
          bytesUsed += cost;
        }
      }
    }

    // Re-emit kept nodes in original document order!
    const keptIndices = [];
    for (let i = 0; i < nodes.length; i++) {
      if (keep[i]) keptIndices.push(i);
    }
    return {
      keptIndices,
      rendered,
      truncated: keptIndices.length < nodes.length,
      totalTokens: estimateTokens(bytesUsed),
    };
  }

  function buildSnapshotNodes(opts) {
    const options = opts || {};
    const styleCache = new Map();
    const roots = resolveRoots(options.root_hint);
    let modalScoped = false;
    let effectiveRoots = roots;

    if (!options.ignoreModal && roots.length === 1 && roots[0] === global.document) {
      const topModal = findTopmostModal(global.document, styleCache);
      if (topModal) {
        effectiveRoots = [topModal];
        modalScoped = true;
      }
    }

    const rawNodes = [];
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
        const isWebMCPForm = tag === 'form' && hasAttr(el, 'toolname');

        // Filter out non-semantic generic wrappers unless they carry direct leaf text (for remainder tier)
        // Also skip redundant text leaves already absorbed by an ancestor name-from-content interactive/heading control
        let name = computeAccessibleName(el, role, styleCache);
        let directText = '';
        if (role === 'generic' && !isInteractive && !isContext && !isWebMCPForm) {
          if (options.interactiveOnly) continue;
          let insideNamedControl = false;
          let anc = getComposedParent(el);
          let depthGuard = 0;
          while (anc && depthGuard < 8) {
            depthGuard++;
            if (isElementNode(anc)) {
              const ancRole = computeRole(anc, styleCache);
              if (NAME_FROM_CONTENT_ROLES.has(ancRole) && (INTERACTIVE_ROLES.has(ancRole) || ancRole === 'heading')) {
                insideNamedControl = true;
                break;
              }
            }
            anc = getComposedParent(anc);
          }
          if (insideNamedControl) continue;
          // Only keep direct text leaves for remainder tier
          const cnodes = domGet(el, 'childNodes') || [];
          const parts = [];
          for (let c = 0; c < cnodes.length; c++) {
            if (domGet(cnodes[c], 'nodeType') === 3) {
              const t = cleanText(domGet(cnodes[c], 'data') || '');
              if (t) parts.push(t);
            }
          }
          directText = parts.join(' ');
          if (!directText) continue;
          name = directText.slice(0, 160);
        }

        if (options.interactiveOnly && !isInteractive) continue;

        const val = computeValue(el, role);
        const compound = compoundInfoOf(el);
        const hiddenPromoted = getHiddenRadioCheckbox(el, styleCache);

        const nodeObj = {
          ref: isInteractive || isContext || isWebMCPForm ? assignRef(el) : null,
          role: isWebMCPForm ? 'form' : (role === 'generic' ? 'text' : role),
          tag,
          name: name.slice(0, 120),
          value: val,
          isActionable: isInteractive,
          inShadow,
          frameDepth,
          _el: el,
        };

        if (tag === 'input' && ((getAttr(el, 'type') || '').toLowerCase() === 'checkbox' || (getAttr(el, 'type') || '').toLowerCase() === 'radio')) {
          nodeObj.checked = domGet(el, 'indeterminate') ? 'mixed' : Boolean(domGet(el, 'checked'));
        } else if (hiddenPromoted) {
          nodeObj.checked = hiddenPromoted.checked;
          nodeObj.promotedHiddenInput = true;
        } else if (hasAttr(el, 'aria-checked')) {
          const ac = getAttr(el, 'aria-checked');
          nodeObj.checked = ac === 'mixed' ? 'mixed' : ac === 'true';
        }

        if (domGet(el, 'disabled') || getAttr(el, 'aria-disabled') === 'true') {
          nodeObj.disabled = true;
        }
        if (domGet(el, 'required') || getAttr(el, 'aria-required') === 'true') {
          nodeObj.required = true;
        }
        if (
          getAttr(el, 'aria-selected') === 'true' ||
          (role === 'tab' && /(?:^|\s)[^\s]*(?:active|current|selected)(?:\s|$)/i.test(getAttr(el, 'class') || ''))
        ) {
          nodeObj.selected = true;
        }
        if (getAttr(el, 'aria-expanded') === 'true') {
          nodeObj.expanded = true;
        }
        if (role === 'link' && options.withUrls !== false) {
          const href = getAttr(el, 'href');
          if (href) nodeObj.href = href;
        }
        if (compound) {
          nodeObj.compound = compound;
        }
        if (isWebMCPForm) {
          nodeObj.webmcpForm = {
            toolname: getAttr(el, 'toolname'),
            tooldescription: (getAttr(el, 'tooldescription') || '').slice(0, WEBMCP_DESC_CAP),
            toolautosubmit: hasAttr(el, 'toolautosubmit'),
          };
        }

        rawNodes.push(nodeObj);
      }
    }

    applyHintDisambiguation(rawNodes);
    return { rawNodes, modalScoped };
  }

  function snapshot(opts) {
    const options = opts || {};
    const isIndexedText = options.format === 'indexed_text' || options.compactTable === true;
    const buildOpts = isIndexedText && options.interactiveOnly === undefined
      ? Object.assign({}, options, { interactiveOnly: true })
      : options;
    const { rawNodes, modalScoped } = buildSnapshotNodes(buildOpts);
    const defaultIndexedBytes = 2048;
    const maxBytesOverride =
      typeof options.maxBytes === 'number' && options.maxBytes > 0
        ? options.maxBytes
        : isIndexedText && !(options.maxTokens > 0)
          ? defaultIndexedBytes
          : 0;
    const packed = packNodesToMaxTokens(
      rawNodes,
      options.maxTokens || 0,
      isIndexedText ? renderIndexedTextLine : renderCompactLine,
      maxBytesOverride
    );

    const nodes = [];
    const lines = [];
    for (let i = 0; i < packed.keptIndices.length; i++) {
      const idx = packed.keptIndices[i];
      const n = rawNodes[idx];
      const cleanNode = {
        ref: n.ref,
        role: n.role,
        tag: n.tag,
        name: n.name,
      };
      if (n.value !== null && n.value !== undefined) cleanNode.value = n.value;
      if (n.checked !== undefined) cleanNode.checked = n.checked;
      if (n.selected) cleanNode.selected = true;
      if (n.expanded) cleanNode.expanded = true;
      if (n.disabled) cleanNode.disabled = true;
      if (n.required) cleanNode.required = true;
      if (n.href) cleanNode.href = n.href;
      if (n.hint) cleanNode.hint = n.hint;
      if (n.compound) cleanNode.compound = n.compound;
      if (n.promotedHiddenInput) cleanNode.promotedHiddenInput = true;
      if (n.inShadow) cleanNode.inShadow = true;
      if (n.frameDepth > 0) cleanNode.frameDepth = n.frameDepth;
      if (n.webmcpForm) cleanNode.webmcpForm = n.webmcpForm;
      nodes.push(cleanNode);
      lines.push(packed.rendered[idx]);
    }

    const text = lines.join('\n');
    const rawHtmlLen =
      global.document && domGet(global.document, 'documentElement')
        ? String(domGet(domGet(global.document, 'documentElement'), 'outerHTML') || '').length
        : text.length;
    const rawHtmlTokens = estimateTokens(rawHtmlLen);
    const tokenEstimate = estimateTokens(text);
    const compressionRatio = rawHtmlTokens > 0 ? Math.max(0, 1 - tokenEstimate / rawHtmlTokens) : 0;

    const caveats = [];
    try {
      if (global.document && domGet(global.document, 'visibilityState') === 'hidden') {
        caveats.push('document.visibilityState is hidden; content-visibility:auto subtrees may be skipped until focused.');
      }
    } catch (_) {}

    const result = {
      version: VERSION,
      epochId,
      format: isIndexedText ? 'indexed_text' : 'default',
      url: global.location ? global.location.href : '',
      lang: getDocLang(global.document),
      modalScoped,
      truncated: packed.truncated,
      totalNodes: rawNodes.length,
      keptNodes: nodes.length,
      bytes: text.length,
      tokenEstimate,
      rawHtmlTokens,
      compressionRatio: Number(compressionRatio.toFixed(4)),
      nodes,
      text,
      caveats,
    };

    if (options.saveBaseline !== false) {
      lastSnapshotState = {
        epochId,
        nodes,
        lines,
        text,
      };
    }

    return result;
  }

  function diff(prevSnapshot, opts) {
    const baseline = prevSnapshot || lastSnapshotState;
    const current = snapshot(Object.assign({}, opts, { saveBaseline: true }));
    if (!baseline || !Array.isArray(baseline.nodes)) {
      return {
        mode: 'full',
        fellBackFromDelta: false,
        reason: 'no_baseline',
        epochId: current.epochId,
        text: current.text,
        snapshot: current,
      };
    }

    const prevMap = new Map();
    for (let i = 0; i < baseline.nodes.length; i++) {
      const n = baseline.nodes[i];
      const key = n.ref || ('anon_' + i + '_' + n.role + '_' + n.name);
      prevMap.set(key, { node: n, line: baseline.lines ? baseline.lines[i] : renderCompactLine(n) });
    }

    const currMap = new Map();
    const added = [];
    const changed = [];
    const removed = [];

    for (let i = 0; i < current.nodes.length; i++) {
      const n = current.nodes[i];
      const key = n.ref || ('anon_' + i + '_' + n.role + '_' + n.name);
      const currLine = renderCompactLine(n);
      currMap.set(key, true);
      if (!prevMap.has(key)) {
        added.push('[+] ' + currLine);
      } else {
        const prev = prevMap.get(key);
        if (prev.line !== currLine) {
          changed.push('[~] ' + currLine);
        }
      }
    }

    for (const [key, prev] of prevMap.entries()) {
      if (!currMap.has(key)) {
        removed.push('[- ' + (prev.node.ref || key) + ']');
      }
    }

    const deltaLines = added.concat(changed, removed);
    const deltaText = deltaLines.join('\n');

    // 70% delta-to-full fallback gate
    if (current.text.length > 0 && deltaText.length > current.text.length * DELTA_FALLBACK_RATIO) {
      return {
        mode: 'full',
        fellBackFromDelta: true,
        deltaRatio: Number((deltaText.length / current.text.length).toFixed(4)),
        epochId: current.epochId,
        text: current.text,
        snapshot: current,
      };
    }

    return {
      mode: 'delta',
      fellBackFromDelta: false,
      epochId: current.epochId,
      addedCount: added.length,
      changedCount: changed.length,
      removedCount: removed.length,
      text: deltaText,
      lines: deltaLines,
    };
  }

  function ancestorPathOf(el) {
    const path = [];
    let cur = getComposedParent(el);
    let depth = 0;
    while (cur && depth < 8) {
      depth++;
      const tag = getTag(cur);
      if (tag === 'html' || tag === 'body') break;
      const role = getAttr(cur, 'role');
      const id = getAttr(cur, 'id');
      let seg = tag;
      if (id && !isHashId(id)) seg += '#' + id;
      else if (role) seg += '[role="' + role + '"]';
      path.unshift(seg);
      cur = getComposedParent(cur);
    }
    return path.join(' > ');
  }

  function find(query, opts) {
    const options = opts || {};
    const styleCache = new Map();
    const { rawNodes } = buildSnapshotNodes(Object.assign({}, options, { saveBaseline: false }));
    const matches = [];

    const isRegex = query instanceof RegExp;
    const isObj = query && typeof query === 'object' && !isRegex;
    const needle = typeof query === 'string' ? query.toLowerCase() : '';

    // If query looks like a WebsiteGPS locator primitive, resolve via locator engine
    if (isObj && query.type) {
      const els = resolvePrimitive(query, options);
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        const role = computeRole(el, styleCache);
        matches.push({
          ref: assignRef(el),
          role,
          tag: getTag(el),
          name: computeAccessibleName(el, role, styleCache),
          value: computeValue(el, role),
          ancestorPath: ancestorPathOf(el),
          compound: compoundInfoOf(el),
          rect: getViewportRect(el, styleCache),
        });
      }
      return { epochId, count: matches.length, matches };
    }

    for (let i = 0; i < rawNodes.length; i++) {
      const n = rawNodes[i];
      let hit = false;
      if (isRegex) {
        hit = query.test(n.name || '') || query.test(n.hint || '') || query.test(String(n.value || ''));
      } else if (typeof query === 'string') {
        hit =
          (n.name || '').toLowerCase().includes(needle) ||
          (n.hint || '').toLowerCase().includes(needle) ||
          (n.role || '').toLowerCase() === needle;
      } else if (isObj) {
        const roleOk = !query.role || n.role === query.role;
        const nameOk = !query.name || matchTextSpec(n.name || '', query.name, { exact: query.exact, lang: getDocLang() }).matched;
        const textOk = !query.text || matchTextSpec(n.name || '', query.text, { exact: false, lang: getDocLang() }).matched;
        hit = roleOk && nameOk && textOk;
      }
      if (hit) {
        matches.push({
          ref: n.ref || assignRef(n._el),
          role: n.role,
          tag: n.tag,
          name: n.name,
          value: n.value,
          hint: n.hint,
          ancestorPath: ancestorPathOf(n._el),
          compound: n.compound || null,
          rect: getViewportRect(n._el, styleCache),
        });
      }
    }
    return { epochId, count: matches.length, matches };
  }

  // ── 9. Four High-Robustness Locator Primitives ────────────────────────────
  function matchSinglePattern(actual, pattern, exact) {
    const a = cleanText(actual);
    const p = cleanText(pattern);
    if (!p) return false;
    return exact ? a === p : a.includes(p);
  }

  function matchTextSpec(actual, spec, opts) {
    const options = opts || {};
    const exact = options.exact !== undefined ? options.exact : true;
    const actualClean = cleanText(actual);

    if (typeof spec === 'string') {
      return { matched: matchSinglePattern(actualClean, spec, exact), localeMatched: true, locale: null };
    }
    if (spec && typeof spec === 'object' && typeof spec.pattern === 'string') {
      try {
        const re = new RegExp(spec.pattern, spec.flags || '');
        return { matched: re.test(actualClean), localeMatched: true, locale: null };
      } catch (_) {
        return { matched: false, localeMatched: false, locale: null };
      }
    }
    if (spec && typeof spec === 'object') {
      // Multi-locale i18n dictionary: prioritize document.documentElement.lang!
      const docLang = options.lang || getDocLang(global.document);
      const docLangLower = docLang.toLowerCase();
      const docBase = baseLang(docLang);
      const keys = Object.keys(spec);

      const orderedKeys = [];
      let docLangCovered = false;
      for (let i = 0; i < keys.length; i++) {
        if (keys[i].toLowerCase() === docLangLower) {
          orderedKeys.push(keys[i]);
          docLangCovered = true;
        }
      }
      for (let i = 0; i < keys.length; i++) {
        if (orderedKeys.indexOf(keys[i]) === -1 && baseLang(keys[i]) === docBase && docBase) {
          orderedKeys.push(keys[i]);
          docLangCovered = true;
        }
      }
      for (let i = 0; i < keys.length; i++) {
        if (orderedKeys.indexOf(keys[i]) === -1) {
          orderedKeys.push(keys[i]);
        }
      }

      for (let i = 0; i < orderedKeys.length; i++) {
        const k = orderedKeys[i];
        const vals = Array.isArray(spec[k]) ? spec[k] : [spec[k]];
        for (let j = 0; j < vals.length; j++) {
          if (matchSinglePattern(actualClean, vals[j], exact)) {
            return { matched: true, localeMatched: docLangCovered, locale: k };
          }
        }
      }
      return { matched: false, localeMatched: docLangCovered, locale: null };
    }
    return { matched: false, localeMatched: false, locale: null };
  }

  function mergeI18nText(primaryText, extraI18n) {
    if (!extraI18n || typeof extraI18n !== 'object') return primaryText;
    if (typeof primaryText === 'string') {
      const merged = Object.assign({}, extraI18n);
      const def = merged._default ? [].concat(merged._default) : [];
      def.push(primaryText);
      merged._default = def;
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
    if (Array.isArray(bounds.x_ratio)) {
      const xr = r.x / vw;
      if (xr < bounds.x_ratio[0] || xr > bounds.x_ratio[1]) return false;
    }
    if (Array.isArray(bounds.y_ratio)) {
      const yr = r.y / vh;
      if (yr < bounds.y_ratio[0] || yr > bounds.y_ratio[1]) return false;
    }
    return true;
  }

  function resolvePrimitiveInRoots(prim, roots, opts) {
    if (!prim || !prim.type) return [];
    const options = opts || {};
    const styleCache = options.styleCache || new Map();
    const docLang = getDocLang(global.document);
    const out = [];
    const seen = new Set();

    function pushUnique(el) {
      if (el && isElementNode(el) && !seen.has(el)) {
        seen.add(el);
        out.push(el);
      }
    }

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
          if (nameSpec !== undefined) {
            const name = computeAccessibleName(el, role, styleCache);
            if (!matchTextSpec(name, nameSpec, { exact, lang: docLang }).matched) continue;
          }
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
          try {
            return new RegExp(textSpec).test(cleanText(str));
          } catch (_) {
            return false;
          }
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
            let childMatched = false;
            for (let c = 0; c < kids.length; c++) {
              if (isElementNode(kids[c]) && textMatches(domGet(kids[c], 'textContent') || '')) {
                childMatched = true;
                break;
              }
            }
            if (childMatched) continue;
          }
          if (!matchesBounds(el, prim.bounds, styleCache)) continue;
          pushUnique(el);
        }
      }
    } else if (prim.type === 'anchored') {
      // Step 1: Locate anchor element(s)
      const anchor = prim.anchor || {};
      const targetHasText = Boolean(prim.target && (prim.target.name || prim.target.text));
      const anchorExtraI18n = targetHasText ? anchor.i18n : (anchor.i18n || options.extraI18n);
      let anchorEls = [];
      if (anchor.css) {
        anchorEls = resolvePrimitiveInRoots({ type: 'css', selector: anchor.css }, roots, { styleCache });
      } else if (anchor.role) {
        anchorEls = resolvePrimitiveInRoots(
          { type: 'role_name', role: anchor.role, name: anchor.text, exact: anchor.exact !== false },
          roots,
          { styleCache, extraI18n: anchorExtraI18n }
        );
      } else if (anchor.text) {
        anchorEls = resolvePrimitiveInRoots(
          { type: 'text_bounds', text: anchor.text, match: anchor.exact === false ? 'contains' : 'exact', leaf_only: true },
          roots,
          { styleCache, extraI18n: anchorExtraI18n }
        );
      }

      const containerSpec = prim.container || {};
      const maxDepth = containerSpec.max_depth || 6;

      // Step 2: Walk up from each anchor to matching container, then locate target inside container
      for (let a = 0; a < anchorEls.length; a++) {
        let cur = anchorEls[a];
        for (let d = 0; d <= maxDepth && cur; d++) {
          let ok = true;
          if (containerSpec.selector) {
            try {
              ok = Boolean(domCall(cur, 'matches', containerSpec.selector));
            } catch (_) {
              ok = false;
            }
          }
          if (ok && containerSpec.tag && getTag(cur) !== containerSpec.tag.toLowerCase()) ok = false;
          if (ok && containerSpec.role && computeRole(cur, styleCache) !== containerSpec.role.toLowerCase()) ok = false;
          if (ok && (containerSpec.min_width !== undefined || containerSpec.max_height !== undefined)) {
            const cr = getViewportRect(cur, styleCache);
            if (containerSpec.min_width !== undefined && cr.width > 0 && cr.width < containerSpec.min_width) ok = false;
            if (containerSpec.max_height !== undefined && cr.height > 0 && cr.height > containerSpec.max_height) ok = false;
          }

          if (ok) {
            const hits = resolvePrimitiveInRoots(prim.target, [cur], { styleCache, extraI18n: options.extraI18n });
            if (hits.length > 0) {
              for (let h = 0; h < hits.length; h++) pushUnique(hits[h]);
              break;
            }
          }
          cur = getComposedParent(cur);
        }
      }
    }

    if (typeof prim.nth === 'number' && prim.nth >= 0) {
      return out[prim.nth] ? [out[prim.nth]] : [];
    }
    return out;
  }

  function resolvePrimitive(prim, opts) {
    const options = opts || {};
    const hint = (prim && prim.root_hint) || options.root_hint;
    const roots = resolveRoots(hint);
    return resolvePrimitiveInRoots(prim, roots, options);
  }

  function resolveLocator(locatorSpec, opts) {
    const options = opts || {};
    const styleCache = new Map();
    const spec = locatorSpec || {};
    const rootHint = spec.root_hint || options.root_hint;

    // 1. Primary (match_level: 'exact')
    if (spec.primary) {
      const hits = resolvePrimitive(spec.primary, { root_hint: rootHint, styleCache, extraI18n: spec.i18n });
      if (hits.length > 0) {
        return {
          found: true,
          match_level: 'exact',
          el: hits[0],
          matches: hits,
          ref: assignRef(hits[0]),
          source: 'primary',
        };
      }
    }

    // 2. Fallbacks (match_level: 'stable')
    if (Array.isArray(spec.fallbacks)) {
      for (let i = 0; i < spec.fallbacks.length; i++) {
        const fb = spec.fallbacks[i];
        const fbPrim = fb && fb.locator ? fb.locator : fb;
        if (!fbPrim) continue;
        const hits = resolvePrimitive(fbPrim, { root_hint: rootHint, styleCache, extraI18n: spec.i18n });
        if (hits.length > 0) {
          return {
            found: true,
            match_level: 'stable',
            el: hits[0],
            matches: hits,
            ref: assignRef(hits[0]),
            source: 'fallback_' + i,
          };
        }
      }
    }

    return { found: false, match_level: null, el: null, matches: [], ref: null, source: null };
  }

  // ── 10. 0-Token Local Fingerprint & Dual-Mode Self-Healing Engine ─────────
  function extractStableAttrs(el) {
    const attrs = {};
    const rawAttrs = domGet(el, 'attributes');
    if (!rawAttrs) return attrs;
    for (let i = 0; i < rawAttrs.length; i++) {
      const a = rawAttrs[i];
      const name = String(a.name || '').toLowerCase();
      if (!name) continue;
      if (VOLATILE_ATTRS.has(name)) continue;
      if (name.startsWith('on')) continue; // all inline event handlers
      if (name.startsWith('data-v-')) continue; // Vue scoped CSS hash
      const val = String(a.value || '').trim();
      if (!val) continue;
      if (name === 'href' || name === 'action') {
        // Normalize query noise, keep stable path
        attrs[name] = val.split('?')[0].slice(0, 120);
      } else {
        attrs[name] = val.slice(0, 120);
      }
    }
    return attrs;
  }

  function extractAnchorLabel(el) {
    // 1. Direct label for form control
    const tag = getTag(el);
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const enc = domCall(el, 'closest', 'label');
      if (enc) {
        const t = cleanText(domGet(enc, 'textContent') || '');
        if (t) return t.slice(0, 80);
      }
    }
    // 2. Nearest preceding sibling label or form-item label in parent container
    let cur = el;
    for (let d = 0; d < 4 && cur; d++) {
      const parent = getComposedParent(cur);
      if (!parent) break;
      const kids = getComposedChildren(parent);
      const myIdx = kids.indexOf(cur);
      for (let i = myIdx - 1; i >= 0; i--) {
        const sib = kids[i];
        if (!isElementNode(sib)) continue;
        const st = getTag(sib);
        const scls = extractSemanticClasses(sib).join(' ');
        if (st === 'label' || /^h[1-6]$/.test(st) || /label|title|caption/i.test(scls)) {
          const txt = cleanText(domGet(sib, 'textContent') || '');
          if (txt && txt.length <= 80) return txt;
        }
      }
      cur = parent;
    }
    return '';
  }

  function buildAncestorSigEntry(cur) {
    const tag = getTag(cur);
    if (!tag || tag === 'html') return null;
    const entry = { tag };
    const role = getAttr(cur, 'role');
    if (role) entry.role = role.trim().toLowerCase().split(/\s+/)[0];
    const id = getAttr(cur, 'id');
    if (id && !isHashId(id)) entry.id = id;
    const sem = extractSemanticClasses(cur);
    if (sem.length) {
      let chosen = sem.slice(0, 6);
      if (sem.length > 6 && !hasOverlayClass(chosen)) {
        const ov = sem.find((c) => isOverlayContainerToken(c));
        if (ov) chosen = [ov].concat(sem.filter((c) => c !== ov).slice(0, 5));
      }
      entry.semanticClasses = chosen;
    }
    return entry;
  }

  function extractAncestorSig(el, styleCache) {
    const ANC_SIG_CAP = 12; // Matches SPEC.md ancestorSig depth cap for parity with stored fingerprints
    const sig = [];
    let cur = getComposedParent(el);
    let depth = 0;
    while (cur && depth < ANC_SIG_CAP) {
      depth++;
      const entry = buildAncestorSigEntry(cur);
      if (!entry) break;
      sig.unshift(entry);
      if (entry.tag === 'body') {
        cur = null;
        break;
      }
      cur = getComposedParent(cur);
    }
    if (cur && !hasOverlayAncestor(sig)) {
      let extraGuard = 0;
      while (cur && extraGuard < MAX_DEPTH) {
        extraGuard++;
        const entry = buildAncestorSigEntry(cur);
        if (!entry) break;
        if (isOverlayAncestorEntry(entry)) {
          if (sig.length >= ANC_SIG_CAP) {
            sig[0] = entry;
          } else {
            sig.unshift(entry);
          }
          break;
        }
        if (entry.tag === 'body') break;
        cur = getComposedParent(cur);
      }
    }
    return sig;
  }

  function fingerprint(targetOrSelector) {
    let el = null;
    if (typeof targetOrSelector === 'string') {
      const hits = resolvePrimitive({ type: 'css', selector: targetOrSelector });
      el = hits[0] || null;
    } else if (isElementNode(targetOrSelector)) {
      el = targetOrSelector;
    }
    if (!el) return null;

    const styleCache = new Map();
    const tag = getTag(el);
    const role = computeRole(el, styleCache);
    const rawId = getAttr(el, 'id') || '';
    const id = rawId && !isHashId(rawId) ? rawId : '';
    const stableAttrs = extractStableAttrs(el);
    const semanticClasses = extractSemanticClasses(el);
    const text = safeTextContent(el, 160).slice(0, 120);
    const ariaName = computeAccessibleName(el, role, styleCache).slice(0, 120);
    const anchorLabel = extractAnchorLabel(el);
    const iconSig = extractIconSig(el);

    // Same-tag sibling index
    const parent = getComposedParent(el);
    let siblingIndex = 0;
    let siblingCount = 1;
    if (parent) {
      const siblings = getComposedChildren(parent).filter((c) => isElementNode(c) && getTag(c) === tag);
      siblingCount = Math.max(1, siblings.length);
      const idx = siblings.indexOf(el);
      siblingIndex = idx >= 0 ? idx : 0;
    }

    const r = getViewportRect(el, styleCache);
    const vw = global.innerWidth || 1280;
    const vh = global.innerHeight || 800;
    const clamp01 = (v) => Math.max(0, Math.min(1, Number(v.toFixed(4))));
    const bboxNorm =
      r.width > 0 || r.height > 0
        ? {
            x: clamp01(r.left / vw),
            y: clamp01(r.top / vh),
            w: clamp01(r.width / vw),
            h: clamp01(r.height / vh),
          }
        : undefined;

    const fp = {
      tag,
      role,
      stableAttrs,
      semanticClasses,
      text,
      ariaName,
      anchorLabel,
      iconSig,
      siblingIndex,
      siblingCount,
      ancestorSig: extractAncestorSig(el, styleCache),
      lang: getDocLang(getOwnerDoc(el)),
    };
    if (id) fp.id = id;
    if (bboxNorm) fp.bboxNorm = bboxNorm;
    return fp;
  }

  // String similarity (normalized Dice bigrams + exact/containment bonus)
  function stringSimilarity(a, b) {
    const s1 = cleanText(a).toLowerCase();
    const s2 = cleanText(b).toLowerCase();
    if (!s1 && !s2) return 0;
    if (!s1 || !s2) return 0;
    if (s1 === s2) return 1;
    if (s1.includes(s2) || s2.includes(s1)) {
      const ratio = Math.min(s1.length, s2.length) / Math.max(s1.length, s2.length);
      return 0.65 + 0.35 * ratio;
    }
    const bigrams = (s) => {
      const map = new Map();
      const arr = Array.from(s);
      if (arr.length < 2) {
        map.set(s, 1);
        return { map, total: 1 };
      }
      for (let i = 0; i < arr.length - 1; i++) {
        const bg = arr[i] + arr[i + 1];
        map.set(bg, (map.get(bg) || 0) + 1);
      }
      return { map, total: arr.length - 1 };
    };
    const b1 = bigrams(s1);
    const b2 = bigrams(s2);
    let inter = 0;
    for (const [k, cnt] of b1.map.entries()) {
      if (b2.map.has(k)) inter += Math.min(cnt, b2.map.get(k));
    }
    return (2 * inter) / (b1.total + b2.total);
  }

  function jaccardSets(arrA, arrB) {
    const a = new Set(arrA || []);
    const b = new Set(arrB || []);
    if (a.size === 0 && b.size === 0) return null; // inactive
    if (a.size === 0 || b.size === 0) return 0;
    let inter = 0;
    for (const x of a) if (b.has(x)) inter++;
    const union = a.size + b.size - inter;
    return union > 0 ? inter / union : 0;
  }

  function ancestorNodeSim(a, b) {
    let num = 0;
    let den = 0;
    // tag (0.35)
    den += 0.35;
    if (a.tag && b.tag && a.tag === b.tag) num += 0.35;
    // role (0.25 if either has role)
    if (a.role || b.role) {
      den += 0.25;
      if (a.role && b.role && a.role === b.role) num += 0.25;
    }
    // id (0.20 if either has id)
    if (a.id || b.id) {
      den += 0.20;
      if (a.id && b.id && a.id === b.id) num += 0.20;
    }
    // semanticClasses (0.20 if either has classes)
    const clsSim = jaccardSets(a.semanticClasses, b.semanticClasses);
    if (clsSim !== null) {
      den += 0.20;
      num += 0.20 * clsSim;
    }
    const sim = den > 0 ? num / den : 0;
    // Prevent unrelated generic containers (e.g. div.overlay-pane vs div.header-row)
    // with completely disjoint semantic classes from inflating ancestorLCS above the 0.45 match floor.
    // Only apply when BOTH sides have non-empty semantic classes so class-removal redesigns
    // are not penalized below bare-vs-bare (0.5).
    const bothHaveClasses =
      Array.isArray(a.semanticClasses) &&
      a.semanticClasses.length > 0 &&
      Array.isArray(b.semanticClasses) &&
      b.semanticClasses.length > 0;
    if (
      (a.tag === 'div' || a.tag === 'span' || a.tag === 'section') &&
      a.tag === b.tag &&
      bothHaveClasses &&
      clsSim === 0 &&
      !(a.id && b.id && a.id === b.id) &&
      !(a.role && b.role && a.role === b.role)
    ) {
      return 0.25;
    }
    // Require meaningful structural similarity (prevent unrelated divs matching just on tag)
    if (a.tag === b.tag && !a.role && !b.role && !a.id && !b.id && clsSim === null) {
      return 0.5; // bare tag-only container gets moderate credit
    }
    return sim;
  }

  function ancestorLCSSimilarity(sigA, sigB) {
    const a = Array.isArray(sigA) ? sigA : [];
    const b = Array.isArray(sigB) ? sigB : [];
    if (!a.length && !b.length) return null; // inactive
    if (!a.length || !b.length) return 0;
    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Float64Array(n + 1));
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const pairSim = ancestorNodeSim(a[i - 1], b[j - 1]);
        const matchVal = pairSim >= 0.45 ? dp[i - 1][j - 1] + pairSim : dp[i - 1][j - 1];
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1], matchVal);
      }
    }
    return dp[m][n] / Math.max(m, n);
  }

  function stableAttrsSimilarity(savedFp, candFp) {
    const a = Object.assign({}, savedFp.stableAttrs || {});
    const b = Object.assign({}, candFp.stableAttrs || {});
    if (savedFp.id) a.__id__ = savedFp.id;
    if (candFp.id) b.__id__ = candFp.id;

    // Exclude text/locale-carrying attrs in cross-locale if requested via caller?
    // Caller passes filtered maps when in cross_locale mode!
    const keys = Array.from(new Set(Object.keys(a).concat(Object.keys(b))));
    if (!keys.length) return null; // inactive

    let totalWeight = 0;
    let matchedWeight = 0;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      // High-signal language-agnostic attributes carry 2x weight
      const w =
        k === '__id__' || k === 'data-testid' || k === 'data-e2e' || k === 'data-test' || k === 'name' || k === 'data-icon'
          ? 2.0
          : 1.0;
      totalWeight += w;
      if (a[k] !== undefined && b[k] !== undefined) {
        if (a[k] === b[k]) {
          matchedWeight += w;
        } else {
          matchedWeight += w * stringSimilarity(a[k], b[k]) * 0.7;
        }
      }
    }
    return totalWeight > 0 ? matchedWeight / totalWeight : 0;
  }

  const TEXT_BEARING_ATTRS = new Set(['aria-label', 'placeholder', 'title', 'alt']);

  function stripLocaleAttrs(fp) {
    const cleaned = Object.assign({}, fp);
    if (fp.stableAttrs) {
      const next = {};
      for (const k of Object.keys(fp.stableAttrs)) {
        if (!TEXT_BEARING_ATTRS.has(k)) next[k] = fp.stableAttrs[k];
      }
      cleaned.stableAttrs = next;
    }
    return cleaned;
  }

  function scoreCandidate(savedFp, candFp, opts) {
    const options = opts || {};
    const crossLocale = options.mode === 'cross_locale';

    const WEIGHTS = {
      tagRole: 0.22,
      ancestorLCS: 0.20,
      stableAttrs: 0.20,
      textAria: crossLocale ? 0.0 : 0.16,
      semanticClasses: 0.10,
      position: 0.07,
      iconSig: 0.05,
    };

    const breakdown = {};
    let num = 0;
    let den = 0;

    // 1. tagRole (0.22) — always active
    let trScore = 0;
    const tagMatch = Boolean(savedFp.tag && candFp.tag && savedFp.tag === candFp.tag);
    const hasRole = Boolean((savedFp.role && savedFp.role !== 'generic') || (candFp.role && candFp.role !== 'generic'));
    if (hasRole) {
      const roleMatch = savedFp.role === candFp.role;
      trScore = (tagMatch ? 0.55 : 0) + (roleMatch ? 0.45 : 0);
    } else {
      trScore = tagMatch ? 1.0 : 0.0;
    }
    breakdown.tagRole = trScore;
    num += WEIGHTS.tagRole * trScore;
    den += WEIGHTS.tagRole;

    // 2. ancestorLCS (0.20) — dynamic denominator
    const ancSim = ancestorLCSSimilarity(savedFp.ancestorSig, candFp.ancestorSig);
    if (ancSim !== null) {
      breakdown.ancestorLCS = ancSim;
      num += WEIGHTS.ancestorLCS * ancSim;
      den += WEIGHTS.ancestorLCS;
    }

    // 3. stableAttrs (0.20) — dynamic denominator (in cross_locale strip locale-dependent attrs like placeholder/aria-label)
    const saSim = stableAttrsSimilarity(
      crossLocale ? stripLocaleAttrs(savedFp) : savedFp,
      crossLocale ? stripLocaleAttrs(candFp) : candFp
    );
    if (saSim !== null) {
      breakdown.stableAttrs = saSim;
      num += WEIGHTS.stableAttrs * saSim;
      den += WEIGHTS.stableAttrs;
    }

    // 4. textAria (0.16 in normal mode, 0 in cross_locale) — dynamic denominator
    if (!crossLocale) {
      const hasAnyText = Boolean(
        savedFp.text || candFp.text || savedFp.ariaName || candFp.ariaName || savedFp.anchorLabel || candFp.anchorLabel
      );
      if (hasAnyText) {
        const sims = [];
        if (savedFp.ariaName || candFp.ariaName) sims.push(stringSimilarity(savedFp.ariaName || '', candFp.ariaName || ''));
        if (savedFp.text || candFp.text) sims.push(stringSimilarity(savedFp.text || '', candFp.text || ''));
        if (savedFp.anchorLabel || candFp.anchorLabel) sims.push(stringSimilarity(savedFp.anchorLabel || '', candFp.anchorLabel || ''));
        const taScore = sims.length ? Math.max.apply(null, sims) * 0.7 + (sims.reduce((a, b) => a + b, 0) / sims.length) * 0.3 : 0;
        breakdown.textAria = taScore;
        num += WEIGHTS.textAria * taScore;
        den += WEIGHTS.textAria;
      }
    }

    // 5. semanticClasses (0.10) — dynamic denominator
    const clsSim = jaccardSets(savedFp.semanticClasses, candFp.semanticClasses);
    if (clsSim !== null) {
      breakdown.semanticClasses = clsSim;
      num += WEIGHTS.semanticClasses * clsSim;
      den += WEIGHTS.semanticClasses;
    }

    // 6. position (0.07) — siblingIndex + bboxNorm — dynamic denominator
    const hasPos =
      savedFp.bboxNorm ||
      candFp.bboxNorm ||
      savedFp.siblingIndex !== undefined ||
      candFp.siblingIndex !== undefined;
    if (hasPos) {
      let posSum = 0;
      let posParts = 0;
      if (savedFp.siblingIndex !== undefined && candFp.siblingIndex !== undefined) {
        const maxSib = Math.max(2, savedFp.siblingCount || 2, candFp.siblingCount || 2);
        const sibSim = Math.max(0, 1 - Math.abs(savedFp.siblingIndex - candFp.siblingIndex) / maxSib);
        posSum += sibSim;
        posParts += 1;
      }
      if (savedFp.bboxNorm && candFp.bboxNorm) {
        const dx = savedFp.bboxNorm.x - candFp.bboxNorm.x;
        const dy = savedFp.bboxNorm.y - candFp.bboxNorm.y;
        const dist = Math.hypot(dx, dy);
        const boxSim = Math.max(0, 1 - dist * 1.6);
        posSum += boxSim;
        posParts += 1;
      }
      if (posParts > 0) {
        const pScore = posSum / posParts;
        breakdown.position = pScore;
        num += WEIGHTS.position * pScore;
        den += WEIGHTS.position;
      }
    }

    // 7. iconSig (0.05) — dynamic denominator
    if (savedFp.iconSig || candFp.iconSig) {
      const iSim = savedFp.iconSig && candFp.iconSig ? stringSimilarity(savedFp.iconSig, candFp.iconSig) : 0;
      breakdown.iconSig = iSim;
      num += WEIGHTS.iconSig * iSim;
      den += WEIGHTS.iconSig;
    }

    const score = den > 0 ? num / den : 0;
    return {
      score: Number(score.toFixed(4)),
      activeWeight: Number(den.toFixed(4)),
      mode: crossLocale ? 'cross_locale' : 'normal',
      breakdown,
    };
  }

  function candidateSignature(fp) {
    return [
      fp.tag || '',
      fp.role || '',
      fp.id || '',
      fp.text || fp.ariaName || '',
      fp.siblingIndex !== undefined ? String(fp.siblingIndex) : '',
    ].join('|');
  }

  function isCandidateRejected(el, candFp, rejectedList) {
    if (!Array.isArray(rejectedList) || !rejectedList.length) return false;
    const sig = candidateSignature(candFp);
    for (let i = 0; i < rejectedList.length; i++) {
      const r = rejectedList[i];
      if (!r) continue;
      if (r.signature && r.signature === sig) return true;
      if (r.selector) {
        try {
          if (domCall(el, 'matches', r.selector)) return true;
        } catch (_) {}
      }
    }
    return false;
  }

  function cssEscapeVal(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  // Regenerate native WebsiteGPS locator primitive & enforce live DOM identity:
  // matches.length === 1 && matches[0] === targetEl
  function synthesizeVerifiedLocator(targetEl, candFp, rootHint) {
    const candidates = [];
    const tag = candFp.tag;
    const attrs = candFp.stableAttrs || {};

    // Priority 1: Language-agnostic high-signal CSS attributes
    const stableKeys = ['data-testid', 'data-e2e', 'data-test', 'name'];
    for (let i = 0; i < stableKeys.length; i++) {
      const k = stableKeys[i];
      if (attrs[k]) {
        candidates.push({ type: 'css', selector: tag + '[' + k + '="' + cssEscapeVal(attrs[k]) + '"]' });
        candidates.push({ type: 'css', selector: '[' + k + '="' + cssEscapeVal(attrs[k]) + '"]' });
      }
    }
    if (candFp.id && !isHashId(candFp.id)) {
      candidates.push({ type: 'css', selector: '#' + candFp.id.replace(/([^a-zA-Z0-9_-])/g, '\\$1') });
    }
    if (attrs['data-icon']) {
      candidates.push({ type: 'css', selector: tag + '[data-icon="' + cssEscapeVal(attrs['data-icon']) + '"]' });
    }
    if (attrs.type && attrs.name) {
      candidates.push({
        type: 'css',
        selector: tag + '[type="' + cssEscapeVal(attrs.type) + '"][name="' + cssEscapeVal(attrs.name) + '"]',
      });
    }

    // Priority 2: role_name (when role is meaningful and accessible name exists)
    if (candFp.role && candFp.role !== 'generic' && candFp.ariaName) {
      const docLang = baseLang(candFp.lang || getDocLang());
      const nameVal = docLang ? { [docLang]: [candFp.ariaName] } : candFp.ariaName;
      candidates.push({ type: 'role_name', role: candFp.role, name: nameVal, exact: true });
    }

    // Priority 3: anchored (label container + inner role/tag)
    if (candFp.anchorLabel) {
      if (candFp.role && candFp.role !== 'generic') {
        candidates.push({
          type: 'anchored',
          anchor: { text: candFp.anchorLabel },
          container: { max_depth: 4 },
          target: candFp.ariaName
            ? { type: 'role_name', role: candFp.role, name: candFp.ariaName }
            : { type: 'role_name', role: candFp.role },
        });
      }
      candidates.push({
        type: 'anchored',
        anchor: { text: candFp.anchorLabel },
        container: { max_depth: 4 },
        target: { type: 'css', selector: tag },
      });
    }

    // Priority 4: Semantic CSS (with ancestor scoping if needed)
    if (candFp.semanticClasses && candFp.semanticClasses.length) {
      const clsSel = tag + '.' + candFp.semanticClasses.slice(0, 3).join('.');
      candidates.push({ type: 'css', selector: clsSel });
      if (candFp.ancestorSig && candFp.ancestorSig.length) {
        for (let i = candFp.ancestorSig.length - 1; i >= 0; i--) {
          const anc = candFp.ancestorSig[i];
          if (anc.id) {
            candidates.push({ type: 'css', selector: '#' + anc.id + ' ' + clsSel });
            break;
          }
          if (anc.semanticClasses && anc.semanticClasses.length) {
            candidates.push({ type: 'css', selector: anc.tag + '.' + anc.semanticClasses[0] + ' ' + clsSel });
            break;
          }
        }
      }
    }

    // Priority 5: text_bounds
    if (candFp.text) {
      candidates.push({ type: 'text_bounds', text: candFp.text, match: 'exact', leaf_only: true, tag });
    }

    // Live DOM identity check: matches.length === 1 && matches[0] === targetEl
    for (let i = 0; i < candidates.length; i++) {
      const prim = Object.assign({}, candidates[i]);
      if (rootHint) prim.root_hint = rootHint;
      const matches = resolvePrimitive(prim, { root_hint: rootHint });
      if (matches.length === 1 && matches[0] === targetEl) {
        return { locator: prim, verified_unique: true };
      }
    }

    return null;
  }

  function collectTextSpecLangs(textSpec, set) {
    if (!textSpec || typeof textSpec !== 'object' || textSpec.pattern) return;
    const keys = Object.keys(textSpec);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === '_default') continue;
      const b = baseLang(keys[i]);
      if (b) set.add(b);
    }
  }

  function isLocaleMissingFromSpec(spec, docLang) {
    const dl = baseLang(docLang);
    if (!dl) return false;
    const fpLang = spec.fingerprint && spec.fingerprint.lang ? baseLang(spec.fingerprint.lang) : '';
    const knownLangs = new Set();
    if (fpLang) knownLangs.add(fpLang);
    collectTextSpecLangs(spec.i18n, knownLangs);
    if (spec.primary) {
      collectTextSpecLangs(spec.primary.name, knownLangs);
      collectTextSpecLangs(spec.primary.text, knownLangs);
      if (spec.primary.anchor) {
        collectTextSpecLangs(spec.primary.anchor.text, knownLangs);
        collectTextSpecLangs(spec.primary.anchor.i18n, knownLangs);
      }
      if (spec.primary.target) {
        collectTextSpecLangs(spec.primary.target.name, knownLangs);
        collectTextSpecLangs(spec.primary.target.text, knownLangs);
      }
    }
    if (knownLangs.size === 0) return false;
    return !knownLangs.has(dl);
  }

  function serializeViewportRect(rect) {
    if (!rect || typeof rect !== 'object') return rect;
    const rawFrames = Array.isArray(rect.frames) ? rect.frames : [];
    const safeFrames = rawFrames.map((fe) => {
      if (typeof fe === 'string') return fe;
      const tag = getTag(fe) || 'iframe';
      const id = getAttr(fe, 'id');
      const name = getAttr(fe, 'name');
      return id ? tag + '#' + id : name ? tag + '[name="' + name + '"]' : tag;
    });
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      x: rect.x,
      y: rect.y,
      inView: rect.inView,
      frames: safeFrames,
      hasBox: rect.hasBox,
    };
  }

  function auditSingleLocator(name, spec, opts) {
    const options = opts || {};
    const resolved = resolveLocator(spec, options);
    if (resolved.found) {
      const okRes = {
        name,
        status: 'ok',
        match_level: resolved.match_level,
        source: resolved.source,
        ref: resolved.ref,
        matches_count: resolved.matches.length,
      };
      if (options.includeRect && resolved.el) {
        okRes.rect = serializeViewportRect(getViewportRect(resolved.el));
      }
      return okRes;
    }

    // Replay isolation: never silently heal when selfHeal === false
    if (options.selfHeal === false) {
      return {
        name,
        status: 'broken',
        match_level: null,
        reason: 'self_heal_disabled',
      };
    }

    if (!spec.fingerprint) {
      return {
        name,
        status: 'broken',
        match_level: null,
        reason: 'missing_fingerprint',
      };
    }

    const rootHint = spec.root_hint || options.root_hint;
    let roots = resolveRoots(rootHint);
    if (!roots.length) roots = [global.document];
    const styleCache = new Map();

    // Gather candidate elements
    const entries = [];
    const seenEl = new Set();
    for (let r = 0; r < roots.length; r++) {
      const list = collectComposedElements(roots[r], { includeFrames: true });
      for (let i = 0; i < list.length; i++) {
        const el = list[i].el;
        if (seenEl.has(el)) continue;
        if (!isElementVisible(el, styleCache)) continue;
        seenEl.add(el);
        entries.push(el);
      }
    }

    const docLang = getDocLang(global.document);
    const crossLocale =
      options.mode === 'cross_locale' || (options.mode !== 'normal' && isLocaleMissingFromSpec(spec, docLang));
    const mode = crossLocale ? 'cross_locale' : 'normal';
    const threshold = crossLocale ? 0.78 : 0.65;
    const minMargin = crossLocale ? 0.10 : 0.08;

    const savedInOverlay = hasOverlayAncestor(spec.fingerprint.ancestorSig);
    const scored = [];
    for (let i = 0; i < entries.length; i++) {
      const el = entries[i];
      const candFp = fingerprint(el);
      if (!candFp) continue;
      if (isCandidateRejected(el, candFp, spec.rejected)) continue;
      // Overlay layer boundary: an unopened popover/modal/menu locator must never cross-heal onto page chrome.
      if (savedInOverlay && !hasOverlayAncestor(candFp.ancestorSig)) continue;
      // Fast structural pre-filter: must share either tag or role or stable attr to avoid noise
      const s = scoreCandidate(spec.fingerprint, candFp, { mode });
      scored.push({ el, fp: candFp, score: s.score, activeWeight: s.activeWeight, breakdown: s.breakdown });
    }

    scored.sort((a, b) => b.score - a.score);
    if (!scored.length) {
      return { name, status: 'broken', match_level: null, heal_mode: mode, reason: 'no_candidates' };
    }

    const top1 = scored[0];
    const top2 = scored[1] || null;
    const margin = top2 ? Number((top1.score - top2.score).toFixed(4)) : 1.0;

    if (top1.score < threshold) {
      return {
        name,
        status: 'broken',
        match_level: null,
        heal_mode: mode,
        top_score: top1.score,
        threshold,
        margin,
        reason: 'below_threshold',
      };
    }

    if (top2 && margin < minMargin) {
      return {
        name,
        status: 'broken',
        match_level: null,
        heal_mode: mode,
        top_score: top1.score,
        second_score: top2.score,
        margin,
        min_margin: minMargin,
        reason: 'ambiguous_margin',
      };
    }

    const synthesized = synthesizeVerifiedLocator(top1.el, top1.fp, rootHint);
    if (!synthesized || !synthesized.verified_unique) {
      return {
        name,
        status: 'broken',
        match_level: null,
        heal_mode: mode,
        top_score: top1.score,
        margin,
        reason: 'identity_check_failed',
      };
    }

    const res = {
      name,
      status: 'healed',
      match_level: 'reidentified',
      heal_mode: mode,
      score: top1.score,
      margin,
      verified_unique: true,
      ref: assignRef(top1.el),
      candidate_locator: synthesized.locator,
      candidate_signature: candidateSignature(top1.fp),
      candidate_fingerprint: top1.fp,
      el_summary: {
        tag: top1.fp.tag,
        role: top1.fp.role,
        text: top1.fp.text,
        ariaName: top1.fp.ariaName,
      },
    };
    if (options.includeRect) {
      res.rect = serializeViewportRect(getViewportRect(top1.el));
    }
    if (crossLocale && docLang && (top1.fp.ariaName || top1.fp.text)) {
      res.locale_hint = {
        lang: baseLang(docLang) || docLang,
        label: top1.fp.ariaName || top1.fp.text,
      };
    }
    return res;
  }

  function audit(locators, opts) {
    const results = {};
    const summary = { total: 0, ok: 0, healed: 0, broken: 0 };
    if (Array.isArray(locators)) {
      for (let i = 0; i < locators.length; i++) {
        const key = locators[i].id || locators[i].name || 'loc_' + i;
        const r = auditSingleLocator(key, locators[i], opts);
        results[key] = r;
        summary.total++;
        summary[r.status] = (summary[r.status] || 0) + 1;
      }
    } else if (locators && typeof locators === 'object') {
      const keys = Object.keys(locators);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const r = auditSingleLocator(k, locators[k], opts);
        results[k] = r;
        summary.total++;
        summary[r.status] = (summary[r.status] || 0) + 1;
      }
    }
    return { epochId, summary, results };
  }

  function aim(locators, opts) {
    return audit(locators, Object.assign({}, opts, { includeRect: true }));
  }

  // ── 11. Generic Page Interaction Atoms (all support { withDiff: true }) ───
  let readOnlyMode = false;

  function setReadOnly(flag) {
    readOnlyMode = Boolean(flag);
    return readOnlyMode;
  }

  function isReadOnly() {
    return readOnlyMode;
  }

  function isBlockedByReadOnly(opts) {
    return Boolean(readOnlyMode || (opts && opts.readOnly));
  }

  function resolveTargetEl(target, opts) {
    if (!target) return null;
    if (isElementNode(target)) return target;
    if (typeof target === 'string') {
      // Check ref book first (e.g. "e0", "@e0")
      const cleanRef = target.startsWith('@') ? target.slice(1) : target;
      if (/^e\d+$/.test(cleanRef)) {
        const r = resolveRef(cleanRef, opts && opts.epochId);
        if (r.el) return r.el;
      }
      const hits = resolvePrimitive({ type: 'css', selector: target }, opts);
      return hits[0] || null;
    }
    if (typeof target === 'object') {
      if (target.primary) {
        const res = resolveLocator(target, opts);
        return res.el;
      }
      if (target.type) {
        const hits = resolvePrimitive(target, opts);
        return hits[0] || null;
      }
    }
    return null;
  }

  function maybeAttachDiff(payload, opts) {
    if (opts && opts.withDiff) {
      payload.diff = diff(null, opts.diffOpts || {});
    }
    return payload;
  }

  function setControlledValue(target, value, opts) {
    const el = resolveTargetEl(target, opts);
    if (!el) return maybeAttachDiff({ ok: false, error: 'TARGET_NOT_FOUND' }, opts);
    if (isBlockedByReadOnly(opts)) {
      return maybeAttachDiff(
        { ok: false, error: 'READ_ONLY_MODE', ref: assignRef(el), rect: serializeViewportRect(getViewportRect(el)) },
        opts
      );
    }

    const win = getOwnerWin(el);
    const tag = getTag(el);
    const strVal = value == null ? '' : String(value);

    const prevVal = domGet(el, 'value');
    if (!opts || opts.focus !== false) {
      try {
        if (typeof el.focus === 'function') {
          el.focus({ preventScroll: true });
        }
      } catch (_) {}
    }
    let setter = null;
    try {
      const proto =
        tag === 'textarea'
          ? win.HTMLTextAreaElement && win.HTMLTextAreaElement.prototype
          : tag === 'select'
            ? win.HTMLSelectElement && win.HTMLSelectElement.prototype
            : tag === 'input'
              ? win.HTMLInputElement && win.HTMLInputElement.prototype
              : null;
      const desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
      if (desc && typeof desc.set === 'function') setter = desc.set;
    } catch (_) {}

    if (setter) {
      setter.call(el, strVal);
    } else {
      el.value = strVal;
    }

    // Reset React internal _valueTracker so controlled components see the change
    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
      try {
        el._valueTracker.setValue(prevVal == null ? '' : String(prevVal));
      } catch (_) {}
    }

    try {
      const InputEv = win.InputEvent || win.Event;
      el.dispatchEvent(
        new InputEv('input', {
          bubbles: true,
          composed: true,
          data: strVal,
          inputType: strVal ? 'insertText' : 'deleteContentBackward',
        })
      );
    } catch (_) {
      el.dispatchEvent(new win.Event('input', { bubbles: true, composed: true }));
    }
    el.dispatchEvent(new win.Event('change', { bubbles: true, composed: true }));

    return maybeAttachDiff({ ok: true, ref: assignRef(el), value: isPasswordInput(el) ? '••••••••' : strVal }, opts);
  }

  // Strictly capped O(1) browser-level rich-text write strategies (never site-specific).
  const FILL_RICH_STRATEGIES = new Set(['auto', 'dom', 'execCommand']);

  function resolveFillStrategy(target, opts) {
    if (opts && typeof opts.strategy === 'string' && opts.strategy.trim()) {
      return opts.strategy.trim();
    }
    if (target && typeof target === 'object' && !isElementNode(target)) {
      if (typeof target.fill_strategy === 'string' && target.fill_strategy.trim()) {
        return target.fill_strategy.trim();
      }
      if (typeof target.strategy === 'string' && target.strategy.trim()) {
        return target.strategy.trim();
      }
    }
    return 'auto';
  }

  function fillRichParagraphs(target, paragraphsOrText, opts) {
    const el = resolveTargetEl(target, opts);
    if (!el) return maybeAttachDiff({ ok: false, error: 'TARGET_NOT_FOUND' }, opts);
    if (isBlockedByReadOnly(opts)) {
      return maybeAttachDiff(
        { ok: false, error: 'READ_ONLY_MODE', ref: assignRef(el), rect: serializeViewportRect(getViewportRect(el)) },
        opts
      );
    }

    const fillStrategy = resolveFillStrategy(target, opts);
    if (!FILL_RICH_STRATEGIES.has(fillStrategy)) {
      return maybeAttachDiff(
        {
          ok: false,
          error: 'UNSUPPORTED_FILL_STRATEGY',
          reason: 'unsupported_fill_strategy',
          strategy: fillStrategy,
          ref: assignRef(el),
        },
        opts
      );
    }

    const doc = getOwnerDoc(el);
    const win = getOwnerWin(el);
    const lines = Array.isArray(paragraphsOrText)
      ? paragraphsOrText.map((p) => String(p == null ? '' : p))
      : String(paragraphsOrText == null ? '' : paragraphsOrText).split(/\r?\n/);
    const fullText = lines.join('\n');

    // Editor-native insertion path (ProseMirror / Tiptap / Lexical / Slate / Angular contenteditable):
    // Strategy precedence: opts.strategy > spec.fill_strategy > spec.strategy > 'auto'.
    // - 'dom': direct structured <p> DOM write path (bypasses execCommand).
    // - 'execCommand': strict Selection + execCommand path (fails closed on verify_mismatch).
    // - 'auto' (default): try execCommand first; smoothly fall back to 'dom' on unavailability or verify_mismatch.
    const ceAttr = getAttr(el, 'contenteditable');
    const isEditable =
      ceAttr === '' || (ceAttr && ceAttr.toLowerCase() === 'true') || Boolean(domGet(el, 'isContentEditable'));
    const preferDom = fillStrategy === 'dom';
    const strictExecCommand = fillStrategy === 'execCommand';
    let fallbackFrom = null;
    let fallbackReason = null;

    if (
      !preferDom &&
      isEditable &&
      doc &&
      typeof doc.execCommand === 'function' &&
      typeof doc.createRange === 'function' &&
      win &&
      typeof win.getSelection === 'function'
    ) {
      let inserted = false;
      let threw = false;
      try {
        if (typeof el.focus === 'function') {
          el.focus({ preventScroll: true });
        }
        const range = doc.createRange();
        range.selectNodeContents(el);
        const sel = win.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        if (fullText === '') {
          inserted = Boolean(doc.execCommand('delete', false, null));
        } else if (lines.length === 1) {
          inserted = Boolean(doc.execCommand('insertText', false, lines[0]));
        } else {
          for (let i = 0; i < lines.length; i++) {
            if (i > 0) {
              let broke = Boolean(doc.execCommand('insertParagraph', false, null));
              if (!broke) {
                broke = Boolean(doc.execCommand('insertLineBreak', false, null));
              }
              if (!broke) {
                broke = Boolean(doc.execCommand('insertText', false, '\n'));
              }
              if (broke) inserted = true;
            }
            if (lines[i] !== '') {
              if (doc.execCommand('insertText', false, lines[i])) {
                inserted = true;
              }
            } else if (i === 0) {
              if (doc.execCommand('delete', false, null)) {
                inserted = true;
              }
            }
          }
        }
      } catch (_) {
        threw = true;
      }

      if (threw && inserted) {
        return maybeAttachDiff(
          {
            ok: false,
            error: 'exec_threw_partial',
            reason: 'exec_threw_partial',
            ref: assignRef(el),
            paragraphs: lines.length,
            method: 'execCommand',
          },
          opts
        );
      }

      if (!threw && inserted) {
        // Strip zero-width chars and ASCII spaces/tabs/newlines, preserving U+3000 full-width CJK indents.
        const normRich = (s) => String(s == null ? '' : s).replace(ZERO_WIDTH_RE, '').replace(/[\t\n\r ]+/g, '');
        const expectedLines = lines.map((l) => normRich(l)).filter((l) => l.length > 0);
        const blockTags = new Set(['p', 'div', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
        const collectSegments = (root) => {
          const segs = [];
          let curBuf = '';
          const flush = () => {
            const norm = normRich(curBuf);
            if (norm.length > 0) segs.push(norm);
            curBuf = '';
          };
          const walk = (node) => {
            const kids = domGet(node, 'childNodes');
            if (!kids || !kids.length) return;
            for (let ci = 0; ci < kids.length; ci++) {
              const child = kids[ci];
              if (!child) continue;
              const nt = domGet(child, 'nodeType');
              if (nt === 3) {
                curBuf += domGet(child, 'nodeValue') || '';
              } else if (isElementNode(child)) {
                const tag = getTag(child);
                if (tag === 'br') {
                  flush();
                } else if (blockTags.has(tag)) {
                  flush();
                  walk(child);
                  flush();
                } else {
                  walk(child);
                }
              }
            }
          };
          walk(root);
          flush();
          return segs;
        };
        let verified = false;
        if (lines.length > 1) {
          const segments = collectSegments(el);
          if (segments.length > 0) {
            verified =
              segments.length === expectedLines.length &&
              segments.every((seg, idx) => seg === expectedLines[idx]);
          } else {
            verified = normRich(domGet(el, 'textContent') || '') === normRich(fullText);
          }
        } else {
          verified = normRich(domGet(el, 'textContent') || '') === normRich(fullText);
        }
        if (verified) {
          el.dispatchEvent(new win.Event('change', { bubbles: true, composed: true }));
          return maybeAttachDiff(
            { ok: true, ref: assignRef(el), paragraphs: lines.length, method: 'execCommand' },
            opts
          );
        }
        if (strictExecCommand) {
          return maybeAttachDiff(
            {
              ok: false,
              error: 'verify_mismatch',
              reason: 'verify_mismatch',
              ref: assignRef(el),
              paragraphs: lines.length,
              method: 'execCommand',
            },
            opts
          );
        }
        // Unpinned default ('auto'): smoothly fall back to the built-in structured <p> DOM write path.
        fallbackFrom = 'execCommand';
        fallbackReason = 'verify_mismatch';
      }
    }

    // Spec-ordered fallback for headless DOMs, explicit 'dom' strategy, or unpinned execCommand fallback:
    // dispatch beforeinput before mutating children, then input + change.
    const InputEv = win.InputEvent || win.Event;
    try {
      el.dispatchEvent(
        new InputEv('beforeinput', {
          bubbles: true,
          composed: true,
          cancelable: true,
          data: fullText,
          inputType: fullText ? 'insertReplacementText' : 'deleteContentBackward',
        })
      );
    } catch (_) {}

    // Clear existing children safely without innerHTML XSS parsing
    while (domGet(el, 'firstChild')) {
      domCall(el, 'removeChild', domGet(el, 'firstChild'));
    }

    for (let i = 0; i < lines.length; i++) {
      const p = domCall(doc, 'createElement', 'p');
      if (lines[i] === '') {
        p.appendChild(domCall(doc, 'createElement', 'br'));
      } else {
        p.appendChild(domCall(doc, 'createTextNode', lines[i]));
      }
      domCall(el, 'appendChild', p);
    }

    try {
      el.dispatchEvent(
        new InputEv('input', {
          bubbles: true,
          composed: true,
          data: fullText,
          inputType: fullText ? 'insertReplacementText' : 'deleteContentBackward',
        })
      );
    } catch (_) {
      el.dispatchEvent(new win.Event('input', { bubbles: true, composed: true }));
    }
    el.dispatchEvent(new win.Event('change', { bubbles: true, composed: true }));

    const domRes = { ok: true, ref: assignRef(el), paragraphs: lines.length, method: 'dom' };
    if (fallbackFrom) {
      domRes.fallback_from = fallbackFrom;
      if (fallbackReason) domRes.fallback_reason = fallbackReason;
    }
    return maybeAttachDiff(domRes, opts);
  }

  function dispatchMouseSequence(target, opts) {
    const el = resolveTargetEl(target, opts);
    if (!el) return maybeAttachDiff({ ok: false, error: 'TARGET_NOT_FOUND' }, opts);
    if (isBlockedByReadOnly(opts)) {
      return maybeAttachDiff(
        { ok: false, error: 'READ_ONLY_MODE', ref: assignRef(el), rect: serializeViewportRect(getViewportRect(el)) },
        opts
      );
    }

    const win = getOwnerWin(el);
    const rect = getViewportRect(el);
    const evInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: win,
      clientX: rect.x,
      clientY: rect.y,
      button: (opts && opts.button) || 0,
      buttons: 1,
    };

    const PointerEv = win.PointerEvent || win.MouseEvent || win.Event;
    const MouseEv = win.MouseEvent || win.Event;

    try {
      el.dispatchEvent(new PointerEv('pointerdown', evInit));
    } catch (_) {}
    el.dispatchEvent(new MouseEv('mousedown', evInit));
    try {
      el.dispatchEvent(new PointerEv('pointerup', Object.assign({}, evInit, { buttons: 0 })));
    } catch (_) {}
    el.dispatchEvent(new MouseEv('mouseup', Object.assign({}, evInit, { buttons: 0 })));
    el.dispatchEvent(new MouseEv('click', Object.assign({}, evInit, { buttons: 0 })));

    return maybeAttachDiff({ ok: true, ref: assignRef(el), point: { x: rect.x, y: rect.y } }, opts);
  }

  const UI_DISABLED_CLASS_RE = /(?:^|\s)is-disabled(?:\s|$)/;

  function isControlDisabled(el) {
    if (!el) return true;
    if (domGet(el, 'disabled') || getAttr(el, 'aria-disabled') === 'true') return true;
    const cls = typeof domGet(el, 'className') === 'string' ? domGet(el, 'className') : getAttr(el, 'class') || '';
    if (!cls) return false;
    if (UI_DISABLED_CLASS_RE.test(cls)) return true;
    if (disabledClassSet.size > 0) {
      const tokens = cls.trim().split(/\s+/);
      for (let i = 0; i < tokens.length; i++) {
        if (disabledClassSet.has(tokens[i])) return true;
      }
    }
    return false;
  }

  function isSelectOptionEnabled(optEl) {
    if (!optEl || domGet(optEl, 'disabled')) return false;
    const parent = domGet(optEl, 'parentElement');
    if (parent && getTag(parent) === 'optgroup' && domGet(parent, 'disabled')) return false;
    return true;
  }

  function normalizeWaitBounds(options) {
    const rawTimeout = options && options.timeoutMs;
    const timeoutMs =
      rawTimeout !== undefined && rawTimeout !== null && rawTimeout !== '' && Number.isFinite(Number(rawTimeout))
        ? Math.max(0, Number(rawTimeout))
        : 5000;
    const rawInterval = options && options.intervalMs;
    const intervalMs =
      rawInterval !== undefined && rawInterval !== null && rawInterval !== '' && Number.isFinite(Number(rawInterval))
        ? Math.max(10, Math.min(Number(rawInterval), 60000))
        : 50;
    return { timeoutMs, intervalMs };
  }

  function selectOption(target, valueOrLabel, opts) {
    const el = resolveTargetEl(target, opts);
    if (!el) return maybeAttachDiff({ ok: false, error: 'TARGET_NOT_FOUND' }, opts);
    if (isBlockedByReadOnly(opts)) {
      return maybeAttachDiff(
        { ok: false, error: 'READ_ONLY_MODE', ref: assignRef(el), rect: serializeViewportRect(getViewportRect(el)) },
        opts
      );
    }

    const wanted = String(valueOrLabel == null ? '' : valueOrLabel).trim();
    if (!wanted) {
      return maybeAttachDiff({ ok: false, error: 'OPTION_NOT_FOUND', ref: assignRef(el), wanted }, opts);
    }
    const wantedLower = wanted.toLowerCase();
    const allowCI = !opts || opts.caseInsensitive !== false;
    const tag = getTag(el);
    const win = getOwnerWin(el);

    if (tag === 'select') {
      if (isControlDisabled(el)) {
        return maybeAttachDiff({ ok: false, error: 'TARGET_DISABLED', ref: assignRef(el) }, opts);
      }
      const optionsList = Array.from(domCall(el, 'querySelectorAll', 'option') || []).filter(isSelectOptionEnabled);
      let matched =
        optionsList.find((o) => String(domGet(o, 'value') ?? '') === wanted) ||
        optionsList.find((o) => cleanText(domGet(o, 'textContent') || '') === wanted) ||
        optionsList.find((o) => getAttr(o, 'label') !== null && cleanText(getAttr(o, 'label') || '') === wanted);
      if (!matched && allowCI) {
        matched = optionsList.find(
          (o) =>
            String(domGet(o, 'value') ?? '').toLowerCase() === wantedLower ||
            cleanText(domGet(o, 'textContent') || '').toLowerCase() === wantedLower ||
            (getAttr(o, 'label') !== null && cleanText(getAttr(o, 'label') || '').toLowerCase() === wantedLower)
        );
      }
      if (!matched) {
        return maybeAttachDiff({ ok: false, error: 'OPTION_NOT_FOUND', ref: assignRef(el), wanted }, opts);
      }
      const nextVal = String(domGet(matched, 'value') ?? '');
      let setter = null;
      try {
        const desc = win.HTMLSelectElement && Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, 'value');
        setter = desc && desc.set;
      } catch (_) {}
      if (setter) setter.call(el, nextVal);
      else el.value = nextVal;
      el.dispatchEvent(new win.Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new win.Event('change', { bubbles: true, composed: true }));
      return maybeAttachDiff(
        {
          ok: true,
          ref: assignRef(el),
          value: nextVal,
          label: cleanText(domGet(matched, 'textContent') || getAttr(matched, 'label') || ''),
        },
        opts
      );
    }

    // Custom ARIA listbox / menu / radiogroup container
    const styleCache = new Map();
    const items = Array.from(
      domCall(el, 'querySelectorAll', '[role="option"], [role="menuitem"], [role="menuitemradio"], [role="radio"]') || []
    ).filter((item) => isElementVisible(item, styleCache) && !isControlDisabled(item));
    const attrVal = (o) => {
      const dv = getAttr(o, 'data-value');
      if (dv !== null) return dv;
      const v = getAttr(o, 'value');
      return v !== null ? v : null;
    };
    let matchedItem =
      items.find((o) => {
        const v = attrVal(o);
        return v !== null && v === wanted;
      }) ||
      items.find((o) => cleanText(domGet(o, 'textContent') || '') === wanted) ||
      items.find((o) => getAttr(o, 'aria-label') !== null && cleanText(getAttr(o, 'aria-label') || '') === wanted);
    if (!matchedItem && allowCI) {
      matchedItem = items.find((o) => {
        const v = attrVal(o);
        return (
          (v !== null && v.toLowerCase() === wantedLower) ||
          cleanText(domGet(o, 'textContent') || '').toLowerCase() === wantedLower ||
          (getAttr(o, 'aria-label') !== null && cleanText(getAttr(o, 'aria-label') || '').toLowerCase() === wantedLower)
        );
      });
    }
    if (!matchedItem) {
      return maybeAttachDiff({ ok: false, error: 'OPTION_NOT_FOUND', ref: assignRef(el), wanted }, opts);
    }
    const clickRes = dispatchMouseSequence(matchedItem, opts);
    return Object.assign({}, clickRes, {
      label: cleanText(domGet(matchedItem, 'textContent') || getAttr(matchedItem, 'aria-label') || ''),
    });
  }

  function waitVisible(targetOrLocator, opts) {
    const options = opts || {};
    const { timeoutMs, intervalMs } = normalizeWaitBounds(options);
    const start = Date.now();

    return new Promise((resolve) => {
      function check() {
        const el = resolveTargetEl(targetOrLocator, options);
        const styleCache = new Map();
        if (el && isElementVisible(el, styleCache)) {
          resolve(maybeAttachDiff({ ok: true, ref: assignRef(el), elapsedMs: Date.now() - start }, options));
          return;
        }
        if (Date.now() - start >= timeoutMs) {
          resolve(maybeAttachDiff({ ok: false, error: 'TIMEOUT', elapsedMs: Date.now() - start }, options));
          return;
        }
        setTimeout(check, intervalMs);
      }
      check();
    });
  }

  function waitGone(targetOrLocator, opts) {
    const options = opts || {};
    const { timeoutMs, intervalMs } = normalizeWaitBounds(options);
    const start = Date.now();

    return new Promise((resolve) => {
      function check() {
        const el = resolveTargetEl(targetOrLocator, options);
        const styleCache = new Map();
        if (!el || !isElementVisible(el, styleCache)) {
          resolve(maybeAttachDiff({ ok: true, elapsedMs: Date.now() - start }, options));
          return;
        }
        if (Date.now() - start >= timeoutMs) {
          resolve(maybeAttachDiff({ ok: false, error: 'TIMEOUT', elapsedMs: Date.now() - start }, options));
          return;
        }
        setTimeout(check, intervalMs);
      }
      check();
    });
  }

  function waitEnabled(targetOrLocator, opts) {
    const options = opts || {};
    const { timeoutMs, intervalMs } = normalizeWaitBounds(options);
    const start = Date.now();

    return new Promise((resolve) => {
      function check() {
        const el = resolveTargetEl(targetOrLocator, options);
        const styleCache = new Map();
        if (el && isElementVisible(el, styleCache)) {
          if (!isControlDisabled(el)) {
            resolve(maybeAttachDiff({ ok: true, ref: assignRef(el), elapsedMs: Date.now() - start }, options));
            return;
          }
        }
        if (Date.now() - start >= timeoutMs) {
          resolve(maybeAttachDiff({ ok: false, error: 'TIMEOUT', elapsedMs: Date.now() - start }, options));
          return;
        }
        setTimeout(check, intervalMs);
      }
      check();
    });
  }

  const activeSettleHandles = new Set();

  function cancelAllSettles() {
    for (const handle of activeSettleHandles) {
      try {
        handle.cancel('disposed');
      } catch (_) {}
    }
    activeSettleHandles.clear();
  }

  function isGpsOverlayMutationTarget(node) {
    let cur = node;
    let guard = 0;
    while (cur && guard < 16) {
      guard++;
      if (isElementNode(cur) && getAttr(cur, 'data-gps-overlay') === '1') {
        return true;
      }
      cur = domGet(cur, 'parentNode');
    }
    return false;
  }

  function matchesAnyIgnoreSelector(node, selectors) {
    if (!selectors || !selectors.length) return false;
    let el = isElementNode(node) ? node : domGet(node, 'parentElement');
    if (!el || !isElementNode(el)) return false;
    for (let i = 0; i < selectors.length; i++) {
      try {
        if (domCall(el, 'closest', selectors[i])) return true;
      } catch (_) {}
    }
    return false;
  }

  function collectOpenShadowRootsUnder(rootNode) {
    const out = [];
    const seen = new Set();
    const walk = (container) => {
      if (!container) return;
      let all = [];
      try {
        all = domCall(container, 'querySelectorAll', '*') || [];
      } catch (_) {
        return;
      }
      for (let i = 0; i < all.length; i++) {
        const sr = domGet(all[i], 'shadowRoot');
        if (sr && !seen.has(sr)) {
          seen.add(sr);
          out.push(sr);
          walk(sr);
        }
      }
    };
    walk(rootNode);
    return out;
  }

  function settle(opts) {
    const options = opts || {};
    const start = Date.now();
    const quietRaw = Number(options.quietMs);
    const timeoutRaw = Number(options.timeoutMs);
    const quietMs = Number.isFinite(quietRaw) ? Math.max(10, Math.min(30000, quietRaw)) : 350;
    const timeoutMs = Number.isFinite(timeoutRaw) ? Math.max(20, Math.min(120000, timeoutRaw)) : 5000;

    const MO = global.MutationObserver || (global.window && global.window.MutationObserver);
    if (typeof MO !== 'function') {
      return Promise.resolve(
        maybeAttachDiff(
          { settled: false, elapsedMs: 0, mutations: 0, ignoredMutations: 0, observedRoots: 0, reason: 'unsupported' },
          options
        )
      );
    }

    // Resolve observation target(s): supports DOM Node/Element/ShadowRoot, root_hint ("shadow:wujie-app"), or CSS selector
    const rootArg = options.root !== undefined ? options.root : options.root_hint;
    const targets = [];
    const targetSeen = new Set();
    const addTarget = (node) => {
      if (!node || targetSeen.has(node)) return;
      // MutationObserver.observe requires a Node (Element / Document / ShadowRoot / DocumentFragment)
      const nt = domGet(node, 'nodeType');
      if (nt === 9) {
        const docEl = domGet(node, 'documentElement') || domGet(node, 'body') || node;
        if (docEl && !targetSeen.has(docEl)) {
          targetSeen.add(docEl);
          targets.push(docEl);
        }
        return;
      }
      if (nt === 1 || nt === 11) {
        targetSeen.add(node);
        targets.push(node);
      }
    };

    if (rootArg && typeof rootArg === 'object' && domGet(rootArg, 'nodeType')) {
      addTarget(rootArg);
    } else if (typeof rootArg === 'string' && rootArg.trim()) {
      const resolved = resolveRoots(rootArg.trim());
      for (let i = 0; i < resolved.length; i++) addTarget(resolved[i]);
      if (!targets.length) {
        return Promise.resolve(
          maybeAttachDiff(
            {
              settled: false,
              elapsedMs: Date.now() - start,
              mutations: 0,
              ignoredMutations: 0,
              observedRoots: 0,
              reason: 'root_not_found',
            },
            options
          )
        );
      }
    } else if (global.document) {
      addTarget(global.document);
      if (options.includeShadow !== false) {
        const shadows = collectOpenShadowRootsUnder(global.document);
        for (let i = 0; i < shadows.length; i++) addTarget(shadows[i]);
      }
    }

    if (!targets.length) {
      return Promise.resolve(
        maybeAttachDiff(
          { settled: false, elapsedMs: 0, mutations: 0, ignoredMutations: 0, observedRoots: 0, reason: 'root_not_found' },
          options
        )
      );
    }

    // Attribute noise filtering:
    //  - undefined (default): isolate high-frequency style/class animation & spinner jitter
    //  - true: ignore ALL attribute mutations
    //  - false / []: observe and count all attribute mutations
    //  - string[]: ignore listed attribute names (case-insensitive)
    const ignoreAllAttributes = options.ignoreAttributes === true;
    const ignoredAttrSet = new Set();
    if (options.ignoreAttributes === undefined) {
      ignoredAttrSet.add('style');
      ignoredAttrSet.add('class');
    } else if (Array.isArray(options.ignoreAttributes)) {
      for (let i = 0; i < options.ignoreAttributes.length; i++) {
        const name = String(options.ignoreAttributes[i] || '').trim().toLowerCase();
        if (name) ignoredAttrSet.add(name);
      }
    }
    const ignoreCharacterData = Boolean(options.ignoreCharacterData);
    const ignoreSelectors = Array.isArray(options.ignoreSelectors)
      ? options.ignoreSelectors.map((s) => String(s || '').trim()).filter(Boolean)
      : [];

    const observeConfig = {
      childList: true,
      subtree: true,
      attributes: !ignoreAllAttributes,
      characterData: !ignoreCharacterData,
    };

    return new Promise((resolve) => {
      let finished = false;
      let mutations = 0;
      let ignoredMutations = 0;
      let quietTimer = null;
      let timeoutTimer = null;
      const observers = [];

      const cleanup = () => {
        if (quietTimer !== null) {
          clearTimeout(quietTimer);
          quietTimer = null;
        }
        if (timeoutTimer !== null) {
          clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }
        for (let i = 0; i < observers.length; i++) {
          try {
            observers[i].disconnect();
          } catch (_) {}
        }
        observers.length = 0;
        activeSettleHandles.delete(handle);
      };

      const finish = (settled, reason) => {
        if (finished) return;
        finished = true;
        cleanup();
        const payload = {
          settled,
          elapsedMs: Date.now() - start,
          mutations,
          ignoredMutations,
          observedRoots: targets.length,
        };
        if (reason) payload.reason = reason;
        resolve(maybeAttachDiff(payload, options));
      };

      const scheduleQuiet = () => {
        if (finished) return;
        if (quietTimer !== null) clearTimeout(quietTimer);
        quietTimer = setTimeout(() => finish(true), quietMs);
      };

      const handle = {
        cancel(reason) {
          finish(false, reason || 'cancelled');
        },
      };
      activeSettleHandles.add(handle);

      const onRecords = (records) => {
        if (finished) return;
        let substantial = 0;
        for (let i = 0; i < records.length; i++) {
          const rec = records[i];
          if (!rec) continue;
          if (isGpsOverlayMutationTarget(rec.target) || matchesAnyIgnoreSelector(rec.target, ignoreSelectors)) {
            ignoredMutations++;
            continue;
          }
          if (rec.type === 'attributes') {
            const attrName = String(rec.attributeName || '').toLowerCase();
            if (ignoreAllAttributes || (attrName && ignoredAttrSet.has(attrName))) {
              ignoredMutations++;
              continue;
            }
          } else if (rec.type === 'characterData' && ignoreCharacterData) {
            ignoredMutations++;
            continue;
          } else if (rec.type === 'childList') {
            // Skip childList records that solely touch WebsiteGPS overlay nodes
            const added = rec.addedNodes || [];
            const removed = rec.removedNodes || [];
            let allOverlay = added.length + removed.length > 0;
            for (let j = 0; j < added.length && allOverlay; j++) {
              if (!isGpsOverlayMutationTarget(added[j])) allOverlay = false;
            }
            for (let j = 0; j < removed.length && allOverlay; j++) {
              if (!isGpsOverlayMutationTarget(removed[j])) allOverlay = false;
            }
            if (allOverlay) {
              ignoredMutations++;
              continue;
            }
          }
          substantial++;
        }
        if (substantial > 0) {
          mutations += substantial;
          scheduleQuiet();
        }
      };

      try {
        for (let i = 0; i < targets.length; i++) {
          const obs = new MO(onRecords);
          obs.observe(targets[i], observeConfig);
          observers.push(obs);
        }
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
    let guard = 0;
    while (cur && guard < 32) {
      guard++;
      if (isElementNode(cur)) {
        const tag = getTag(cur);
        if (tag === 'textarea' || tag === 'input') return true;
        const ce = getAttr(cur, 'contenteditable');
        if (ce === '' || (ce && ce.toLowerCase() === 'true')) return true;
        if ((getAttr(cur, 'role') || '').toLowerCase() === 'textbox') return true;
      }
      cur = getComposedParent(cur);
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

    function matchesFeedbackClass(cls) {
      if (!cls) return false;
      if (FEEDBACK_CLASS_RE.test(cls)) return true;
      if (feedbackHintTokens.length > 0) {
        const tokens = cls.trim().split(/\s+/);
        for (let i = 0; i < tokens.length; i++) {
          if (matchesConfiguredPrefix(tokens[i].toLowerCase(), feedbackHintTokens)) return true;
        }
      }
      return false;
    }

    for (let r = 0; r < roots.length; r++) {
      const entries = collectComposedElements(roots[r], { includeFrames: true });
      for (let i = 0; i < entries.length; i++) {
        const el = entries[i].el;
        if (!isElementVisible(el, styleCache)) continue;
        // CRITICAL: Never mistake contenteditable / textarea / input editor body text for floating feedback!
        if (isInsideEditable(el)) continue;

        const tag = getTag(el);
        const role = (getAttr(el, 'role') || '').toLowerCase();
        const ariaLive = (getAttr(el, 'aria-live') || '').toLowerCase();
        const ariaModal = getAttr(el, 'aria-modal') === 'true';
        const cls = getAttr(el, 'class') || '';
        const cs = getStyle(el, styleCache);
        const z = parseInt(cs.zIndex, 10);
        const isHighFixed = (cs.position === 'fixed' || cs.position === 'sticky') && !Number.isNaN(z) && z >= 100;

        const isFeedbackContainer =
          role === 'alert' ||
          role === 'status' ||
          role === 'alertdialog' ||
          ariaLive === 'polite' ||
          ariaLive === 'assertive' ||
          ariaModal ||
          (tag === 'dialog' && (domGet(el, 'open') || hasAttr(el, 'open'))) ||
          matchesFeedbackClass(cls) ||
          isHighFixed;

        if (!isFeedbackContainer) continue;

        // Collect text while explicitly excluding any nested editable elements
        const textParts = [];
        const walkClean = (node) => {
          const nt = domGet(node, 'nodeType');
          if (nt === 3) {
            const t = cleanText(domGet(node, 'data') || '');
            if (t) textParts.push(t);
            return;
          }
          if (nt === 1) {
            if (isInsideEditable(node)) return;
            const kids = getComposedChildren(node);
            for (let k = 0; k < kids.length; k++) walkClean(kids[k]);
          }
        };
        walkClean(el);
        const text = cleanText(textParts.join(' '));
        if (!text || seenText.has(text)) continue;
        seenText.add(text);

        items.push({
          ref: assignRef(el),
          kind: ariaModal || tag === 'dialog' || role === 'alertdialog' ? 'modal' : 'toast',
          role: role || tag,
          text: text.slice(0, 300),
          inShadow: entries[i].inShadow,
        });
      }
    }

    return maybeAttachDiff({ ok: true, count: items.length, items }, options);
  }

  // ── 12. W3C WebMCP Probe & Safe Execution ─────────────────────────────────
  function synthesizeFormInputSchema(formEl) {
    const properties = {};
    const required = [];
    const controls = queryAllInRoot(formEl, 'input, select, textarea');

    for (let i = 0; i < controls.length; i++) {
      const ctrl = controls[i];
      const tag = getTag(ctrl);
      const name = getAttr(ctrl, 'name');
      if (!name) continue;
      const type = tag === 'input' ? (getAttr(ctrl, 'type') || 'text').toLowerCase() : tag;
      if (type === 'submit' || type === 'button' || type === 'reset' || type === 'hidden') continue;

      let schemaType = 'string';
      if (type === 'number' || type === 'range') schemaType = 'number';
      else if (type === 'checkbox') schemaType = 'boolean';

      const desc =
        cleanText(getAttr(ctrl, 'toolparamdescription') || '') ||
        computeAccessibleName(ctrl, computeRole(ctrl), new Map()) ||
        name;

      const prop = {
        type: schemaType,
        description: desc.slice(0, WEBMCP_DESC_CAP),
      };

      if (tag === 'select') {
        const opts = domGet(ctrl, 'options') || domCall(ctrl, 'querySelectorAll', 'option') || [];
        const enumVals = [];
        for (let o = 0; o < opts.length && enumVals.length < 50; o++) {
          const v = domGet(opts[o], 'value');
          if (v !== undefined && v !== '') enumVals.push(String(v));
        }
        if (enumVals.length) prop.enum = enumVals;
      }
      const min = getAttr(ctrl, 'min');
      const max = getAttr(ctrl, 'max');
      if (schemaType === 'number') {
        if (min !== null && !Number.isNaN(Number(min))) prop.minimum = Number(min);
        if (max !== null && !Number.isNaN(Number(max))) prop.maximum = Number(max);
      }

      properties[name] = prop;
      if (domGet(ctrl, 'required') || hasAttr(ctrl, 'required')) {
        if (required.indexOf(name) === -1) required.push(name);
      }
    }

    const schema = {
      type: 'object',
      properties,
      additionalProperties: false,
    };
    if (required.length) schema.required = required;
    return schema;
  }

  function sniffDeclarativeWebMCPForms(roots) {
    const forms = [];
    const seen = new Set();
    for (let r = 0; r < roots.length; r++) {
      const matched = queryAllInRoot(roots[r], 'form[toolname]');
      for (let i = 0; i < matched.length; i++) {
        const f = matched[i];
        if (seen.has(f)) continue;
        seen.add(f);
        const toolname = cleanText(getAttr(f, 'toolname') || '');
        if (!toolname) continue;
        forms.push({
          name: toolname.slice(0, 128),
          description: cleanText(getAttr(f, 'tooldescription') || '').slice(0, WEBMCP_DESC_CAP),
          autosubmit: hasAttr(f, 'toolautosubmit'),
          ref: assignRef(f),
          inputSchema: synthesizeFormInputSchema(f),
        });
      }
    }
    return forms;
  }

  function sanitizeWebMCPTool(tool) {
    const ann = tool.annotations || {};
    return {
      name: String(tool.name || '').slice(0, 128),
      title: String(tool.title || '').slice(0, WEBMCP_TITLE_CAP),
      description: String(tool.description || '').slice(0, WEBMCP_DESC_CAP),
      origin: tool.origin || (global.location ? global.location.origin : ''),
      inputSchema: tool.inputSchema || null,
      outputSchema: tool.outputSchema || null,
      annotations: {
        readOnlyHint: Boolean(ann.readOnlyHint),
        untrustedContentHint: Boolean(ann.untrustedContentHint),
        consequentialHint: Boolean(ann.consequentialHint),
        debugging: Boolean(ann.debugging),
      },
    };
  }

  function getDocumentModelContext(doc) {
    if (!doc) return null;
    // Strictly document.modelContext (NEVER navigator.modelContext).
    // Support both prototype getter (native Blink) and own property (polyfill), while blocking Element DOM clobbering.
    const protoMc = domGet(doc, 'modelContext');
    const rawMc = protoMc || doc.modelContext;
    if (!rawMc || typeof rawMc !== 'object' || isElementNode(rawMc)) return null;
    if (typeof rawMc.getTools !== 'function') return null;
    return rawMc;
  }

  async function probeWebMCP(opts) {
    const options = opts || {};
    const doc = global.document;
    const currentOrigin = global.location ? global.location.origin : '';
    const imperative = [];
    const filteredOut = [];

    const mc = getDocumentModelContext(doc);
    if (mc) {
      const rawTools = await mc.getTools();
      if (Array.isArray(rawTools)) {
        for (let i = 0; i < rawTools.length; i++) {
          const t = rawTools[i];
          if (!t || !t.name) continue;
          // Origin equality guard
          if (t.origin && currentOrigin && t.origin !== currentOrigin) {
            filteredOut.push({ name: t.name, reason: 'origin_mismatch' });
            continue;
          }
          // Default filter debugging: true
          if (t.annotations && t.annotations.debugging === true && !options.includeDebugging) {
            filteredOut.push({ name: t.name, reason: 'debugging_filtered' });
            continue;
          }
          imperative.push(sanitizeWebMCPTool(t));
        }
      }
    }

    const declarative = sniffDeclarativeWebMCPForms(resolveRoots(options.root_hint));

    return {
      available: imperative.length > 0 || declarative.length > 0,
      hasModelContext: Boolean(mc && typeof mc.getTools === 'function'),
      imperative,
      declarative,
      filteredOut,
    };
  }

  async function executeWebMCP(toolName, args, opts) {
    const options = opts || {};
    const doc = global.document;
    const mc = getDocumentModelContext(doc);
    if (!mc || typeof mc.executeTool !== 'function') {
      return { ok: false, error: { code: 'EMPTY_RESULT', message: 'document.modelContext is unavailable' } };
    }

    // Always obtain a fresh Tool snapshot — NEVER cache across toolchange/navigation
    const tools = await mc.getTools();
    const currentOrigin = global.location ? global.location.origin : '';
    const target = Array.isArray(tools) ? tools.find((t) => t && t.name === toolName) : null;
    if (!target) {
      return { ok: false, error: { code: 'EMPTY_RESULT', message: 'WebMCP tool not found: ' + toolName } };
    }
    if (target.origin && currentOrigin && target.origin !== currentOrigin) {
      return {
        ok: false,
        error: { code: 'SECURITY_BLOCK', message: 'WebMCP tool origin mismatch: ' + target.origin },
      };
    }
    if (target.annotations && target.annotations.debugging === true && !options.includeDebugging) {
      return {
        ok: false,
        error: { code: 'SECURITY_BLOCK', message: 'Refusing to execute debugging WebMCP tool without opt-in' },
      };
    }

    try {
      const execOpts = options.signal ? { signal: options.signal } : {};
      const rawDomString = await mc.executeTool(target, args || {}, execOpts);
      let parsed = rawDomString;
      let parsedJson = false;
      if (typeof rawDomString === 'string') {
        try {
          parsed = JSON.parse(rawDomString);
          parsedJson = true;
        } catch (_) {
          parsed = rawDomString;
        }
      }
      const ann = sanitizeWebMCPTool(target).annotations;
      return {
        ok: true,
        strategy_used: 'webmcp_native',
        tool: target.name,
        parsedJson,
        untrustedContent: ann.untrustedContentHint,
        annotations: ann,
        result: parsed,
      };
    } catch (err) {
      return {
        ok: false,
        error: {
          code: 'EVAL_ERROR',
          message: err && err.message ? err.message : String(err),
          body_head: String(err && err.stack ? err.stack : err).slice(0, 240),
        },
      };
    }
  }

  // ── 13. Visual Ref Overlay (Set-of-Marks Hybrid Vision Fallback) ──────────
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
    if (!doc) {
      return { ok: false, error: 'DOCUMENT_UNAVAILABLE', reason: 'document_unavailable', annotated: 0, truncated: false, refs: [] };
    }
    const host = domGet(doc, 'documentElement') || domGet(doc, 'body');
    if (!host) {
      return { ok: false, error: 'HOST_NOT_FOUND', reason: 'host_not_found', annotated: 0, truncated: false, refs: [] };
    }

    hideOverlay();

    // Auto-populate RefBook if empty so callers can invoke showOverlay() in one step
    if (refToEl.size === 0 && !Array.isArray(options.refs) && options.autoSnapshot !== false) {
      snapshot({
        interactiveOnly: options.interactiveOnly !== false,
        maxTokens: options.maxTokens || 2400,
        root_hint: options.root_hint,
        ignoreModal: options.ignoreModal,
      });
    }

    const maxRefs = Math.max(1, Math.min(Number(options.maxRefs) || 120, 500));
    const filterSet = Array.isArray(options.refs)
      ? new Set(options.refs.map((r) => (String(r).startsWith('@') ? String(r).slice(1) : String(r))))
      : null;

    const vw = Number(global.innerWidth) || 1280;
    const vh = Number(global.innerHeight) || 800;
    const styleCache = new Map();
    const entries = [];

    refToEl.forEach((wr, refKey) => {
      if (filterSet && !filterSet.has(refKey)) return;
      const el = wr && typeof wr.deref === 'function' ? wr.deref() : null;
      if (!el || !isElementNode(el)) return;
      if (getAttr(el, 'data-gps-overlay') === '1') return;
      if (domGet(el, 'isConnected') === false) return;
      const rect = getViewportRect(el, styleCache);
      const inViewport =
        rect.width >= 2 &&
        rect.height >= 2 &&
        rect.bottom >= 0 &&
        rect.right >= 0 &&
        rect.top <= vh &&
        rect.left <= vw;
      if (!inViewport && !options.includeZeroRect) return;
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
    Object.assign(overlay.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483647',
      pointerEvents: 'none',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    });

    const rendered = [];
    for (let i = 0; i < chosen.length; i++) {
      const item = chosen[i];
      const colors = OVERLAY_PALETTE[i % OVERLAY_PALETTE.length];
      const left = Math.max(0, Math.min(vw - 1, item.rect.left));
      const top = Math.max(0, Math.min(vh - 1, item.rect.top));
      const right = Math.max(0, Math.min(vw, item.rect.right));
      const bottom = Math.max(0, Math.min(vh, item.rect.bottom));
      const width = Math.max(2, right - left);
      const height = Math.max(2, bottom - top);

      const box = domCall(doc, 'createElement', 'div');
      domCall(box, 'setAttribute', 'data-gps-overlay', '1');
      domCall(box, 'setAttribute', 'data-gps-box', item.ref);
      Object.assign(box.style, {
        position: 'fixed',
        left: left + 'px',
        top: top + 'px',
        width: width + 'px',
        height: height + 'px',
        border: '2px solid ' + colors.stroke,
        borderRadius: '4px',
        boxSizing: 'border-box',
        boxShadow: '0 0 0 1px rgba(255,255,255,.9)',
        background: colors.fill,
      });

      const badge = domCall(doc, 'createElement', 'div');
      domCall(badge, 'setAttribute', 'data-gps-overlay', '1');
      domCall(badge, 'setAttribute', 'data-gps-badge', item.ref);
      badge.textContent = item.ref;
      Object.assign(badge.style, {
        position: 'fixed',
        left: left + 'px',
        top: Math.max(0, top - 18) + 'px',
        minWidth: '20px',
        height: '18px',
        padding: '0 4px',
        borderRadius: '999px',
        border: '1px solid rgba(255,255,255,.95)',
        background: colors.stroke,
        color: '#ffffff',
        fontSize: '11px',
        fontWeight: '700',
        lineHeight: '18px',
        textAlign: 'center',
      });

      domCall(overlay, 'appendChild', box);
      domCall(overlay, 'appendChild', badge);
      rendered.push({
        ref: item.ref,
        rect: { left: Math.round(left), top: Math.round(top), width: Math.round(width), height: Math.round(height) },
      });
    }

    domCall(host, 'appendChild', overlay);
    return {
      ok: true,
      epochId,
      annotated: rendered.length,
      truncated,
      refs: rendered,
    };
  }

  // ── 14. Page-Side Passive Network Tap + JSON Shape Inference ──────────────
  const SENSITIVE_QUERY_KEY_RE = /^(token|access_token|refresh_token|id_token|sid|session|session_id|sessionid|cookie|auth|authorization|key|api_key|apikey|secret|password|pwd|sig|sign|signature|csrf|xsrf|_csrf|ticket|credential|credentials|st|skey|p_skey|uin)$/i;

  function isSafeJsonIdent(key) {
    return /^[A-Za-z_$][\w$]*$/.test(key);
  }

  function inferShape(value, opts) {
    const options = opts || {};
    const maxDepth = options.maxDepth !== undefined ? options.maxDepth : 6;
    const maxBytes = options.maxBytes !== undefined ? options.maxBytes : 2048;
    const sampleStringLen = options.sampleStringLen !== undefined ? options.sampleStringLen : 80;

    const out = {};
    let bytes = 2;
    let truncated = false;

    function add(pathStr, desc) {
      if (truncated) return false;
      const entryBytes = JSON.stringify(pathStr).length + JSON.stringify(desc).length + 2;
      if (bytes + entryBytes > maxBytes) {
        out['(truncated)'] = 'reached ' + maxBytes + 'B budget';
        truncated = true;
        return false;
      }
      out[pathStr] = desc;
      bytes += entryBytes;
      return true;
    }

    function walk(node, pathStr, depth, seenObjs) {
      if (truncated) return;
      if (node === null) {
        add(pathStr, 'null');
        return;
      }
      const t = typeof node;
      if (t === 'string') {
        add(pathStr, node.length > sampleStringLen ? 'string(len=' + node.length + ')' : 'string');
        return;
      }
      if (t === 'number' || t === 'boolean' || t === 'undefined' || t === 'bigint' || t === 'symbol' || t === 'function') {
        add(pathStr, t);
        return;
      }
      if (seenObjs.has(node)) {
        add(pathStr, '(circular)');
        return;
      }
      seenObjs.add(node);
      if (Array.isArray(node)) {
        if (node.length === 0) {
          add(pathStr, 'array(0)');
          return;
        }
        if (depth >= maxDepth) {
          add(pathStr, 'array(' + node.length + ')');
          return;
        }
        if (!add(pathStr, 'array(' + node.length + ')')) return;
        walk(node[0], pathStr + '[0]', depth + 1, seenObjs);
        return;
      }
      const keys = Object.keys(node);
      if (keys.length === 0) {
        add(pathStr, 'object(empty)');
        return;
      }
      if (depth >= maxDepth) {
        add(pathStr, 'object(keys=' + keys.length + ')');
        return;
      }
      if (!add(pathStr, 'object')) return;
      for (let i = 0; i < keys.length; i++) {
        if (truncated) return;
        const k = keys[i];
        const childPath = isSafeJsonIdent(k) ? pathStr + '.' + k : pathStr + '[' + JSON.stringify(k) + ']';
        walk(node[k], childPath, depth + 1, seenObjs);
      }
    }

    walk(value, '$', 0, new Set());
    return out;
  }

  function sanitizeTapUrl(rawUrl) {
    if (!rawUrl) return '';
    try {
      const base = global.location && global.location.href ? global.location.href : 'https://placeholder.invalid/';
      const u = new URL(String(rawUrl), base);
      u.username = '';
      u.password = '';
      const params = Array.from(u.searchParams.keys());
      for (let i = 0; i < params.length; i++) {
        const k = params[i];
        if (SENSITIVE_QUERY_KEY_RE.test(k)) {
          u.searchParams.set(k, '<redacted>');
        }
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
    const isTextLike = isJsonLike || ct.includes('text') || ct.includes('javascript') || ct.includes('xml');
    if (!isTextLike) return;

    const fullSize = text ? text.length : 0;
    let parsedJson = null;
    let shape = null;
    if (text && isJsonLike && fullSize <= cfg.maxParseBytes) {
      try {
        parsedJson = JSON.parse(text);
        shape = inferShape(parsedJson, cfg.shapeOpts);
      } catch (_) {}
    }

    const entry = {
      url: sanitizeTapUrl(url),
      method: String(method || 'GET').toUpperCase(),
      status: Number(status) || 0,
      contentType: ct.split(';')[0].trim(),
      isJson: shape !== null,
      size: fullSize,
      timestamp: Date.now(),
    };
    if (shape !== null) {
      entry.shape = shape;
    }
    if (cfg.includeBody && text) {
      const trunc = fullSize > cfg.maxBodyBytes;
      entry.body = trunc ? text.slice(0, cfg.maxBodyBytes) : parsedJson !== null ? parsedJson : text;
      if (trunc) {
        entry.bodyTruncated = true;
        entry.bodyFullSize = fullSize;
      }
    }

    if (netTapState.entries.length >= cfg.maxEntries) {
      netTapState.entries.shift();
      netTapState.dropped += 1;
    }
    netTapState.entries.push(entry);
  }

  function netTapStart(opts) {
    const options = opts || {};
    if (netTapState && netTapState.active) {
      return { ok: true, alreadyActive: true, captured: netTapState.entries.length };
    }

    const cfg = {
      maxEntries: Math.max(1, Math.min(Number(options.maxEntries) || 100, 500)),
      maxParseBytes: Math.max(1024, Math.min(Number(options.maxParseBytes) || 1048576, 4194304)),
      maxBodyBytes: Math.max(256, Math.min(Number(options.maxBodyBytes) || 65536, 1048576)),
      includeBody: Boolean(options.includeBody),
      shapeOpts: options.shapeOpts || {},
    };

    const origFetch = typeof global.fetch === 'function' ? global.fetch : null;
    const XHR = global.XMLHttpRequest;
    const xhrProto = XHR && XHR.prototype ? XHR.prototype : null;
    const origXhrOpen = xhrProto && typeof xhrProto.open === 'function' ? xhrProto.open : null;
    const origXhrSend = xhrProto && typeof xhrProto.send === 'function' ? xhrProto.send : null;

    netTapState = {
      active: true,
      cfg,
      entries: [],
      dropped: 0,
      origFetch,
      xhrProto,
      origXhrOpen,
      origXhrSend,
    };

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
            const cloned = res.clone();
            cloned
              .text()
              .then((t) => recordNetTapEntry(res.url || reqUrl, reqMethod, res.status, ct, t, cfg))
              .catch(() => {});
          }
        } catch (_) {}
        return res;
      };
    }

    if (xhrProto && origXhrOpen && origXhrSend) {
      xhrProto.open = function gpsTappedXhrOpen(method, url) {
        try {
          this.__gpsTapMethod = method;
          this.__gpsTapUrl = url;
        } catch (_) {}
        return origXhrOpen.apply(this, arguments);
      };
      xhrProto.send = function gpsTappedXhrSend() {
        const xhr = this;
        try {
          xhr.addEventListener('load', function onGpsXhrLoad() {
            try {
              const ct = typeof xhr.getResponseHeader === 'function' ? xhr.getResponseHeader('content-type') || '' : '';
              const txt = typeof xhr.responseText === 'string' ? xhr.responseText : '';
              recordNetTapEntry(xhr.responseURL || xhr.__gpsTapUrl || '', xhr.__gpsTapMethod || 'GET', xhr.status, ct, txt, cfg);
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
    try {
      if (st.origFetch) global.fetch = st.origFetch;
    } catch (_) {}
    try {
      if (st.xhrProto && st.origXhrOpen) st.xhrProto.open = st.origXhrOpen;
      if (st.xhrProto && st.origXhrSend) st.xhrProto.send = st.origXhrSend;
    } catch (_) {}
    return { ok: true, wasActive: st.active, captured: st.entries.length };
  }

  function netTapDump(opts) {
    const options = opts || {};
    if (!netTapState) {
      return { active: false, count: 0, dropped: 0, entries: [] };
    }
    let list = netTapState.entries.slice();
    if (options.urlIncludes) {
      const needle = String(options.urlIncludes).toLowerCase();
      list = list.filter((e) => e.url.toLowerCase().includes(needle));
    }
    if (options.method) {
      const m = String(options.method).toUpperCase();
      list = list.filter((e) => e.method === m);
    }
    if (options.onlyJson) {
      list = list.filter((e) => e.isJson);
    }
    if (options.shapeOnly !== false) {
      list = list.map((e) => {
        const copy = Object.assign({}, e);
        delete copy.body;
        delete copy.bodyTruncated;
        delete copy.bodyFullSize;
        return copy;
      });
    }
    const dropped = netTapState.dropped;
    if (options.clear) {
      netTapState.entries = [];
      netTapState.dropped = 0;
    }
    return { active: netTapState.active, count: list.length, dropped, entries: list };
  }

  // ── 15. Expose window.__gps ───────────────────────────────────────────────
  const api = {
    version: VERSION,
    get epochId() {
      return epochId;
    },
    resetEpoch,
    // Prototype-safe DOM helpers (exposed for tests & runner.js)
    domGet,
    domCall,
    // Multi-root geometry & resolution
    resolveRoots,
    resolvePrimitive,
    resolveLocator,
    resolveRef,
    getViewportRect,
    getClickPoint: getViewportRect,
    compoundInfoOf,
    // Observation & diff
    snapshot,
    find,
    diff,
    // Visual Ref Overlay (Set-of-Marks hybrid vision fallback)
    showOverlay,
    hideOverlay,
    // Passive Page-Side Network Tap & JSON Shape Inference
    inferShape,
    netTapStart,
    netTapStop,
    netTapDump,
    // 0-Token Fingerprinting & Self-Healing
    fingerprint,
    scoreCandidate,
    audit,
    aim,
    isHashClass,
    isHashId,
    // Optional site DOM hints & read-only aiming guard / stealth lifecycle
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
      try {
        if (global.__gps === api) {
          delete global.__gps;
        }
      } catch (_) {}
      return true;
    },
    // Generic Page Interaction Atoms
    setControlledValue,
    fillRichParagraphs,
    selectOption,
    dispatchMouseSequence,
    waitVisible,
    waitGone,
    waitEnabled,
    settle,
    probeFloatingFeedback,
    // W3C WebMCP
    probeWebMCP,
    executeWebMCP,
  };

  // Mount non-enumerably so Object.keys(window) / for..in scans do not expose __gps
  try {
    Object.defineProperty(global, '__gps', {
      value: api,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  } catch (_) {
    global.__gps = api;
  }
  return api;
})(typeof window !== 'undefined' ? window : globalThis);
