/**
 * WebsiteGPS core/env_probe.js
 * Zero-dependency, zero-DOM-mutation, zero-window-footprint read-only browser
 * environment & automation-exposure diagnostic probe.
 *
 * Cross-platform (Windows / macOS / Linux) and browser-agnostic (Chromium /
 * Firefox / WebKit / Ego Lite / Playwright / Puppeteer / CDP).
 *
 * Usage:
 *   const signals = await page.evaluate(fs.readFileSync('core/env_probe.js', 'utf8'));
 *
 * Strictly read-only:
 *   - Attaches NOTHING to window or document
 *   - Mutates NO DOM nodes (zero MutationObserver footprint)
 *   - Sends NO network requests
 *   - Never spoofs or overrides browser APIs
 */
(function websitegpsEnvProbe(global) {
  'use strict';

  var win = global || (typeof window !== 'undefined' ? window : globalThis);
  var doc = win && win.document ? win.document : null;
  var nav = win && win.navigator ? win.navigator : {};
  var scr = win && win.screen ? win.screen : {};
  var loc = win && win.location ? win.location : {};

  // 1. Live CDP console serialization leak check (Chromium/CDP specific; safe no-op elsewhere)
  var cdpConsoleLeak = false;
  try {
    if (win && win.console && typeof win.console.debug === 'function') {
      var trap = new Error('');
      Object.defineProperty(trap, 'stack', {
        configurable: true,
        get: function () {
          cdpConsoleLeak = true;
          return '';
        },
      });
      win.console.debug(trap);
    }
  } catch (_) {}

  // 2. Known automation / driver global markers (strictly read-only)
  var suspectNames = [
    '__pwInitScripts',
    '__playwright__binding__',
    '__playwright',
    '__puppeteer_evaluation_script__',
    'domAutomation',
    'domAutomationController',
    '_phantom',
    'callPhantom',
    '__nightmare',
    '__webdriver_evaluate',
    '__selenium_evaluate',
    '__webdriver_script_fn',
  ];
  var automationGlobals = [];
  var i;
  for (i = 0; i < suspectNames.length; i++) {
    try {
      if (suspectNames[i] in win) {
        automationGlobals.push('window.' + suspectNames[i]);
      }
    } catch (_) {}
  }
  try {
    var winKeys = Object.keys(win);
    for (i = 0; i < winKeys.length; i++) {
      if (/^(cdc_|__webdriver_|__driver_|__selenium_|__fxdriver_)/i.test(winKeys[i])) {
        automationGlobals.push('window.' + winKeys[i]);
      }
    }
  } catch (_) {}
  try {
    if (doc) {
      var docKeys = Object.keys(doc);
      for (i = 0; i < docKeys.length; i++) {
        if (/^(\$cdc_|\$wdc_|__webdriver_)/i.test(docKeys[i])) {
          automationGlobals.push('document.' + docKeys[i]);
        }
      }
    }
  } catch (_) {}

  // Check whether window.__gps was leaked as an enumerable global property
  var gpsPresent = false;
  var gpsEnumerableLeak = false;
  try {
    var gpsDesc = Object.getOwnPropertyDescriptor(win, '__gps');
    gpsPresent = Boolean(gpsDesc) || Object.prototype.hasOwnProperty.call(win, '__gps');
    gpsEnumerableLeak = Boolean(
      (gpsDesc && gpsDesc.enumerable) ||
      Object.prototype.propertyIsEnumerable.call(win, '__gps') ||
      (gpsPresent && Object.keys(win).indexOf('__gps') !== -1)
    );
  } catch (_) {}

  // 3. Engine classification & UA / UA-CH consistency
  var ua = '';
  try {
    ua = String(nav.userAgent || '');
  } catch (_) {}

  var engine = 'unknown';
  if (/Firefox\/|Gecko\/\d+/i.test(ua) && !/Chrome\/|Chromium\/|Edg\//i.test(ua)) {
    engine = 'firefox';
  } else if (/Chrome\/|Chromium\/|Edg\/|HeadlessChrome|Electron/i.test(ua)) {
    engine = 'chromium';
  } else if (/Safari\//i.test(ua) && !/Chrome\/|Chromium\//i.test(ua)) {
    engine = 'webkit';
  }

  var headlessUa = /HeadlessChrome|HeadlessEdg|PhantomJS|SlimerJS|Electron/i.test(ua);
  var uaBrandMismatch = false;
  try {
    var chromeMatch = ua.match(/Chrome\/(\d+)/);
    var chromeMajor = chromeMatch ? chromeMatch[1] : null;
    var brands = nav.userAgentData && Array.isArray(nav.userAgentData.brands) ? nav.userAgentData.brands : [];
    for (i = 0; i < brands.length; i++) {
      var b = brands[i];
      if (b && /Chrom(e|ium)/i.test(String(b.brand || '')) && b.version) {
        if (chromeMajor && String(b.version) !== String(chromeMajor)) {
          uaBrandMismatch = true;
        }
        break;
      }
    }
  } catch (_) {}

  // 4. WebGL renderer via detached offscreen canvas (never inserted into DOM)
  var webglVendor = '';
  var webglRenderer = '';
  try {
    if (doc && typeof doc.createElement === 'function') {
      var canvas = doc.createElement('canvas');
      var gl =
        canvas && typeof canvas.getContext === 'function'
          ? canvas.getContext('webgl') || canvas.getContext('experimental-webgl')
          : null;
      if (gl && typeof gl.getExtension === 'function') {
        var ext = gl.getExtension('WEBGL_debug_renderer_info');
        if (ext && typeof gl.getParameter === 'function') {
          webglVendor = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || '');
          webglRenderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
        }
      }
    }
  } catch (_) {}

  // 5. Languages & timezone
  var languages = [];
  try {
    if (Array.isArray(nav.languages)) {
      for (i = 0; i < nav.languages.length; i++) {
        languages.push(String(nav.languages[i]));
      }
    } else if (nav.language) {
      languages.push(String(nav.language));
    }
  } catch (_) {}

  var timezone = '';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch (_) {}

  // 6. Viewport, visibility & hardware metrics
  var screenHeight = Number(scr.height || 0);
  var availHeight = Number(scr.availHeight || 0);
  var screenWidth = Number(scr.width || 0);
  var outerWidth = typeof win.outerWidth === 'number' ? win.outerWidth : null;
  var outerHeight = typeof win.outerHeight === 'number' ? win.outerHeight : null;
  var innerWidth = typeof win.innerWidth === 'number' ? win.innerWidth : null;
  var innerHeight = typeof win.innerHeight === 'number' ? win.innerHeight : null;

  var visibilityState = '';
  try {
    visibilityState = doc && doc.visibilityState ? String(doc.visibilityState) : '';
  } catch (_) {}

  var hasFocus = true;
  try {
    if (doc && typeof doc.hasFocus === 'function') {
      hasFocus = Boolean(doc.hasFocus());
    }
  } catch (_) {}

  var pluginsLength = -1;
  try {
    if (nav.plugins && typeof nav.plugins.length === 'number') {
      pluginsLength = nav.plugins.length;
    }
  } catch (_) {}

  return {
    v: 1,
    url: String(loc.href || ''),
    engine: engine,
    webdriver: nav.webdriver === true,
    cdpConsoleLeak: cdpConsoleLeak,
    automationGlobals: automationGlobals,
    gpsPresent: gpsPresent,
    gpsEnumerableLeak: gpsEnumerableLeak,
    userAgent: ua,
    headlessUa: headlessUa,
    uaBrandMismatch: uaBrandMismatch,
    hasChromeObject: typeof win.chrome === 'object' && win.chrome !== null,
    pluginsLength: pluginsLength,
    visibilityState: visibilityState,
    hasFocus: hasFocus,
    outerWidth: outerWidth,
    outerHeight: outerHeight,
    innerWidth: innerWidth,
    innerHeight: innerHeight,
    screenWidth: screenWidth,
    screenHeight: screenHeight,
    availHeight: availHeight,
    noTaskbar: screenHeight > 0 && availHeight > 0 && screenHeight === availHeight,
    taskbarDeltaPx: screenHeight > 0 && availHeight > 0 ? screenHeight - availHeight : null,
    platform: String(nav.platform || ''),
    languages: languages,
    timezone: timezone,
    hardwareConcurrency: Number(nav.hardwareConcurrency || 0),
    deviceMemory: nav.deviceMemory !== undefined ? nav.deviceMemory : null,
    webglVendor: webglVendor,
    webglRenderer: webglRenderer,
  };
})(typeof window !== 'undefined' ? window : globalThis);
