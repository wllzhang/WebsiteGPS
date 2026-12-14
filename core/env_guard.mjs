/**
 * WebsiteGPS core/env_guard.mjs
 * Non-intrusive, cross-platform, browser-agnostic environment risk evaluator & reporter.
 *
 * Evaluates raw signals collected by core/env_probe.js into structured findings
 * (`clean` | `warn` | `critical`) without mutating any browser state or site map.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractRootDomain } from './matcher.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ENV_PROBE_PATH = path.join(__dirname, 'env_probe.js');

const CN_ROOT_DOMAINS = new Set([
  'bilibili.com',
  'douyin.com',
  'fanqienovel.com',
  'letsign.com',
  'weixin.qq.com',
  'xiaohongshu.com',
  'ximalaya.com',
  'xueqiu.com',
  'zhihu.com',
]);

const SEVERITY_ORDER = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

let cachedProbeScript = null;

/**
 * Return the standalone browser-ready IIFE source of core/env_probe.js.
 */
export function getEnvProbeScript() {
  if (cachedProbeScript === null) {
    cachedProbeScript = fs.readFileSync(ENV_PROBE_PATH, 'utf8');
  }
  return cachedProbeScript;
}

function resolveRegion(region, site, signalUrl) {
  if (region && region !== 'auto') return String(region).toLowerCase();
  const candidates = [];
  if (site) candidates.push(String(site));
  if (signalUrl) {
    try {
      const u = new URL(String(signalUrl));
      candidates.push(u.hostname);
    } catch {}
  }
  for (const c of candidates) {
    const host = c.split('/')[0].toLowerCase();
    if (CN_ROOT_DOMAINS.has(host)) return 'cn';
    const root = extractRootDomain(host);
    if (root && CN_ROOT_DOMAINS.has(root)) return 'cn';
  }
  return 'global';
}

function summarizeFindings(findings) {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) {
    const sev = String(f.severity || 'info').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(counts, sev)) {
      counts[sev]++;
    } else {
      counts.info++;
    }
  }
  const status =
    counts.critical > 0 ? 'critical' : counts.high > 0 || counts.medium > 0 ? 'warn' : 'clean';
  return { status, counts };
}

/**
 * Pure, cross-platform evaluator for raw signals emitted by core/env_probe.js.
 *
 * @param {object} signals - Raw signal object returned by env_probe.js
 * @param {object} [opts]
 * @param {'auto'|'cn'|'global'} [opts.region='auto'] - Locale/proxy expectation profile
 * @param {string} [opts.site=''] - Optional target root domain or subapp key (e.g. 'douyin.com/creator')
 * @param {object} [opts.env=process.env] - Environment map checked for host proxy variables
 * @param {boolean} [opts.strict=false] - When true, high severity findings also trigger `blocked: true`
 */
