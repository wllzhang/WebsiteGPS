/**
 * WebsiteGPS core/radar_loader.mjs
 * Zero-dependency browser driver loader & ASI-safe lexical minifier for core/dom_radar.js.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RADAR_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dom_radar.js');
const REGEX_KW = new Set(['return', 'case', 'throw', 'in', 'instanceof', 'typeof', 'void', 'delete', 'new', 'yield', 'await', 'else', 'do', 'default']);
const COND_KW = new Set(['if', 'while', 'for', 'with']);
const BLOCK_KW = new Set(['else', 'do', 'try', 'finally']);
const UNICODE_ID_RE = /[\p{ID_Continue}]/u;
const DOM_HINT_KEYS = ['overlay_containers', 'aria_hidden_visible_wrappers', 'disabled_classes', 'feedback_classes', 'hash_class_prefixes'];

function isIdentChar(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36 || (c > 0x7f && UNICODE_ID_RE.test(ch));
}

function needsSpaceBetween(prev, up, lastKind) {
  if (!prev || prev === '\n' || prev === ' ' || !up || up === '\n' || up === '\r') return false;
  if (isIdentChar(prev) && (isIdentChar(up) || up === '/')) return true;
  if ((prev === '+' && up === '+') || (prev === '-' && up === '-') || (prev === '<' && up === '!')) return true;
  if (prev === '/' && (up === '/' || up === '*' || (lastKind === 'close' && isIdentChar(up)))) return true;
  if (lastKind === 'number' && prev >= '0' && prev <= '9' && up === '.') return true;
  return (prev === '}' || prev === ')') && isIdentChar(up);
}

export function minifyBrowserJs(source) {
  const src = String(source || '');
  const len = src.length;
  const out = [];
  let i = 0; let lastKind = 'punct'; let lastSig = ''; let lastWord = '';
  const parenStack = []; const braceStack = [];
  const trimEnd = () => { while (out.length && (out[out.length - 1] === ' ' || out[out.length - 1] === '\t')) out.pop(); };
  const peekBack = () => { for (let k = out.length - 1; k >= 0; k--) if (out[k] !== ' ' && out[k] !== '\t') return out[k]; return ''; };
  const setTok = (k, s, w = '') => { lastKind = k; lastSig = s; lastWord = w; };

  const readTpl = () => {
    while (i < len) {
      const ch = src[i];
      if (ch === '\\') { out.push(ch); if (i + 1 < len) out.push(src[i + 1]); i += 2; }
      else if (ch === '`') { out.push('`'); i++; setTok('close', '`'); return; }
      else if (ch === '$' && src[i + 1] === '{') { out.push('$', '{'); i += 2; braceStack.push('template'); setTok('punct', '{'); return; }
      else { out.push(ch); i++; }
    }
  };

  while (i < len) {
    const ch = src[i]; const next = src[i + 1];
    if (ch === '\r' || ch === '\n') {
      i += ch === '\r' && next === '\n' ? 2 : 1; trimEnd();
      if (out.length && out[out.length - 1] !== '\n') out.push('\n');
    } else if (ch === ' ' || ch === '\t') {
      while (i < len && (src[i] === ' ' || src[i] === '\t')) i++;
      if (needsSpaceBetween(out[out.length - 1] || '', src[i], lastKind)) out.push(' ');
    } else if (ch === '/' && next === '/') {
      i += 2; while (i < len && src[i] !== '\n' && src[i] !== '\r') i++;
    } else if (ch === '/' && next === '*') {
      i += 2; let nl = false;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n' || src[i] === '\r') nl = true; i++; }
      if (i < len) i += 2;
      if (nl) { trimEnd(); if (out.length && out[out.length - 1] !== '\n') out.push('\n'); }
      else if (needsSpaceBetween(out[out.length - 1] || '', src[i], lastKind)) out.push(' ');
    } else if (ch === "'" || ch === '"') {
      out.push(ch); i++;
      while (i < len) { const c = src[i++]; out.push(c); if (c === '\\' && i < len) out.push(src[i++]); else if (c === ch) break; }
      setTok('close', ch);
    } else if (ch === '`') {
      out.push('`'); i++; readTpl();
    } else if (ch === '/' && (lastKind === 'punct' || lastKind === 'keyword_regex')) {
      if (lastKind === 'keyword_regex' && isIdentChar(peekBack()) && out[out.length - 1] !== ' ') out.push(' ');
      out.push('/'); i++; let inC = false;
      while (i < len) { const c = src[i++]; out.push(c); if (c === '\\' && i < len) out.push(src[i++]); else if (c === '[') inC = true; else if (c === ']') inC = false; else if (c === '/' && !inC) break; }
      while (i < len && /[a-z]/i.test(src[i])) out.push(src[i++]);
      setTok('close', '/');
    } else if ((ch === '+' && next === '+') || (ch === '-' && next === '-')) {
      const post = lastKind === 'ident' || lastKind === 'number' || lastKind === 'close';
      out.push(ch, next); i += 2; setTok(post ? 'close' : 'punct', ch + next);
    } else if (ch === '=' && next === '>') {
      out.push('=', '>'); i += 2; setTok('punct', '=>');
    } else if (ch === '(') {
      parenStack.push(COND_KW.has(lastWord) && lastSig !== '.'); out.push('('); i++; setTok('punct', '(');
    } else if (ch === ')') {
      const cond = parenStack.length ? parenStack.pop() : false; out.push(')'); i++; setTok(cond ? 'punct' : 'close', ')');
    } else if (ch === '{') {
      const blk = lastSig === '' || ';{}=>)'.includes(lastSig) || lastSig === '=>' || BLOCK_KW.has(lastWord);
      braceStack.push(blk ? 'block' : 'expr'); out.push('{'); i++; setTok('punct', '{');
    } else if (ch === '}') {
      const kind = braceStack.length ? braceStack.pop() : 'block'; out.push('}'); i++;
      if (kind === 'template') readTpl(); else setTok(kind === 'block' ? 'punct' : 'close', '}');
    } else if (isIdentChar(ch) && !(ch >= '0' && ch <= '9')) {
      const s = i; while (i < len && isIdentChar(src[i])) i++;
      const w = src.slice(s, i); out.push(w);
      const prop = lastSig === '.';
      setTok(!prop && REGEX_KW.has(w) ? 'keyword_regex' : 'ident', w[w.length - 1], prop ? '' : w);
    } else if (ch >= '0' && ch <= '9') {
      const s = i; while (i < len && (isIdentChar(src[i]) || src[i] === '.')) i++;
      const n = src.slice(s, i); out.push(n); setTok('number', n[n.length - 1]);
    } else {
      out.push(ch); i++; setTok(ch === ']' ? 'close' : 'punct', ch);
    }
  }
  while (out.length && (out[out.length - 1] === ' ' || out[out.length - 1] === '\t' || out[out.length - 1] === '\n')) out.pop();
  return out.join('') + '\n';
}

let cacheEntry = null;
function loadCached(opts = {}) {
  const stat = fs.statSync(RADAR_PATH);
  if (!cacheEntry || cacheEntry.mtimeMs !== stat.mtimeMs || cacheEntry.size !== stat.size || cacheEntry.ctimeMs !== stat.ctimeMs) {
    const raw = fs.readFileSync(RADAR_PATH, 'utf8');
    cacheEntry = { mtimeMs: stat.mtimeMs, size: stat.size, ctimeMs: stat.ctimeMs, raw, rawBytes: Buffer.byteLength(raw, 'utf8'), min: null, minBytes: 0, rawSha256: null, minSha256: null };
  }
  if (opts.needMin && cacheEntry.min === null) {
    cacheEntry.min = minifyBrowserJs(cacheEntry.raw);
    cacheEntry.minBytes = Buffer.byteLength(cacheEntry.min, 'utf8');
  }
  if (opts.needHash) {
    cacheEntry.rawSha256 ??= crypto.createHash('sha256').update(cacheEntry.raw, 'utf8').digest('hex');
    if (cacheEntry.min !== null) cacheEntry.minSha256 ??= crypto.createHash('sha256').update(cacheEntry.min, 'utf8').digest('hex');
  }
  return cacheEntry;
}

export const hasDomHints = (h) => Boolean(h && typeof h === 'object' && !Array.isArray(h) && DOM_HINT_KEYS.some((k) => Array.isArray(h[k]) && h[k].some((s) => typeof s === 'string' && s.trim())));
export const buildRadarConfigureScript = (h) => (hasDomHints(h) ? `;(function(g){if(g&&typeof g.configure==='function')g.configure(${JSON.stringify(h)});})(typeof window!=='undefined'?window.__gps:globalThis.__gps);\n` : '');
export function loadSiteDomHints(sitesDir, siteId) {
  const clean = String(siteId || '').trim().replace(/^\/+|\/+$/g, '');
  if (!clean) return null;
  const p = path.join(sitesDir, ...clean.split('/'), 'selectors.json');
  if (!fs.existsSync(p)) return null;
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  return hasDomHints(d?.dom_hints) ? d.dom_hints : null;
}
export const getRadarPath = () => RADAR_PATH;
export function getRadarSource(opts = {}) {
  const entry = loadCached({ needMin: Boolean(opts.minify) });
  const base = opts.minify ? entry.min : entry.raw;
  const domHints = opts.domHints ?? opts.dom_hints ?? null;
  return hasDomHints(domHints) ? base + buildRadarConfigureScript(domHints) : base;
}
export function getRadarStats() {
  const e = loadCached({ needMin: true, needHash: true });
  return {
    path: RADAR_PATH, raw_bytes: e.rawBytes, minified_bytes: e.minBytes,
    savings_pct: e.rawBytes > 0 ? Number((((e.rawBytes - e.minBytes) / e.rawBytes) * 100).toFixed(2)) : 0,
    raw_sha256: e.rawSha256, minified_sha256: e.minSha256,
  };
}
