/**
 * WebsiteGPS core/trace.mjs
 * Local JSONL execution trajectory schema (0700/0600), automatic redaction,
 * %var% placeholder stripping, and deterministic Lean Path noise stripping
 * (grounded in Trace2Skill + agent-workflow-memory).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  ensurePrivateDir,
  getDefaultWorkspaceDir,
  isProtectedSkillPath,
  stripRuntimeVars,
  writePrivateFile,
} from './healer.mjs';
import { ERROR_CODES, WebsiteGPSError } from './errors.mjs';

const NOISE_ACTIONS = new Set([
  'scroll',
  'scroll_to',
  'noop',
  'wait_noop',
  'hover_noop',
  'mousemove',
  'mouse_move',
  'sleep',
  'screenshot',
  'cookie_dismiss',
  'dismiss_banner',
]);

const COOKIE_BANNER_TEXT_RE =
  /^(?:accept all|accept cookies|reject all|agree|got it|同意并继续|接受全部|我知道了|关闭广告)$/i;

const SECRET_KEY_RE = /password|passwd|secret|token|cookie|authorization|otp|sms_code/i;

const SECRET_VALUE_RE =
  /(?:-----BEGIN\s+(?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|(?:Authorization\s*:\s*)?(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}|Cookie\s*:\s*[^\n"']{8,}|\b(?:sessionid|session_id|csrftoken|access_token|refresh_token|auth_token|SESSDATA|BDUSS)\s*=\s*[A-Za-z0-9._-]{8,}|\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{16,})\b)/i;

export function getTracesDir(workspaceDir) {
  const ws = workspaceDir || getDefaultWorkspaceDir();
  return path.join(ws, 'traces');
}

/**
 * Redact sensitive credentials, password values, and concrete runtime vars from a trace event.
 */
export function redactTraceEvent(event, runtimeVars = {}) {
  if (!event || typeof event !== 'object') return event;
  const scrubbed = stripRuntimeVars(event, runtimeVars);

  function scrubDeep(val, keyName = '') {
    if (typeof val === 'string') {
      if (SECRET_KEY_RE.test(keyName)) {
        return '••••••••';
      }
      if (SECRET_VALUE_RE.test(val)) {
        return '[REDACTED_SECRET]';
      }
      return val;
    }
    if (Array.isArray(val)) return val.map((item) => scrubDeep(item, keyName));
    if (val && typeof val === 'object') {
      const next = {};
      for (const [k, v] of Object.entries(val)) {
        next[k] = scrubDeep(v, k);
      }
      return next;
    }
    return val;
  }

  const out = scrubDeep(scrubbed);
  const autoComplete = String(out.autocomplete || (out.fingerprint && out.fingerprint.stableAttrs?.autocomplete) || '');
  const isSensitiveField =
    out.input_type === 'password' ||
    /(?:current-password|new-password|one-time-code)/i.test(autoComplete) ||
    SECRET_KEY_RE.test(String(out.param_name || '')) ||
    SECRET_KEY_RE.test(String(out.locator_name || ''));
  if (isSensitiveField && typeof out.value === 'string') {
    out.value = '••••••••';
  }
  return out;
}

/**
 * Write a complete trajectory array as private JSONL (0700 dir / 0600 file).
 */
export function writeTraceFile(tracePath, events, opts = {}) {
  if (!Array.isArray(events)) {
    throw new WebsiteGPSError(ERROR_CODES.ARGUMENT_ERROR, 'Trace events must be an array');
  }
  const abs = path.resolve(tracePath);
  if (isProtectedSkillPath(abs)) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Refusing to write trace file inside protected read-only skill path: ${abs}`
    );
  }
  const runtimeVars = opts.vars || {};
  const lines = events.map((ev) => JSON.stringify(redactTraceEvent(ev, runtimeVars)));
  writePrivateFile(abs, lines.join('\n') + (lines.length ? '\n' : ''));
  return { tracePath: abs, count: lines.length };
}

/**
 * Append a single trace event to a private JSONL file (0700/0600).
 */
export function appendTraceEvent(tracePath, event, opts = {}) {
  const abs = path.resolve(tracePath);
  if (isProtectedSkillPath(abs)) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Refusing to append trace file inside protected read-only skill path: ${abs}`
    );
  }
  ensurePrivateDir(path.dirname(abs));
  const clean = redactTraceEvent(event, opts.vars || {});
  fs.appendFileSync(abs, JSON.stringify(clean) + '\n', { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(abs, 0o600);
  } catch {
    // Best effort on Windows ACL filesystems
  }
  return clean;
}

/**
 * Parse a JSONL trajectory file strictly, raising EVAL_ERROR (with body_head) on malformed lines.
 */
