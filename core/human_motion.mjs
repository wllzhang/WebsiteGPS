/**
 * WebsiteGPS core/human_motion.mjs
 * Zero-dependency, cross-platform, driver-agnostic behavioral motion & cadence slice.
 *
 * Pure mathematical planners + thin adapter executor that feed any native input
 * driver (Playwright, Ego Lite, Puppeteer, raw CDP, or OS GUI drivers) so actions
 * run with native `isTrusted: true` events while staying completely decoupled from
 * any specific browser engine.
 *
 * Implements:
 *  - Cubic Bezier pointer arcs + Fitts' Law log-normal duration + minimum-jerk velocity
 *    + low-frequency hand wobble + optional overshoot & corrective sub-movement
 *  - Natural click target sampling inside dom_radar `rect` bounds (never dead-center robotic)
 *  - Cross-OS whole-notch mouse wheel physics (macOS 40px / Windows 100px / Linux 120px)
 *  - CHI 2018 keystroke dynamics (hand alternation, word-start pauses, log-normal gaps)
 *    + mixed CJK/ASCII natural IME phrase chunking
 *  - Stateful driver-agnostic executor (`createMotionDriver`) with zero (0,0) teleport
 */

export const FRAME_MS = 1000 / 60;
const PEAK_RANGE = [0.22, 0.38];

export const HUMAN_PRESETS = Object.freeze({
  default: Object.freeze({
    typing_delay: 95,
    typing_delay_spread: 45,
    typing_pause_chance: 0.12,
    typing_pause_range: [220, 680],
    key_hold: [45, 130],
    phrase_pause_range: [110, 340],
    punct_pause_range: [280, 680],
    field_switch_delay: [450, 1050],
    mouse_time_base: 140,
    mouse_time_per_bit: 62,
    mouse_time_spread: 0.28,
    mouse_min_steps: 4,
    mouse_max_steps: 26,
    mouse_wobble_max: 1.6,
    mouse_overshoot_chance: 0.35,
    mouse_overshoot_px: [2, 6],
    click_aim_delay_input: [55, 135],
    click_aim_delay_button: [75, 185],
    click_hold_input: [40, 95],
    click_hold_button: [55, 145],
    click_input_x_range: [0.08, 0.32],
    click_button_x_range: [0.24, 0.76],
    click_y_range: [0.26, 0.74],
    scroll_notch_px: 0,
    scroll_pause_fast: [28, 72],
    scroll_pause_slow: [85, 210],
    scroll_overshoot_chance: 0.1,
    scroll_settle_delay: [220, 460],
    initial_cursor_x: [380, 720],
    initial_cursor_y: [45, 72],
  }),
  careful: Object.freeze({
    typing_delay: 155,
    typing_delay_spread: 68,
    typing_pause_chance: 0.18,
    typing_pause_range: [320, 950],
    key_hold: [60, 165],
    phrase_pause_range: [180, 480],
    punct_pause_range: [420, 980],
    field_switch_delay: [750, 1500],
    mouse_time_base: 200,
    mouse_time_per_bit: 82,
    mouse_time_spread: 0.32,
    mouse_min_steps: 6,
    mouse_max_steps: 38,
    mouse_wobble_max: 1.9,
    mouse_overshoot_chance: 0.4,
    mouse_overshoot_px: [3, 8],
    click_aim_delay_input: [90, 200],
    click_aim_delay_button: [120, 270],
    click_hold_input: [55, 125],
    click_hold_button: [75, 175],
    click_input_x_range: [0.08, 0.30],
    click_button_x_range: [0.24, 0.76],
    click_y_range: [0.26, 0.74],
    scroll_notch_px: 0,
    scroll_pause_fast: [45, 105],
    scroll_pause_slow: [130, 310],
    scroll_overshoot_chance: 0.14,
    scroll_settle_delay: [320, 680],
    initial_cursor_x: [380, 720],
    initial_cursor_y: [45, 72],
  }),
  fast: Object.freeze({
    typing_delay: 55,
    typing_delay_spread: 25,
    typing_pause_chance: 0.06,
    typing_pause_range: [120, 320],
    key_hold: [28, 78],
    phrase_pause_range: [65, 180],
    punct_pause_range: [140, 340],
    field_switch_delay: [220, 520],
    mouse_time_base: 90,
    mouse_time_per_bit: 42,
    mouse_time_spread: 0.22,
    mouse_min_steps: 3,
    mouse_max_steps: 18,
    mouse_wobble_max: 1.2,
    mouse_overshoot_chance: 0.2,
    mouse_overshoot_px: [2, 4],
    click_aim_delay_input: [30, 80],
    click_aim_delay_button: [40, 105],
    click_hold_input: [25, 65],
    click_hold_button: [35, 90],
    click_input_x_range: [0.10, 0.34],
    click_button_x_range: [0.26, 0.74],
    click_y_range: [0.28, 0.72],
    scroll_notch_px: 0,
    scroll_pause_fast: [18, 48],
    scroll_pause_slow: [55, 130],
    scroll_overshoot_chance: 0.06,
    scroll_settle_delay: [120, 260],
    initial_cursor_x: [380, 720],
    initial_cursor_y: [45, 72],
  }),
});

