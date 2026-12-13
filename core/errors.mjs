/**
 * WebsiteGPS structured error taxonomy & execution envelopes.
 * Implements the 5 typed error codes with Unix sysexits-aligned exit codes.
 * Errors MUST NEVER be masked as empty lists or '-'.
 */

export const EXIT_CODES = Object.freeze({
  SUCCESS: 0,
  EVAL_ERROR: 1,
  ARGUMENT_ERROR: 2,
  EMPTY_RESULT: 66,
  AUTH_REQUIRED: 77,
  SECURITY_BLOCK: 78,
});

export const ERROR_CODES = Object.freeze({
  ARGUMENT_ERROR: 'ARGUMENT_ERROR',
  EMPTY_RESULT: 'EMPTY_RESULT',
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  SECURITY_BLOCK: 'SECURITY_BLOCK',
  EVAL_ERROR: 'EVAL_ERROR',
});

const CODE_TO_EXIT = Object.freeze({
  [ERROR_CODES.ARGUMENT_ERROR]: EXIT_CODES.ARGUMENT_ERROR,
  [ERROR_CODES.EMPTY_RESULT]: EXIT_CODES.EMPTY_RESULT,
  [ERROR_CODES.AUTH_REQUIRED]: EXIT_CODES.AUTH_REQUIRED,
  [ERROR_CODES.SECURITY_BLOCK]: EXIT_CODES.SECURITY_BLOCK,
  [ERROR_CODES.EVAL_ERROR]: EXIT_CODES.EVAL_ERROR,
});

export class WebsiteGPSError extends Error {
  /**
   * @param {string} code One of ERROR_CODES
   * @param {string} message Human-readable error message
   * @param {{ hint?: string, body_head?: string, outcome?: 'error'|'unknown', retry_policy?: 'as_is'|'check_first'|'never', details?: unknown }} [opts]
   */
  constructor(code, message, opts = {}) {
    super(message);
    this.name = 'WebsiteGPSError';
    this.code = Object.values(ERROR_CODES).includes(code) ? code : ERROR_CODES.EVAL_ERROR;
    this.exitCode = CODE_TO_EXIT[this.code] ?? EXIT_CODES.EVAL_ERROR;
    this.hint = opts.hint;
    this.outcome = opts.outcome === 'unknown' ? 'unknown' : 'error';
    this.retry_policy = opts.retry_policy;
    this.details = opts.details;
    if (opts.body_head !== undefined) {
      this.body_head = String(opts.body_head).slice(0, 240);
    } else if (this.code === ERROR_CODES.EVAL_ERROR) {
      this.body_head = String(message || '').slice(0, 240);
    }
  }

  toEnvelope() {
    const errObj = {
      code: this.code,
      message: this.message,
      outcome: this.outcome,
    };
    if (this.hint) errObj.hint = this.hint;
    if (this.body_head !== undefined) errObj.body_head = this.body_head;
    if (this.retry_policy) errObj.retry_policy = this.retry_policy;
    if (this.details !== undefined) errObj.details = this.details;
    return {
      ok: false,
      exit_code: this.exitCode,
      error: errObj,
    };
  }
}

export function createSuccessEnvelope(data, meta = {}) {
  const envelope = {
    ok: true,
    outcome: 'ok',
    data,
  };
  if (meta.strategy_used) envelope.strategy_used = meta.strategy_used;
  if (meta.fell_back_from) envelope.fell_back_from = meta.fell_back_from;
  if (meta.match_level) envelope.match_level = meta.match_level;
  if (meta.retry_policy) envelope.retry_policy = meta.retry_policy;
  return envelope;
}

export function normalizeError(err) {
  if (err instanceof WebsiteGPSError) return err;
  const msg = err && err.message ? err.message : String(err);
  const stackHead = err && err.stack ? String(err.stack).slice(0, 240) : msg.slice(0, 240);
  return new WebsiteGPSError(ERROR_CODES.EVAL_ERROR, msg, {
    body_head: stackHead,
    outcome: 'error',
  });
}
