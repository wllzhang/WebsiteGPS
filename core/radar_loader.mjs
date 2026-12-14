/**
 * WebsiteGPS core/radar_loader.mjs
 * Zero-dependency browser driver loader & ASI-safe lexical minifier for core/dom_radar.js.
 *
 * Lets Playwright / Puppeteer / CDP / ego-browser drivers inject dom_radar.js directly
 * from disk (0 LLM tokens) with optional safe whitespace/comment minification (~35-45%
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
  'of',
  'instanceof',
  'typeof',
  'void',
  'delete',
  'new',
  'yield',
  'await',
  'else',
  'do',
]);

const REGEX_PRECEDING_PUNCT = new Set(['(', '[', '{', ',', ';', ':', '?', '!', '&', '|', '^', '~', '=', '+', '-', '*', '%', '<', '>']);

function isIdentChar(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
}

/**
 * ASI-safe zero-dependency JS minifier:
 *  - Strips single-line (//) and block (/* * /) comments cleanly
 *  - Preserves strings, template literals (including nested ${...}), and regex literals verbatim
 *  - Preserves line breaks between statements (100% ASI-safe; strips blank lines & indentation)
 *  - Collapses redundant horizontal spaces outside literals without merging tokens or ++ / --
 */
export function minifyBrowserJs(source) {
  const src = String(source || '');
  const len = src.length;
  const out = [];
  let i = 0;

  // Track last significant token to disambiguate regex literal '/' vs division '/'
  let lastTokenKind = 'punct'; // 'punct' | 'ident' | 'number' | 'close' | 'keyword_regex'
  let lastSignificantChar = '';

  // Stack for template literal ${ ... } nesting: each frame tracks open brace count
  const templateBraceStack = [];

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
        return;
      }
      if (ch === '$' && src[i + 1] === '{') {
        emitChar('$');
        emitChar('{');
        i += 2;
        templateBraceStack.push(0);
        lastTokenKind = 'punct';
        lastSignificantChar = '{';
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
      // Trim trailing horizontal spaces before newline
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
      if (!prevOut || prevOut === '\n' || prevOut === ' ') continue;
      const upcoming = src[i];
      if (!upcoming || upcoming === '\n' || upcoming === '\r') continue;
      // Preserve space if omitting it could merge identifiers/numbers, merge + + / - - / / /, or break comments
      const needSpace =
        (isIdentChar(prevOut) && isIdentChar(upcoming)) ||
        (prevOut === '+' && upcoming === '+') ||
        (prevOut === '-' && upcoming === '-') ||
        (prevOut === '/' && (upcoming === '/' || upcoming === '*')) ||
        (prevOut === '<' && upcoming === '!') ||
        (isIdentChar(prevOut) && upcoming === '/') ||
        (prevOut === '}' && isIdentChar(upcoming)) ||
        (prevOut === ')' && isIdentChar(upcoming));
      if (needSpace) {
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
        if (prevOut && prevOut !== '\n' && prevOut !== ' ' && upcoming && isIdentChar(prevOut) && isIdentChar(upcoming)) {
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
      const prevAllowsRegex =
        lastTokenKind === 'punct' ||
        lastTokenKind === 'keyword_regex' ||
        (lastSignificantChar && REGEX_PRECEDING_PUNCT.has(lastSignificantChar));
      if (prevAllowsRegex) {
        // Ensure space after keyword like `return /foo/`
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
        // Regex flags
        while (i < len && /[a-z]/i.test(src[i])) {
          emitChar(src[i]);
          i++;
        }
        lastTokenKind = 'close';
        lastSignificantChar = '/';
        continue;
      }
    }

    // 8. Template expression closing brace '}'
    if (ch === '}' && templateBraceStack.length > 0) {
      const depth = templateBraceStack[templateBraceStack.length - 1];
      if (depth === 0) {
        templateBraceStack.pop();
        emitChar('}');
        i++;
        readTemplateChunk();
        continue;
      }
      templateBraceStack[templateBraceStack.length - 1] = depth - 1;
      emitChar('}');
      i++;
      lastTokenKind = 'close';
      lastSignificantChar = '}';
      continue;
    }
    if (ch === '{' && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1]++;
    }

    // 9. Identifiers / keywords
    if (isIdentChar(ch) && !(ch >= '0' && ch <= '9')) {
      const start = i;
      while (i < len && isIdentChar(src[i])) i++;
      const word = src.slice(start, i);
      for (let k = 0; k < word.length; k++) emitChar(word[k]);
      lastTokenKind = REGEX_PRECEDING_KEYWORDS.has(word) ? 'keyword_regex' : 'ident';
      lastSignificantChar = word[word.length - 1];
      continue;
    }

    // 10. Numbers
    if (ch >= '0' && ch <= '9') {
      const start = i;
      while (i < len && (isIdentChar(src[i]) || src[i] === '.')) i++;
      const num = src.slice(start, i);
      for (let k = 0; k < num.length; k++) emitChar(num[k]);
      lastTokenKind = 'number';
      lastSignificantChar = num[num.length - 1];
      continue;
    }

    // 11. Punctuation / operators
    emitChar(ch);
    i++;
    if (ch === ')' || ch === ']' || ch === '}') {
      lastTokenKind = 'close';
    } else {
      lastTokenKind = 'punct';
    }
    lastSignificantChar = ch;
  }

  // Trim trailing whitespace/newlines
  while (out.length > 0 && (out[out.length - 1] === ' ' || out[out.length - 1] === '\t' || out[out.length - 1] === '\n')) {
    out.pop();
  }
  return out.join('') + '\n';
}

let cachedRaw = null;
let cachedMin = null;
let cachedMtimeMs = -1;

function loadCached() {
  const stat = fs.statSync(RADAR_PATH);
  if (cachedRaw !== null && stat.mtimeMs === cachedMtimeMs) {
    return { raw: cachedRaw, min: cachedMin };
  }
  const raw = fs.readFileSync(RADAR_PATH, 'utf8');
  const min = minifyBrowserJs(raw);
  cachedRaw = raw;
  cachedMin = min;
  cachedMtimeMs = stat.mtimeMs;
  return { raw, min };
}

export function getRadarPath() {
  return RADAR_PATH;
}

export function getRadarSource(opts = {}) {
  const { raw, min } = loadCached();
  return opts.minify ? min : raw;
}

export function getRadarStats() {
  const { raw, min } = loadCached();
  const rawBytes = Buffer.byteLength(raw, 'utf8');
  const minBytes = Buffer.byteLength(min, 'utf8');
  const savingsPct = rawBytes > 0 ? Number((((rawBytes - minBytes) / rawBytes) * 100).toFixed(2)) : 0;
  return {
    path: RADAR_PATH,
    raw_bytes: rawBytes,
    minified_bytes: minBytes,
    savings_pct: savingsPct,
    raw_sha256: crypto.createHash('sha256').update(raw, 'utf8').digest('hex'),
    minified_sha256: crypto.createHash('sha256').update(min, 'utf8').digest('hex'),
  };
}