export function resolveHumanConfig(preset = 'default', overrides = {}) {
  const key = String(preset || 'default').toLowerCase();
  const base = HUMAN_PRESETS[key] || HUMAN_PRESETS.default;
  return { ...base, ...overrides };
}

/** Optional deterministic PRNG (Mulberry32) for reproducible testing. */
export function createSeededRng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getRng(opts) {
  if (opts && typeof opts.rng === 'function') return opts.rng;
  if (opts && opts.seed !== undefined && opts.seed !== null) return createSeededRng(opts.seed);
  return Math.random;
}

export function rand(min, max, rng = Math.random) {
  return min + rng() * (max - min);
}

export function randRange([min, max], rng = Math.random) {
  return rand(min, max, rng);
}

export function randIntRange([min, max], rng = Math.random) {
  return Math.floor(rand(min, max + 1, rng));
}

function randNormal(rng = Math.random) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

export function randLognormal(median, sigma = 0.3, rng = Math.random) {
  const safeMedian = Math.max(1, Number(median) || 1);
  const safeSigma = Math.max(0, Number(sigma) || 0);
  if (safeSigma === 0) return safeMedian;
  return safeMedian * Math.exp(safeSigma * randNormal(rng));
}

export function randLog([lo, hi], rng = Math.random) {
  const a = Math.max(1, lo);
  const b = Math.max(a + 1, hi);
  const median = Math.sqrt(a * b);
  const sigma = Math.log(b / a) / (2 * 1.645);
  const v = randLognormal(median, sigma, rng);
  return Math.max(a * 0.6, Math.min(b * 1.4, v));
}

export function sleep(ms) {
  const safe = Math.max(0, Math.round(ms));
  return new Promise((resolve) => setTimeout(resolve, safe));
}

// ── Mouse Trajectory Math (Bezier + Fitts' Law + Minimum-Jerk + Wobble) ─────

export function bezier(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const uu = u * u;
  const uuu = uu * u;
  const tt = t * t;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

export function randomControlPoints(start, end, curvature = 0.14, rng = Math.random) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  const px = -dy / (dist || 1);
  const py = dx / (dist || 1);
  const bias1 = rand(-curvature, curvature, rng) * dist;
  // Most natural hand arcs bend consistently to one side rather than forming an S-curve.
  const bias2 = rng() < 0.8 ? bias1 * rand(0.2, 1.2, rng) : rand(-curvature, curvature, rng) * dist;
  return [
    { x: start.x + dx * 0.25 + px * bias1, y: start.y + dy * 0.25 + py * bias1 },
    { x: start.x + dx * 0.75 + px * bias2, y: start.y + dy * 0.75 + py * bias2 },
  ];
}

function progressCurve(peak) {
  const k = Math.log(0.5) / Math.log(peak);
  return (t) => {
    const u = Math.pow(Math.max(0, Math.min(1, t)), k);
    return u * u * u * (10 - 15 * u + 6 * u * u);
  };
}

export function strokeDuration(dist, cfg = HUMAN_PRESETS.default, rng = Math.random) {
  const median = cfg.mouse_time_base + cfg.mouse_time_per_bit * Math.log2(1 + dist / 8);
  return Math.max(FRAME_MS * 2, randLognormal(median, cfg.mouse_time_spread, rng));
}

/**
 * Plan pointer waypoints `{ x, y, dtMs }[]` from (sx, sy) to (ex, ey).
 * Always lands on exact rounded (ex, ey) when dist >= 0.5px.
 */
