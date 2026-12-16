/**
 * WebsiteGPS core/radar_loader.mjs
 * Zero-dependency browser driver loader & ASI-safe lexical minifier for core/dom_radar.js.
 *
 * Lets Playwright / Puppeteer / CDP / ego-browser drivers inject dom_radar.js directly
 * from disk (0 LLM tokens) with optional safe whitespace/comment minification (~29-35%
 * smaller cold-injection payload) and SHA-256 integrity hashing.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const RADAR_PATH = path.join(__dirname, 'dom_radar.js');

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'case',
  'throw',
  'in',
  'instanceof',
  'typeof',
  'void',
  'delete',
  'new',
  'yield',
  'await',
  'else',
  'do',
  'default',
]);

const CONDITION_KEYWORDS = new Set(['if', 'while', 'for', 'with']);
const BLOCK_PRECEDING_KEYWORDS = new Set(['else', 'do', 'try', 'finally']);
const UNICODE_ID_RE = /[\p{ID_Continue}]/u;

function isIdentChar(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36) {
    return true;
  }
  return c > 0x7f && UNICODE_ID_RE.test(ch);
}

function needsSpaceBetween(prevOut, upcoming, lastTokenKind) {
  if (!prevOut || prevOut === '\n' || prevOut === ' ') return false;
  if (!upcoming || upcoming === '\n' || upcoming === '\r') return false;
  if (isIdentChar(prevOut) && isIdentChar(upcoming)) return true;
  if (prevOut === '+' && upcoming === '+') return true;
  if (prevOut === '-' && upcoming === '-') return true;
  if (prevOut === '/' && (upcoming === '/' || upcoming === '*')) return true;
  if (prevOut === '/' && lastTokenKind === 'close' && isIdentChar(upcoming)) return true;
  if (prevOut === '<' && upcoming === '!') return true;
  if (lastTokenKind === 'number' && prevOut >= '0' && prevOut <= '9' && upcoming === '.') return true;
  if (isIdentChar(prevOut) && upcoming === '/') return true;
  if ((prevOut === '}' || prevOut === ')') && isIdentChar(upcoming)) return true;
  return false;
}

/**
 * ASI-safe zero-dependency JS minifier:
 *  - Strips single-line (//) and block (/* * /) comments cleanly
 *  - Preserves strings, template literals (including nested ${...}), and regex literals verbatim
 *  - Handles regex vs division after condition parens, statement blocks, postfix ++/--, Unicode idents
 *  - Preserves line breaks between statements (100% ASI-safe; strips blank lines & indentation)
 *  - Collapses redundant horizontal spaces outside literals without merging tokens or ++ / --
 */