export function readTraceFile(tracePath) {
  if (!fs.existsSync(tracePath)) {
    throw new WebsiteGPSError(ERROR_CODES.EMPTY_RESULT, `Trace file not found: ${tracePath}`);
  }
  const raw = fs.readFileSync(tracePath, 'utf8');
  const events = [];
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const obj = JSON.parse(line);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        throw new Error('Trace line must be a JSON object');
      }
      events.push(obj);
    } catch (err) {
      throw new WebsiteGPSError(
        ERROR_CODES.EVAL_ERROR,
        `Malformed JSONL at ${tracePath}:${i + 1}: ${err.message}`,
        { body_head: line.slice(0, 240) }
      );
    }
  }
  return events;
}

function isNoiseEvent(ev) {
  if (!ev || typeof ev !== 'object') return true;
  if (ev.noise === true || ev.category === 'cookie_banner' || ev.category === 'onboarding') return true;
  const action = String(ev.action || ev.type || '').toLowerCase();
  if (NOISE_ACTIONS.has(action)) return true;
  if (action === 'click') {
    const label = String(ev.target_text || ev.aria_name || (ev.fingerprint && ev.fingerprint.text) || '').trim();
    if (label && COOKIE_BANNER_TEXT_RE.test(label) && ev.keep !== true) {
      return true;
    }
  }
  return false;
}

function targetIdentityKey(ev) {
  if (ev.locator_name) return `name:${ev.locator_name}`;
  if (ev.locator) return `loc:${JSON.stringify(ev.locator)}`;
  if (ev.selector) return `sel:${ev.selector}`;
  if (ev.ref) return `ref:${ev.ref}`;
  if (ev.param_name) return `param:${ev.param_name}`;
  if (ev.role || ev.aria_name || ev.target_text) {
    return `aria:${ev.role || ''}|${ev.aria_name || ''}|${ev.target_text || ''}`;
  }
  if (ev.fingerprint && typeof ev.fingerprint === 'object') {
    const fp = ev.fingerprint;
    const fpSig = [
      fp.tag || '',
      fp.role || '',
      fp.id || '',
      fp.stableAttrs ? JSON.stringify(fp.stableAttrs) : '',
      fp.ariaName || fp.text || '',
    ].join('|');
    if (fpSig.replace(/\|/g, '')) return `fp:${fpSig}`;
  }
  return null;
}

/**
 * Deterministic Lean Path extraction (Trace2Skill + agent-workflow-memory):
 *  1. Strip scroll/noop/cookie-banner/onboarding noise events
 *  2. Strip failed dead-end attempts (ok === false / outcome === 'error')
 *  3. Collapse consecutive redundant navigations to the same URL
 *  4. Collapse consecutive fills/types on the exact same identified target (keeping last valid value)
 *  5. Remove dead-end back-and-forth navigation detours (A -> B [no actions] -> A)
 */
export function extractLeanPath(rawEvents) {
  const dropped = {
    noise: 0,
    failed_retries: 0,
    redundant_nav: 0,
    collapsed_fills: 0,
    detours: 0,
  };

  // Pass 1: remove noise & failed attempts
  const filtered = [];
  for (const ev of rawEvents || []) {
    if (isNoiseEvent(ev)) {
      dropped.noise++;
      continue;
    }
    if (ev.ok === false || ev.outcome === 'error') {
      dropped.failed_retries++;
      continue;
    }
    filtered.push(ev);
  }

  // Pass 2: collapse consecutive duplicate navigations & repeated fills on same identified target
  const compacted = [];
  for (const ev of filtered) {
    const action = String(ev.action || ev.type || '').toLowerCase();
    const prev = compacted[compacted.length - 1];
    const prevAction = prev ? String(prev.action || prev.type || '').toLowerCase() : '';

    if (action === 'navigate' && prevAction === 'navigate' && ev.url && prev.url === ev.url) {
      dropped.redundant_nav++;
      continue;
    }

    if (
      (action === 'fill' || action === 'type' || action === 'rich_fill') &&
      (prevAction === 'fill' || prevAction === 'type' || prevAction === 'rich_fill') &&
      ev.url === prev.url
    ) {
      const curKey = targetIdentityKey(ev);
      const prevKey = targetIdentityKey(prev);
      if (curKey && prevKey && curKey === prevKey) {
        compacted[compacted.length - 1] = ev;
        dropped.collapsed_fills++;
        continue;
      }
    }

    compacted.push(ev);
  }

  // Pass 3: strip zero-action navigation detours: navigate(A) -> navigate(B) -> navigate(A)
  const lean = [];
  for (let i = 0; i < compacted.length; i++) {
    const cur = compacted[i];
    const curAct = String(cur.action || cur.type || '').toLowerCase();
    const prev = lean[lean.length - 1];
    const next = compacted[i + 1];
    if (
      curAct === 'navigate' &&
      prev &&
      String(prev.action || prev.type || '').toLowerCase() === 'navigate' &&
      next &&
      String(next.action || next.type || '').toLowerCase() === 'navigate' &&
      prev.url === next.url &&
      cur.url !== prev.url
    ) {
      dropped.detours++;
      i++; // also skip the redundant return navigate(A)
      continue;
    }
    lean.push(cur);
  }

  return {
    events: lean,
    stats: {
      raw_count: (rawEvents || []).length,
      lean_count: lean.length,
      dropped,
    },
  };
}