export function planMouseStroke(sx, sy, ex, ey, cfg = HUMAN_PRESETS.default, opts = {}) {
  const rng = getRng(opts);
  const dist = Math.hypot(ex - sx, ey - sy);
  if (dist < 0.5) return [];

  const total = opts.duration ?? strokeDuration(dist, cfg, rng);
  const n = Math.max(
    1,
    Math.trunc(
      Math.max(cfg.mouse_min_steps, Math.min(cfg.mouse_max_steps, Math.round(total / (FRAME_MS * 1.25))))
    )
  );

  const start = { x: sx, y: sy };
  const end = { x: ex, y: ey };
  const [cp1, cp2] = randomControlPoints(start, end, 0.13, rng);
  const curve = progressCurve(rand(PEAK_RANGE[0], PEAK_RANGE[1], rng));
  const ux = (ex - sx) / dist;
  const uy = (ey - sy) / dist;
  const amp = Math.min(cfg.mouse_wobble_max, dist * 0.02) * rand(-1, 1, rng);
  const waves = rand(0.5, 1.5, rng);
  const phase = rand(0, Math.PI, rng);

  const out = [];
  let lx = sx;
  let ly = sy;
  let tPrev = 0;

  for (let i = 1; i <= n; i++) {
    const t = Math.min(1, (i + (i < n ? rand(-0.18, 0.18, rng) : 0)) / n);
    let x;
    let y;
    if (i === n) {
      x = Math.round(ex);
      y = Math.round(ey);
      if (Math.abs(x - lx) < 1 && Math.abs(y - ly) < 1) {
        if (!out.length) break;
        const prev = out.pop();
        out.push({ x, y, dtMs: Math.round(Math.max(8, prev.dtMs + (t - tPrev) * total)) });
        break;
      }
    } else {
      const p = bezier(start, cp1, cp2, end, curve(t));
      const w = amp * Math.sin(Math.PI * t) * Math.sin(phase + 2 * Math.PI * waves * t);
      x = Math.round(p.x - uy * w);
      y = Math.round(p.y + ux * w);
      if (Math.abs(x - lx) < 1 && Math.abs(y - ly) < 1) continue;
    }
    const dtMs = Math.round(Math.max(8, (t - tPrev) * total));
    out.push({ x, y, dtMs });
    lx = x;
    ly = y;
    tPrev = t;
  }

  return out;
}

/**
 * Plan a full pointer move including optional realistic overshoot + corrective sub-movement.
 */
export function planMouseMove(sx, sy, ex, ey, cfg = HUMAN_PRESETS.default, opts = {}) {
  const rng = getRng(opts);
  const rx = Math.round(ex);
  const ry = Math.round(ey);
  const dist = Math.hypot(rx - sx, ry - sy);
  if (dist < 1) {
    return { waypoints: [], overshoot: false, totalMs: 0, end: { x: rx, y: ry } };
  }

  const shouldOvershoot =
    opts.overshoot === true ||
    (opts.overshoot !== false && dist > 60 && rng() < cfg.mouse_overshoot_chance);

  let waypoints;
  if (shouldOvershoot) {
    const ux = (rx - sx) / dist;
    const uy = (ry - sy) / dist;
    const miss = Math.min(24, dist * rand(0.02, 0.05, rng) + randRange(cfg.mouse_overshoot_px, rng));
    const perp = rand(-0.35, 0.35, rng) * miss;
    const ox = Math.round(rx + ux * miss - uy * perp);
    const oy = Math.round(ry + uy * miss + ux * perp);
    const firstLeg = planMouseStroke(sx, sy, ox, oy, cfg, { rng });
    const pauseMs = Math.round(randRange([28, 75], rng));
    const corrDur = Math.max(55, randLognormal(115, 0.25, rng));
    const secondLeg = planMouseStroke(ox, oy, rx, ry, cfg, { rng, duration: corrDur });
    if (secondLeg.length > 0) {
      secondLeg[0] = { ...secondLeg[0], dtMs: secondLeg[0].dtMs + pauseMs };
    }
    waypoints = [...firstLeg, ...secondLeg];
  } else {
    waypoints = planMouseStroke(sx, sy, rx, ry, cfg, { rng });
  }

  const totalMs = waypoints.reduce((acc, p) => acc + p.dtMs, 0);
  return {
    waypoints,
    overshoot: shouldOvershoot,
    totalMs,
    end: { x: rx, y: ry },
  };
}

/**
 * Sample a natural target coordinate inside a dom_radar `rect`.
 * Supports `{ left, top, width, height }` and `{ x, y, width, height }` (center-x/y).
 */