export function minifyBrowserJs(source) {
  const src = String(source || '');
  const len = src.length;
  const out = [];
  let i = 0;

  // Single source of truth for regex-vs-division:
  // 'punct' | 'keyword_regex' => '/' begins a regex literal
  // 'ident' | 'number' | 'close' => '/' is division operator
  let lastTokenKind = 'punct';
  let lastSignificantChar = '';
  let lastWord = '';

  // Paren stack: true if '(' opened a control-statement header (if/while/for/with)
  const parenStack = [];
  // Brace stack: 'block' (statement block) | 'expr' (object literal) | 'template' (${...})
  const braceStack = [];

  const emitChar = (ch) => {
    out.push(ch);
  };

  const peekNonSpaceBack = () => {
    for (let k = out.length - 1; k >= 0; k--) {
      const c = out[k];
      if (c !== ' ' && c !== '\t') return c;
    }
    return '';
  };

  const readTemplateChunk = () => {
    while (i < len) {
      const ch = src[i];
      if (ch === '\\') {
        emitChar(ch);
        if (i + 1 < len) emitChar(src[i + 1]);
        i += 2;
        continue;
      }
      if (ch === '`') {
        emitChar('`');
        i++;
        lastTokenKind = 'close';
        lastSignificantChar = '`';
        lastWord = '';
        return;
      }
      if (ch === '$' && src[i + 1] === '{') {
        emitChar('$');
        emitChar('{');
        i += 2;
        braceStack.push('template');
        lastTokenKind = 'punct';
        lastSignificantChar = '{';
        lastWord = '';
        return;
      }
      emitChar(ch);
      i++;
    }
  };

  while (i < len) {
    const ch = src[i];
    const next = src[i + 1];

    // 1. Line breaks: preserve single '\n' only if current line has non-empty content (ASI-safe)
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && next === '\n') i += 2;
      else i++;
      while (out.length > 0 && (out[out.length - 1] === ' ' || out[out.length - 1] === '\t')) {
        out.pop();
      }
      if (out.length > 0 && out[out.length - 1] !== '\n') {
        emitChar('\n');
      }
      continue;
    }

    // 2. Horizontal whitespace: strip leading line indent; collapse internal runs safely
    if (ch === ' ' || ch === '\t') {
      while (i < len && (src[i] === ' ' || src[i] === '\t')) i++;
      const prevOut = out.length > 0 ? out[out.length - 1] : '';
      const upcoming = src[i];
      if (needsSpaceBetween(prevOut, upcoming, lastTokenKind)) {
        emitChar(' ');
      }
      continue;
    }

    // 3. Single-line comment //
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }

    // 4. Multi-line block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      let sawNewline = false;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n' || src[i] === '\r') sawNewline = true;
        i++;
      }
      if (i < len) i += 2;
      if (sawNewline) {
        while (out.length > 0 && (out[out.length - 1] === ' ' || out[out.length - 1] === '\t')) out.pop();
        if (out.length > 0 && out[out.length - 1] !== '\n') emitChar('\n');
      } else {
        const prevOut = out.length > 0 ? out[out.length - 1] : '';
        const upcoming = src[i];
        if (needsSpaceBetween(prevOut, upcoming, lastTokenKind)) {
          emitChar(' ');
        }
      }
      continue;
    }

    // 5. Strings '...' or "..."
    if (ch === "'" || ch === '"') {
      const quote = ch;
      emitChar(ch);
      i++;
      while (i < len) {
        const c = src[i];
        emitChar(c);
        i++;
        if (c === '\\' && i < len) {
          emitChar(src[i]);
          i++;
        } else if (c === quote) {
          break;
        }
      }
      lastTokenKind = 'close';
      lastSignificantChar = quote;
      lastWord = '';
      continue;
    }

    // 6. Template literal `...`
    if (ch === '`') {
      emitChar('`');
      i++;
      readTemplateChunk();
      continue;
    }

    // 7. Regex literal /.../flags vs division operator '/'
    if (ch === '/') {
      if (lastTokenKind === 'punct' || lastTokenKind === 'keyword_regex') {
        const prevOut = peekNonSpaceBack();
        if (lastTokenKind === 'keyword_regex' && isIdentChar(prevOut) && out[out.length - 1] !== ' ') {
          emitChar(' ');
        }
        emitChar('/');
        i++;
        let inCharClass = false;
        while (i < len) {
          const c = src[i];
          emitChar(c);
          i++;
          if (c === '\\' && i < len) {
            emitChar(src[i]);
            i++;
          } else if (c === '[') {
            inCharClass = true;
          } else if (c === ']') {
            inCharClass = false;
          } else if (c === '/' && !inCharClass) {
            break;
          }
        }
        while (i < len && /[a-z]/i.test(src[i])) {
          emitChar(src[i]);
          i++;
        }
        lastTokenKind = 'close';
        lastSignificantChar = '/';
        lastWord = '';
        continue;
      }
    }

    // 8. Two-char ++ / -- and => tokens
    if ((ch === '+' && next === '+') || (ch === '-' && next === '-')) {
      const isPostfix = lastTokenKind === 'ident' || lastTokenKind === 'number' || lastTokenKind === 'close';
      emitChar(ch);
      emitChar(next);
      i += 2;
      lastTokenKind = isPostfix ? 'close' : 'punct';
      lastSignificantChar = ch + next;
      lastWord = '';
      continue;
    }
    if (ch === '=' && next === '>') {
      emitChar('=');
      emitChar('>');
      i += 2;
      lastTokenKind = 'punct';
      lastSignificantChar = '=>';
      lastWord = '';
      continue;
    }

    // 9. Braces & parentheses with block/condition tracking
    if (ch === '(') {
      parenStack.push(CONDITION_KEYWORDS.has(lastWord) && lastSignificantChar !== '.');
      emitChar('(');
      i++;
      lastTokenKind = 'punct';
      lastSignificantChar = '(';
      lastWord = '';
      continue;
    }
    if (ch === ')') {
      const closedCondition = parenStack.length > 0 ? parenStack.pop() : false;
      emitChar(')');
      i++;
      lastTokenKind = closedCondition ? 'punct' : 'close';
      lastSignificantChar = ')';
      lastWord = '';
      continue;
    }
    if (ch === '{') {
      const isBlock =
        lastSignificantChar === '' ||
        lastSignificantChar === ';' ||
        lastSignificantChar === '{' ||
        lastSignificantChar === '}' ||
        lastSignificantChar === '=>' ||
        lastSignificantChar === ')' ||
        BLOCK_PRECEDING_KEYWORDS.has(lastWord);
      braceStack.push(isBlock ? 'block' : 'expr');
      emitChar('{');
      i++;
      lastTokenKind = 'punct';
      lastSignificantChar = '{';
      lastWord = '';
      continue;
    }
    if (ch === '}') {
      const kind = braceStack.length > 0 ? braceStack.pop() : 'block';
      emitChar('}');
      i++;
      if (kind === 'template') {
        readTemplateChunk();
        continue;
      }
      lastTokenKind = kind === 'block' ? 'punct' : 'close';
      lastSignificantChar = '}';
      lastWord = '';
      continue;
    }

    // 10. Identifiers / keywords (ASCII + Unicode ID_Continue)
    if (isIdentChar(ch) && !(ch >= '0' && ch <= '9')) {
      const start = i;
      while (i < len && isIdentChar(src[i])) i++;
      const word = src.slice(start, i);
      for (let k = 0; k < word.length; k++) emitChar(word[k]);
      const isPropAccess = lastSignificantChar === '.';
      lastTokenKind = !isPropAccess && REGEX_PRECEDING_KEYWORDS.has(word) ? 'keyword_regex' : 'ident';
      lastSignificantChar = word[word.length - 1];
      lastWord = isPropAccess ? '' : word;
      continue;
    }

    // 11. Numbers
    if (ch >= '0' && ch <= '9') {
      const start = i;
      while (i < len && (isIdentChar(src[i]) || src[i] === '.')) i++;
      const num = src.slice(start, i);
      for (let k = 0; k < num.length; k++) emitChar(num[k]);
      lastTokenKind = 'number';
      lastSignificantChar = num[num.length - 1];
      lastWord = '';
      continue;
    }

    // 12. Other punctuation / operators
    emitChar(ch);
    i++;
    lastTokenKind = ch === ']' ? 'close' : 'punct';
    lastSignificantChar = ch;
    lastWord = '';
  }

  while (out.length > 0 && (out[out.length - 1] === ' ' || out[out.length - 1] === '\t' || out[out.length - 1] === '\n')) {
    out.pop();
  }
  return out.join('') + '\n';
}