export function evaluateEnvSignals(signals = {}, { region = 'auto', site = '', env = process.env, strict = false } = {}) {
  const s = signals && typeof signals === 'object' ? signals : {};
  const findings = [];
  const push = (item) => findings.push(item);

  const engine = String(s.engine || 'unknown').toLowerCase();
  const resolvedRegion = resolveRegion(region, site, s.url);

  // 1. Protocol & automation exposure signals
  if (s.webdriver === true) {
    push({
      code: 'WEBDRIVER_TRUE',
      severity: 'critical',
      category: 'automation',
      message: 'navigator.webdriver === true detected; high-risk sites immediately classify the session as automated.',
      recommendation: 'Use a normal desktop browser session or native non-WebDriver profile for high-risk sites.',
    });
  }

  if (s.cdpConsoleLeak === true) {
    push({
      code: 'CDP_CONSOLE_LEAK',
      severity: 'critical',
      category: 'cdp',
      message: 'CDP Runtime.enable console getter leak detected; anti-bot scripts can detect active DevTools attachment.',
      recommendation: 'Avoid active Runtime.enable attachment on high-risk sessions or switch to a stealth desktop driver.',
    });
  }

  if (Array.isArray(s.automationGlobals) && s.automationGlobals.length > 0) {
    push({
      code: 'AUTOMATION_GLOBALS',
      severity: 'critical',
      category: 'automation',
      message: `Automation globals exposed on page: ${s.automationGlobals.join(', ')}`,
      recommendation: 'Remove injected driver globals or run high-risk tasks in a clean desktop profile.',
    });
  }

  if (s.gpsEnumerableLeak === true) {
    push({
      code: 'GPS_ENUMERABLE_LEAK',
      severity: 'medium',
      category: 'footprint',
      message: 'window.__gps is enumerable and visible to Object.keys(window) scans.',
      recommendation: 'Use the current WebsiteGPS dom_radar.js (non-enumerable mount) and call __gps.dispose() after aiming.',
    });
  }

  if (s.headlessUa === true || s.uaBrandMismatch === true) {
    push({
      code: 'HEADLESS_UA_OR_CH',
      severity: 'high',
      category: 'automation',
      message: `Headless User-Agent or UA-CH brand version mismatch detected (ua="${String(s.userAgent || '').slice(0, 90)}").`,
      recommendation: 'Run a headed desktop browser with unmodified User-Agent and matching Client Hints.',
    });
  }

  // Only flag missing window.chrome / zero plugins on Chromium-family engines (avoid false positives on Firefox/WebKit)
  if (engine === 'chromium' && (s.hasChromeObject === false || s.pluginsLength === 0)) {
    push({
      code: 'MISSING_CHROMIUM_DESKTOP_APIS',
      severity: 'high',
      category: 'automation',
      message: `Chromium desktop surface incomplete (window.chrome=${s.hasChromeObject}, plugins=${s.pluginsLength}).`,
      recommendation: 'Confirm a standard headed Chromium desktop profile is active rather than a stripped headless runtime.',
    });
  }

  // 2. Visibility, focus & desktop viewport geometry
  if (s.visibilityState && s.visibilityState !== 'visible') {
    push({
      code: 'WINDOW_NOT_VISIBLE',
      severity: 'high',
      category: 'visibility',
      message: `Tab is not visible (visibilityState=${s.visibilityState}); issuing actions in hidden tabs triggers behavioral flags.`,
      recommendation: 'Keep the target browser window unminimized and visible during interactive tasks.',
    });
  } else if (s.hasFocus === false) {
    push({
      code: 'WINDOW_UNFOCUSED',
      severity: 'medium',
      category: 'visibility',
      message: 'Active tab is unfocused (document.hasFocus() === false).',
      recommendation: 'Focus the browser tab before dispatching sensitive inputs on strict creator platforms.',
    });
  }

  const isAbnormalWindow =
    s.outerWidth === 0 ||
    s.outerHeight === 0 ||
    (s.innerWidth === 800 && s.innerHeight === 600);
  if (isAbnormalWindow) {
    push({
      code: 'ABNORMAL_WINDOW_SIZE',
      severity: 'high',
      category: 'visibility',
      message: `Abnormal window dimensions (outer=${s.outerWidth}x${s.outerHeight}, inner=${s.innerWidth}x${s.innerHeight}).`,
      recommendation: 'Restore a normal desktop window size (>= 1280x760) before operating creator consoles.',
    });
  } else if (
    typeof s.innerWidth === 'number' &&
    typeof s.innerHeight === 'number' &&
    s.innerWidth > 0 &&
    s.innerHeight > 0 &&
    (s.innerWidth < 1024 || s.innerHeight < 640)
  ) {
    push({
      code: 'NARROW_VIEWPORT',
      severity: 'medium',
      category: 'visibility',
      message: `Viewport is narrow (inner=${s.innerWidth}x${s.innerHeight} < 1024x640); responsive shifts may hide controls.`,
      recommendation: 'Expand viewport to >= 1280x760 for stable desktop creator layouts.',
    });
  }

  if (s.noTaskbar === true) {
    const isWindows = /win/i.test(String(s.platform || ''));
    push({
      code: 'NO_TASKBAR_SIGNAL',
      severity: isWindows ? 'medium' : 'info',
      category: 'visibility',
      message: isWindows
        ? 'screen.height === screen.availHeight on Windows (zero taskbar delta; common in headless/virtual displays).'
        : 'screen.height === screen.availHeight (common with auto-hide Dock on macOS or tiling/Wayland desktops on Linux; informational only).',
      recommendation: isWindows
        ? 'Prefer a regular Windows desktop display session over a full-screen virtual framebuffer.'
        : 'No action required on macOS auto-hide Dock or Linux tiling window managers.',
    });
  }

  // 3. Hardware & graphics acceleration
  const renderer = String(s.webglRenderer || '');
  if (/swiftshader|llvmpipe|mesa offscreen|software|microsoft basic render/i.test(renderer)) {
    push({
      code: 'SOFTWARE_WEBGL_RENDERER',
      severity: 'high',
      category: 'hardware',
      message: `Software WebGL renderer detected ("${renderer}"), a strong VM/headless indicator.`,
      recommendation: 'Enable GPU hardware acceleration in the desktop browser.',
    });
  }

  if (typeof s.hardwareConcurrency === 'number' && s.hardwareConcurrency > 0 && s.hardwareConcurrency <= 2) {
    push({
      code: 'LOW_HARDWARE_CONCURRENCY',
      severity: 'medium',
      category: 'hardware',
      message: `navigator.hardwareConcurrency=${s.hardwareConcurrency} is unusually low for a desktop workstation.`,
      recommendation: 'Verify the browser process is not CPU-throttled to <= 2 logical cores.',
    });
  }

  // 4. Regional locale & proxy consistency (opt-in or auto-detected for CN platforms)
  if (resolvedRegion === 'cn') {
    const langs = Array.isArray(s.languages) ? s.languages.map((l) => String(l).toLowerCase()) : [];
    const tz = String(s.timezone || '');
    const hasZh = langs.some((l) => l.startsWith('zh'));
    const isCnTz = /shanghai|chongqing|harbin|urumqi|hong_kong|taipei|asia\/prc/i.test(tz);
    if (!hasZh || (tz && !isCnTz)) {
      push({
        code: 'LOCALE_REGION_MISMATCH',
        severity: 'medium',
        category: 'locale',
        message: `CN target site with non-CN browser locale/timezone (languages=${JSON.stringify(s.languages || [])}, timezone="${tz}").`,
        recommendation: 'Align browser language (zh-CN) and system timezone (Asia/Shanghai) for domestic platforms.',
      });
    }

    const proxyVars = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy'].filter(
      (k) => Boolean(String(env?.[k] || '').trim())
    );
    if (proxyVars.length > 0) {
      push({
        code: 'CN_REGION_PROXY_ENV',
        severity: 'medium',
        category: 'network',
        message: `Host proxy environment variables active (${proxyVars.join(', ')}); routing CN sites through overseas proxies risks IP/region flags.`,
        recommendation: 'Ensure direct routing rules are enabled for domestic domains.',
      });
    }
  }

  findings.sort((a, b) => (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0));
  const { status, counts } = summarizeFindings(findings);
  const blocked = counts.critical > 0 || (strict && counts.high > 0);

  return {
    v: 1,
    status,
    blocked,
    region: resolvedRegion,
    engine,
    counts,
    findings,
    signals: s,
  };
}

/**
 * Format a compact human-readable Environment Risk Report.
 */
export function formatEnvReport(report) {
  const r = report || {};
  const counts = r.counts || { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  const lines = [
    '========================================',
    '  WebsiteGPS Environment Risk Report    ',
    '========================================',
    `Status   : ${String(r.status || 'unknown').toUpperCase()}${r.blocked ? ' [BLOCKED]' : ''}`,
    `Engine   : ${r.engine || 'unknown'} | Region: ${r.region || 'global'}`,
    `Findings : critical=${counts.critical}, high=${counts.high}, medium=${counts.medium}, low=${counts.low}, info=${counts.info}`,
  ];

  if (Array.isArray(r.findings) && r.findings.length > 0) {
    lines.push('----------------------------------------');
    for (const f of r.findings) {
      lines.push(`[${String(f.severity || 'info').toUpperCase()}] ${f.code}: ${f.message}`);
      if (f.recommendation) {
        lines.push(`  -> ${f.recommendation}`);
      }
    }
  } else {
    lines.push('No automation or environment risk signals detected.');
  }
  lines.push('========================================');
  return lines.join('\n');
}