export function pickClickPointInRect(rect, { kind = 'button', cfg = HUMAN_PRESETS.default, rng, seed } = {}) {
  const r = getRng({ rng, seed });
  if (!rect || typeof rect !== 'object') {
    throw new TypeError('pickClickPointInRect requires a rect object');
  }
  const w = Math.max(0, Number(rect.width) || 0);
  const h = Math.max(0, Number(rect.height) || 0);
  const left =
    typeof rect.left === 'number'
      ? rect.left
      : typeof rect.x === 'number'
        ? rect.x - w / 2
        : 0;
  const top =
    typeof rect.top === 'number'
      ? rect.top
      : typeof rect.y === 'number'
        ? rect.y - h / 2
        : 0;

  if (w < 4 || h < 4) {
    return {
      x: Math.round(typeof rect.x === 'number' ? rect.x : left + w / 2),
      y: Math.round(typeof rect.y === 'number' ? rect.y : top + h / 2),
    };
  }

  const xRange = kind === 'input' ? cfg.click_input_x_range : cfg.click_button_x_range;
  const yRange = cfg.click_y_range;
  // Average two uniform draws for a gentle bell-shaped bias away from hard edges
  const uX = (r() + r()) / 2;
  const uY = (r() + r()) / 2;
  const rx = xRange[0] + uX * (xRange[1] - xRange[0]);
  const ry = yRange[0] + uY * (yRange[1] - yRange[0]);

  return {
    x: Math.round(left + Math.max(2, Math.min(w - 2, w * rx))),
    y: Math.round(top + Math.max(2, Math.min(h - 2, h * ry))),
  };
}

/**
 * Plan a full click action from current cursor `(from.x, from.y)` onto a target `rect`.
 */
export function planClickAction(from, rect, { kind = 'button', button = 'left', cfg = HUMAN_PRESETS.default, rng, seed } = {}) {
  const r = getRng({ rng, seed });
  const target = pickClickPointInRect(rect, { kind, cfg, rng: r });
  const move = planMouseMove(from.x, from.y, target.x, target.y, cfg, { rng: r });
  const aimDelayMs = Math.round(
    randLog(kind === 'input' ? cfg.click_aim_delay_input : cfg.click_aim_delay_button, r)
  );
  const holdMs = Math.round(
    randLog(kind === 'input' ? cfg.click_hold_input : cfg.click_hold_button, r)
  );

  return {
    target,
    button,
    kind,
    waypoints: move.waypoints,
    overshoot: move.overshoot,
    aimDelayMs,
    holdMs,
    totalMs: move.totalMs + aimDelayMs + holdMs,
  };
}

// ── Cross-OS Whole-Notch Mouse Wheel Physics ────────────────────────────────

export function notchPxFor(platform = '', cfg = HUMAN_PRESETS.default) {
  if (cfg?.scroll_notch_px && cfg.scroll_notch_px > 0) return cfg.scroll_notch_px;
  const p = String(platform || (typeof process !== 'undefined' ? process.platform : '')).toLowerCase();
  if (p.includes('mac') || p === 'darwin') return 40;
  if (p.includes('win')) return 100;
  return 120;
}

/**
 * Plan whole-notch desktop wheel scroll steps with burst pauses & optional tiny overshoot.
 */
export function planWheelScroll(deltaY, { platform = '', cfg = HUMAN_PRESETS.default, rng, seed } = {}) {
  const r = getRng({ rng, seed });
  const target = Number(deltaY) || 0;
  if (Math.abs(target) < 1) return { notchPx: notchPxFor(platform, cfg), steps: [], totalMs: 0 };

  const notchPx = notchPxFor(platform, cfg);
  const dir = target > 0 ? 1 : -1;
  const totalNotches = Math.max(1, Math.round(Math.abs(target) / notchPx));
  const steps = [];

  let done = 0;
  while (done < totalNotches) {
    const burst = Math.min(totalNotches - done, randIntRange([2, 5], r));
    for (let i = 0; i < burst; i++) {
      const isLastInBurst = i === burst - 1;
      const delayMs = Math.round(
        randLog(isLastInBurst ? cfg.scroll_pause_slow : cfg.scroll_pause_fast, r)
      );
      steps.push({ deltaY: dir * notchPx, delayMs });
      done++;
    }
  }

  if (totalNotches >= 4 && r() < cfg.scroll_overshoot_chance) {
    steps.push({ deltaY: dir * notchPx, delayMs: Math.round(randLog(cfg.scroll_pause_slow, r)) });
    steps.push({ deltaY: -dir * notchPx, delayMs: Math.round(randLog(cfg.scroll_settle_delay, r)) });
  } else if (steps.length > 0) {
    steps[steps.length - 1] = {
      ...steps[steps.length - 1],
      delayMs: Math.round(randLog(cfg.scroll_settle_delay, r)),
    };
  }

  const totalMs = steps.reduce((acc, s) => acc + s.delayMs, 0);
  return { notchPx, steps, totalMs };
}