let cacheEntry = null;

function loadCached(opts = {}) {
  const stat = fs.statSync(RADAR_PATH);
  const needsMin = Boolean(opts.needMin);
  const needsHash = Boolean(opts.needHash);

  if (
    !cacheEntry ||
    cacheEntry.mtimeMs !== stat.mtimeMs ||
    cacheEntry.size !== stat.size ||
    cacheEntry.ctimeMs !== stat.ctimeMs
  ) {
    const raw = fs.readFileSync(RADAR_PATH, 'utf8');
    cacheEntry = {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      ctimeMs: stat.ctimeMs,
      raw,
      rawBytes: Buffer.byteLength(raw, 'utf8'),
      min: null,
      minBytes: 0,
      rawSha256: null,
      minSha256: null,
    };
  }

  if (needsMin && cacheEntry.min === null) {
    cacheEntry.min = minifyBrowserJs(cacheEntry.raw);
    cacheEntry.minBytes = Buffer.byteLength(cacheEntry.min, 'utf8');
  }
  if (needsHash) {
    if (cacheEntry.rawSha256 === null) {
      cacheEntry.rawSha256 = crypto.createHash('sha256').update(cacheEntry.raw, 'utf8').digest('hex');
    }
    if (cacheEntry.min !== null && cacheEntry.minSha256 === null) {
      cacheEntry.minSha256 = crypto.createHash('sha256').update(cacheEntry.min, 'utf8').digest('hex');
    }
  }
  return cacheEntry;
}

const DOM_HINT_KEYS = [
  'overlay_containers',
  'aria_hidden_visible_wrappers',
  'disabled_classes',
  'feedback_classes',
  'hash_class_prefixes',
];

export function hasDomHints(domHints) {
  if (!domHints || typeof domHints !== 'object' || Array.isArray(domHints)) return false;
  return DOM_HINT_KEYS.some((k) => Array.isArray(domHints[k]) && domHints[k].some((s) => typeof s === 'string' && s.trim()));
}

export function buildRadarConfigureScript(domHints) {
  if (!hasDomHints(domHints)) return '';
  return `;(function(g){if(g&&typeof g.configure==='function')g.configure(${JSON.stringify(domHints)});})(typeof window!=='undefined'?window.__gps:globalThis.__gps);\n`;
}

export function getRadarPath() {
  return RADAR_PATH;
}

export function getRadarSource(opts = {}) {
  const wantMin = Boolean(opts.minify);
  const entry = loadCached({ needMin: wantMin });
  const base = wantMin ? entry.min : entry.raw;
  const domHints = opts.domHints ?? opts.dom_hints ?? null;
  if (!hasDomHints(domHints)) return base;
  return base + buildRadarConfigureScript(domHints);
}

export function getRadarStats() {
  const entry = loadCached({ needMin: true, needHash: true });
  const savingsPct =
    entry.rawBytes > 0 ? Number((((entry.rawBytes - entry.minBytes) / entry.rawBytes) * 100).toFixed(2)) : 0;
  return {
    path: RADAR_PATH,
    raw_bytes: entry.rawBytes,
    minified_bytes: entry.minBytes,
    savings_pct: savingsPct,
    raw_sha256: entry.rawSha256,
    minified_sha256: entry.minSha256,
  };
}