// ── CHI 2018 Keystroke Dynamics + CJK/ASCII Phrase Chunking ─────────────────

const LEFT_HAND = new Set('qwertasdfgzxcvb`12345~!@#$%');

function handOf(ch) {
  const c = String(ch || '').toLowerCase();
  if (!c || c.length !== 1 || c.charCodeAt(0) > 127 || /\s/.test(c)) return null;
  return LEFT_HAND.has(c) ? 'L' : 'R';
}

export function gapFactor(prev, ch) {
  if (!prev) return 1;
  if (prev === ' ') return 1.3;
  if (ch === ' ') return 0.9;
  if (prev.toLowerCase() === ch.toLowerCase()) return 1.05;
  const hp = handOf(prev);
  const hc = handOf(ch);
  if (hp && hc) return hp !== hc ? 0.85 : 1.1;
  return 1;
}

export function keyGap(cfg = HUMAN_PRESETS.default, prev = '', ch = '', rng = Math.random) {
  const median = Math.max(1, cfg.typing_delay * gapFactor(prev, ch));
  const spread = Math.max(0, cfg.typing_delay_spread);
  const sigma = cfg.typing_delay > 0 ? Math.log1p(spread / cfg.typing_delay) : 0;
  let gap = randLognormal(median, sigma, rng);
  const wordStart = prev === ' ' || prev === '';
  const chance = cfg.typing_pause_chance * (wordStart ? 1 : 0.1);
  if (chance > 0 && rng() < chance) gap += randRange(cfg.typing_pause_range, rng);
  return Math.max(18, Math.round(gap));
}

export function keyHold(cfg = HUMAN_PRESETS.default, rng = Math.random) {
  return Math.max(15, Math.round(randLog(cfg.key_hold, rng)));
}

/**
 * Split mixed Chinese/ASCII text into natural IME/phrase chunks while keeping punctuation attached.
 */
export function splitHumanPhrases(text, { min = 3, max = 10, rng, seed } = {}) {
  const r = getRng({ rng, seed });
  const s = String(text || '');
  if (!s) return [];
  if (s.length <= min) return [s];

  const tokens = s.split(/([，。！？；：、,.!?;:\n\r]+|\s+)/).filter((p) => p.length > 0);
  const chunks = [];
  let buf = '';
  const nextLim = () => randIntRange([min, max], r);
  let lim = nextLim();

  for (const tok of tokens) {
    if (/^[，。！？；：、,.!?;:]+$/.test(tok)) {
      buf += tok;
      chunks.push(buf);
      buf = '';
      lim = nextLim();
      continue;
    }
    if (tok.length > lim && !buf) {
      let idx = 0;
      while (idx < tok.length) {
        const step = randIntRange([min, max], r);
        chunks.push(tok.slice(idx, idx + step));
        idx += step;
      }
      lim = nextLim();
      continue;
    }
    if (!buf || (buf + tok).length <= lim) {
      buf += tok;
      if (buf.length >= lim) {
        chunks.push(buf);
        buf = '';
        lim = nextLim();
      }
    } else {
      chunks.push(buf);
      buf = tok;
      lim = nextLim();
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

/**
 * Plan typing steps for ASCII (per-key CHI dynamics) or CJK/mixed text (IME phrase chunks).
 */
export function planTypingSequence(text, { cfg = HUMAN_PRESETS.default, mode = 'auto', rng, seed } = {}) {
  const r = getRng({ rng, seed });
  const s = String(text || '');
  if (!s) return { mode: 'empty', steps: [], totalMs: 0 };

  const hasNonAscii = /[^\x20-\x7E\r\n\t]/.test(s);
  const resolvedMode = mode === 'auto' ? (hasNonAscii ? 'ime_chunks' : 'keystrokes') : mode;
  const steps = [];

  if (resolvedMode === 'ime_chunks') {
    const chunks = splitHumanPhrases(s, { rng: r });
    for (const chunk of chunks) {
      const endsPunct = /[，。！？；：、,.!?;:\n]$/.test(chunk);
      const delayMs = Math.round(
        randLog(endsPunct ? cfg.punct_pause_range : cfg.phrase_pause_range, r)
      );
      steps.push({ kind: 'chunk', text: chunk, delayMs });
    }
  } else {
    let prev = '';
    for (const ch of s) {
      const holdMs = keyHold(cfg, r);
      const gapMs = keyGap(cfg, prev, ch, r);
      steps.push({ kind: 'key', char: ch, holdMs, gapMs });
      prev = ch;
    }
  }

  const totalMs = steps.reduce((acc, st) => acc + (st.kind === 'key' ? st.holdMs + st.gapMs : st.delayMs), 0);
  return { mode: resolvedMode, steps, totalMs };
}

// ── Driver-Agnostic Stateful Motion Executor ────────────────────────────────

/**
 * Wrap any minimal native browser/OS input adapter with stateful cursor tracking
 * and humanized motion replay.
 *
 * Adapter contract (only implement the methods you call):
 *   - `move(x, y): Promise<void> | void`
 *   - `down({ button }): Promise<void> | void`
 *   - `up({ button }): Promise<void> | void`
 *   - `wheel(deltaX, deltaY): Promise<void> | void`
 *   - `typeChar(char, { holdMs }): Promise<void> | void` (optional)
 *   - `insertText(text): Promise<void> | void` (optional)
 *   - `sleep(ms): Promise<void> | void` (optional, defaults to setTimeout)
 */
export function createMotionDriver(adapter, { preset = 'default', overrides = {}, platform = '', rng, seed } = {}) {
  if (!adapter || typeof adapter !== 'object') {
    throw new TypeError('createMotionDriver requires an input adapter object');
  }
  const cfg = resolveHumanConfig(preset, overrides);
  const r = getRng({ rng, seed });
  const wait = typeof adapter.sleep === 'function' ? adapter.sleep : sleep;
  const state = {
    x: Math.round(randRange(cfg.initial_cursor_x, r)),
    y: Math.round(randRange(cfg.initial_cursor_y, r)),
  };

  async function moveTo(ex, ey, opts = {}) {
    const plan = planMouseMove(state.x, state.y, ex, ey, cfg, { ...opts, rng: r });
    for (const pt of plan.waypoints) {
      await adapter.move(pt.x, pt.y);
      state.x = pt.x;
      state.y = pt.y;
      if (pt.dtMs > 0) await wait(pt.dtMs);
    }
    return plan;
  }

  async function clickRect(rect, { kind = 'button', button = 'left' } = {}) {
    const plan = planClickAction(state, rect, { kind, button, cfg, rng: r });
    for (const pt of plan.waypoints) {
      await adapter.move(pt.x, pt.y);
      state.x = pt.x;
      state.y = pt.y;
      if (pt.dtMs > 0) await wait(pt.dtMs);
    }
    if (plan.aimDelayMs > 0) await wait(plan.aimDelayMs);
    await adapter.down({ button, x: state.x, y: state.y });
    if (plan.holdMs > 0) await wait(plan.holdMs);
    await adapter.up({ button, x: state.x, y: state.y });
    return plan;
  }

  async function scrollBy(deltaY, opts = {}) {
    const plan = planWheelScroll(deltaY, { platform: opts.platform || platform, cfg, rng: r });
    for (const st of plan.steps) {
      await adapter.wheel(0, st.deltaY);
      if (st.delayMs > 0) await wait(st.delayMs);
    }
    return plan;
  }

  async function typeText(text, opts = {}) {
    const plan = planTypingSequence(text, { cfg, mode: opts.mode || 'auto', rng: r });
    for (const st of plan.steps) {
      if (st.kind === 'key') {
        if (typeof adapter.typeChar === 'function') {
          await adapter.typeChar(st.char, { holdMs: st.holdMs });
        } else if (typeof adapter.insertText === 'function') {
          await adapter.insertText(st.char);
        }
        if (st.gapMs > 0) await wait(st.gapMs);
      } else {
        if (typeof adapter.insertText === 'function') {
          await adapter.insertText(st.text);
        } else if (typeof adapter.typeChar === 'function') {
          for (const ch of st.text) {
            await adapter.typeChar(ch, { holdMs: keyHold(cfg, r) });
          }
        }
        if (st.delayMs > 0) await wait(st.delayMs);
      }
    }
    return plan;
  }

  return {
    cfg,
    getCursor: () => ({ x: state.x, y: state.y }),
    moveTo,
    clickRect,
    scrollBy,
    typeText,
  };
}
