/**
 * WebsiteGPS core/matcher.mjs
 * Zero-dependency O(1) root-domain (eTLD+1) site/subapp router,
 * auth_redirect_hosts / auth_redirect_paths detector, multi-locale route stripper,
 * WHATWG URLPattern-compatible template matcher & param extractor,
 * canonical/parameterized page selector, and shared/overlay merger.
 */
import fs from 'node:fs';
import path from 'node:path';

// Common multi-part public suffixes (zero external dependency eTLD+1 coverage)
const MULTI_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk',
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn',
  'com.hk', 'org.hk', 'edu.hk', 'gov.hk',
  'com.tw', 'org.tw', 'edu.tw', 'gov.tw', 'net.tw',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp',
  'co.kr', 'or.kr', 'go.kr', 'ne.kr',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au',
  'com.sg', 'com.my', 'com.br', 'com.mx', 'com.ar', 'co.in', 'co.nz', 'co.za',
  'qq.com', // DNS multi-part platform suffix rule (splits 3-label platform subdomains like *.qq.com at eTLD+2)
]);

// Root-domain lookup checks exact host segments longest-suffix first against existing dirs
// AND falls back to eTLD+1 extraction.

const LOCALE_SEGMENT_RE = /^[a-z]{2,3}(?:[-_][A-Za-z]{2,4})?(?:[-_][A-Za-z0-9]{2,4})?$/;
const KNOWN_LOCALE_BASES = new Set([
  'en', 'zh', 'ja', 'ko', 'fr', 'de', 'es', 'pt', 'it', 'ru', 'ar', 'hi',
  'vi', 'th', 'id', 'ms', 'nl', 'pl', 'tr', 'uk', 'sv', 'da', 'fi', 'no', 'cs', 'he',
]);
const LOCALE_QUERY_KEYS = ['hl', 'lang', 'locale'];

/**
 * Extract standard eTLD+1 root domain from a hostname.
 */
export function extractRootDomain(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host) return '';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host === 'localhost' || host.includes(':')) {
    return host;
  }
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_PART_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

/**
 * Strip leading BCP-47 locale path segment (e.g. /en-US/, /zh-CN/, /ja/)
 * and locale query parameters (?hl=, ?lang=, ?locale=).
 */
export function stripLocaleFromUrl(urlStr) {
  const u = new URL(urlStr);
  let detectedLocale = null;

  // Check query params first
  for (const key of LOCALE_QUERY_KEYS) {
    if (u.searchParams.has(key)) {
      const val = u.searchParams.get(key);
      if (val && LOCALE_SEGMENT_RE.test(val)) {
        const base = val.toLowerCase().split(/[-_]/)[0];
        if (KNOWN_LOCALE_BASES.has(base)) {
          detectedLocale = val;
          u.searchParams.delete(key);
        }
      }
    }
  }

  // Check leading path segment
  const segments = u.pathname.split('/');
  if (segments.length >= 2 && segments[1]) {
    const first = segments[1];
    if (LOCALE_SEGMENT_RE.test(first)) {
      const base = first.toLowerCase().split(/[-_]/)[0];
      const hasRegionOrStrict = first.includes('-') || first.includes('_') || (KNOWN_LOCALE_BASES.has(base) && first.length === 2);
      if (KNOWN_LOCALE_BASES.has(base) && hasRegionOrStrict) {
        detectedLocale = detectedLocale || first;
        segments.splice(1, 1);
        u.pathname = segments.join('/') || '/';
      }
    }
  }

  return {
    normalizedUrl: u.toString(),
    url: u,
    locale: detectedLocale,
  };
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compile a WHATWG URLPattern-compatible path or host segment pattern into a RegExp + param names.
 * Supports:
 *   - :name (matches [^/]+)
 *   - :name(regex) (custom capture regex)
 *   - :name? (optional segment)
 *   - * (wildcard)
 */
function compileSegmentPattern(patternStr, sep = '/') {
  const paramNames = [];
  let re = '^';
  let i = 0;
  const len = patternStr.length;

  while (i < len) {
    const ch = patternStr[i];
    if (ch === '*') {
      re += '.*';
      i++;
      continue;
    }
    if (ch === ':') {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_]/.test(patternStr[j])) j++;
      const name = patternStr.slice(i + 1, j);
      if (name) {
        let customGroup = sep === '/' ? '[^/]+' : '[^.]+';
        if (patternStr[j] === '(') {
          let depth = 1;
          let k = j + 1;
          while (k < len && depth > 0) {
            if (patternStr[k] === '(') depth++;
            else if (patternStr[k] === ')') depth--;
            k++;
          }
          customGroup = patternStr.slice(j + 1, k - 1);
          j = k;
        }
        let optional = false;
        if (patternStr[j] === '?') {
          optional = true;
          j++;
        }
        paramNames.push(name);
        if (optional && re.endsWith(escapeRegex(sep))) {
          re = re.slice(0, -escapeRegex(sep).length) + `(?:${escapeRegex(sep)}(${customGroup}))?`;
        } else {
          re += optional ? `(?:(${customGroup}))?` : `(${customGroup})`;
        }
        i = j;
        continue;
      }
    }
    re += escapeRegex(ch);
    i++;
  }
  // Allow optional trailing slash on path patterns unless already wildcarded
  if (sep === '/' && !patternStr.endsWith('*')) {
    if (re.endsWith('\\/')) {
      re = re.slice(0, -2) + '\\/?';
    } else if (patternStr !== '/') {
      re += '\\/?';
    }
  }
  re += '$';
  return { regex: new RegExp(re), paramNames };
}

function splitQueryAware(str) {
  let qIdx = -1;
  let parenDepth = 0;
  for (let idx = 0; idx < str.length; idx++) {
    const ch = str[idx];
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }
    if (ch === '?' && parenDepth === 0) {
      const before = str.slice(0, idx);
      const after = str.slice(idx + 1);
      // Optional param modifier ":name?" or ":name(re)?" is preceded by param and followed by '/' or end
      const isOptionalMod =
        /:[A-Za-z0-9_]+(?:\([^)]*\))?$/.test(before) && (after === '' || after.startsWith('/'));
      if (!isOptionalMod) {
        qIdx = idx;
        break;
      }
    }
  }
  return {
    basePart: qIdx >= 0 ? str.slice(0, qIdx) : str,
    queryPart: qIdx >= 0 ? str.slice(qIdx + 1) : '',
  };
}

function matchQueryPairs(queryPart, searchParams, params) {
  let bonus = 0;
  const pairs = queryPart.split('&').filter(Boolean);
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    const qKey = eq >= 0 ? pair.slice(0, eq) : pair;
    const qValPat = eq >= 0 ? pair.slice(eq + 1) : '';
    if (!searchParams.has(qKey)) {
      return { matched: false, bonus: 0 };
    }
    const actualVal = searchParams.get(qKey) || '';
    if (qValPat.startsWith(':')) {
      const pName = qValPat.slice(1).replace(/\?$/, '');
      params[pName] = actualVal;
      bonus += 10;
    } else if (qValPat && qValPat !== '*' && actualVal !== qValPat) {
      return { matched: false, bonus: 0 };
    } else {
      bonus += 15;
    }
  }
  return { matched: true, bonus };
}

function countLiteralChars(pat) {
  let literalChars = 0;
  for (let pi = 0; pi < pat.length; ) {
    if (pat[pi] === '*') {
      pi++;
      continue;
    }
    if (pat[pi] === ':') {
      let pj = pi + 1;
      while (pj < pat.length && /[A-Za-z0-9_]/.test(pat[pj])) pj++;
      if (pat[pj] === '(') {
        let d = 1;
        pj++;
        while (pj < pat.length && d > 0) {
          if (pat[pj] === '(') d++;
          else if (pat[pj] === ')') d--;
          pj++;
        }
      }
      if (pat[pj] === '?') pj++;
      pi = pj;
      continue;
    }
    literalChars++;
    pi++;
  }
  return literalChars;
}

function matchHashPattern(hashPattern, targetHashRaw, params) {
  if (!hashPattern) return { matched: true, bonus: 0 };
  const rawTargetHash = targetHashRaw ? targetHashRaw.slice(1) : '';
  if (!rawTargetHash) return { matched: false, bonus: 0 };

  const { basePart: hashPathPat, queryPart: hashQueryPat } = splitQueryAware(hashPattern);
  const targetHashQIdx = rawTargetHash.indexOf('?');
  const targetHashPath = targetHashQIdx >= 0 ? rawTargetHash.slice(0, targetHashQIdx) : rawTargetHash;
  const targetHashSearch = targetHashQIdx >= 0 ? rawTargetHash.slice(targetHashQIdx + 1) : '';

  const hashComp = compileSegmentPattern(hashPathPat, '/');
  const hpm = targetHashPath.match(hashComp.regex);
  if (!hpm) return { matched: false, bonus: 0 };
  hashComp.paramNames.forEach((n, idx) => {
    if (hpm[idx + 1] !== undefined) params[n] = decodeURIComponent(hpm[idx + 1]);
  });

  let hashQueryBonus = 0;
  if (hashQueryPat) {
    const qRes = matchQueryPairs(hashQueryPat, new URLSearchParams(targetHashSearch), params);
    if (!qRes.matched) return { matched: false, bonus: 0 };
    hashQueryBonus = qRes.bonus;
  }

  const hashLiterals = countLiteralChars(hashPathPat);
  const hashWildcardPenalty = hashPathPat.includes('*') ? 10 : 0;
  const bonus = 30 + hashLiterals * 2 + hashQueryBonus - hashComp.paramNames.length * 3 - hashWildcardPenalty;
  return { matched: true, bonus };
}

/**
 * Match a URL string against a WHATWG URLPattern-compatible pattern string or object.
 * Extracts named params from host, pathname, query template (?key=:var), and optional #hash SPA routes.
 */
export function matchUrlPattern(patternSpec, targetUrl) {
  const patternStr = typeof patternSpec === 'string' ? patternSpec : patternSpec.pattern;
  const parsedTarget = targetUrl instanceof URL ? targetUrl : new URL(targetUrl);

  // Split pattern into scheme://host, pathname, optional ?search, optional #hash.
  // Track parenthesis depth so regex lookaheads like (?!(?:settings|...)) inside :param(...) are never mis-split on '?'.
  const hashIdx = patternStr.indexOf('#');
  const withoutHash = hashIdx >= 0 ? patternStr.slice(0, hashIdx) : patternStr;
  const hashPattern = hashIdx >= 0 ? patternStr.slice(hashIdx + 1) : '';
  const { basePart, queryPart } = splitQueryAware(withoutHash);

  const m = basePart.match(/^([a-zA-Z*]+):\/\/([^/]+)(\/.*)?$/);
  if (!m) {
    // Path-only pattern
    const pathComp = compileSegmentPattern(basePart || '/', '/');
    const pm = parsedTarget.pathname.match(pathComp.regex);
    if (!pm) return { matched: false, params: {}, specificity: 0 };
    const params = {};
    pathComp.paramNames.forEach((n, idx) => {
      if (pm[idx + 1] !== undefined) params[n] = decodeURIComponent(pm[idx + 1]);
    });
    const hashRes = matchHashPattern(hashPattern, parsedTarget.hash, params);
    if (!hashRes.matched) return { matched: false, params: {}, specificity: 0 };
    return {
      matched: true,
      params,
      specificity: basePart.length - pathComp.paramNames.length * 4 + hashRes.bonus,
    };
  }

  const [, patProto, patHost, patPathRaw] = m;
  const patPath = patPathRaw || '/';

  // Protocol check
  const targetProto = parsedTarget.protocol.replace(/:$/, '');
  if (patProto !== '*' && patProto.toLowerCase() !== targetProto.toLowerCase()) {
    return { matched: false, params: {}, specificity: 0 };
  }

  // Host check
  const hostComp = compileSegmentPattern(patHost.toLowerCase(), '.');
  const hm = parsedTarget.hostname.toLowerCase().match(hostComp.regex);
  if (!hm) return { matched: false, params: {}, specificity: 0 };

  // Path check
  const pathComp = compileSegmentPattern(patPath, '/');
  const pm = parsedTarget.pathname.match(pathComp.regex);
  if (!pm) return { matched: false, params: {}, specificity: 0 };

  const params = {};
  hostComp.paramNames.forEach((n, idx) => {
    if (hm[idx + 1] !== undefined) params[n] = decodeURIComponent(hm[idx + 1]);
  });
  pathComp.paramNames.forEach((n, idx) => {
    if (pm[idx + 1] !== undefined) params[n] = decodeURIComponent(pm[idx + 1]);
  });

  let queryBonus = 0;
  // Query parameter template matching (e.g. ?draft_id=:draft_id&tab=edit)
  if (queryPart) {
    const qRes = matchQueryPairs(queryPart, parsedTarget.searchParams, params);
    if (!qRes.matched) return { matched: false, params: {}, specificity: 0 };
    queryBonus += qRes.bonus;
  }

  // Additional explicit query_params object on patternSpec
  if (typeof patternSpec === 'object' && patternSpec.query_params) {
    for (const [qKey, pVal] of Object.entries(patternSpec.query_params)) {
      if (!parsedTarget.searchParams.has(qKey)) {
        return { matched: false, params: {}, specificity: 0 };
      }
      const actualVal = parsedTarget.searchParams.get(qKey) || '';
      if (pVal.startsWith(':')) {
        params[pVal.slice(1)] = actualVal;
        queryBonus += 10;
      } else if (actualVal !== pVal) {
        return { matched: false, params: {}, specificity: 0 };
      } else {
        queryBonus += 15;
      }
    }
  }

  // Optional SPA #hash route & hash-query matching (e.g. #/compose?mailid=:mailid)
  const hashRes = matchHashPattern(hashPattern, parsedTarget.hash, params);
  if (!hashRes.matched) {
    return { matched: false, params: {}, specificity: 0 };
  }

  // Specificity: count literal chars outside :param(...) expressions (handling nested parens)
  const literalChars = countLiteralChars(patPath);
  const wildcardPenalty = (patHost.includes('*') ? 10 : 0) + (patPath.includes('*') ? 20 : 0);
  const specificity = literalChars * 2 + queryBonus + hashRes.bonus - pathComp.paramNames.length * 3 - wildcardPenalty;

  return { matched: true, params, specificity };
}

function readJsonSafe(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function hostMatchesRule(hostname, rule) {
  const h = hostname.toLowerCase();
  const r = rule.toLowerCase();
  if (h === r) return true;
  if (r.startsWith('*.')) {
    const suffix = r.slice(1); // '.example.com'
    return h.endsWith(suffix) || h === r.slice(2);
  }
  return false;
}

function normalizePathForRule(p) {
  const s = String(p || '/').toLowerCase();
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
}

function pathMatchesRule(pathname, rule) {
  const normP = normalizePathForRule(pathname);
  const normR = normalizePathForRule(rule);
  if (normP === normR) return true;
  if (normR === '/') return normP.startsWith('/');
  return normP.startsWith(`${normR}/`);
}

function findMatchedAuthPath(site, ...paths) {
  if (!site || !Array.isArray(site.auth_redirect_paths) || !site.auth_redirect_paths.length) {
    return null;
  }
  for (const rule of site.auth_redirect_paths) {
    if (paths.some((p) => pathMatchesRule(p, rule))) return rule;
  }
  return null;
}

/**
 * Discover site/subapp directories under a root domain directory.
 */
function loadSiteAppsUnderDir(rootDir) {
  if (!fs.existsSync(rootDir)) return [];
  const directSite = path.join(rootDir, 'site.json');
  if (fs.existsSync(directSite)) {
    return [{ dir: rootDir, site: readJsonSafe(directSite) }];
  }
  const apps = [];
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const subDir = path.join(rootDir, entry.name);
    const subSite = path.join(subDir, 'site.json');
    if (fs.existsSync(subSite)) {
      apps.push({ dir: subDir, site: readJsonSafe(subSite) });
    }
  }
  return apps;
}

/**
 * Discover all site/subapp entries across the entire sites directory.
 */
export function discoverAllSites(sitesDir) {
  if (!fs.existsSync(sitesDir)) return [];
  const all = [];
  for (const entry of fs.readdirSync(sitesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const apps = loadSiteAppsUnderDir(path.join(sitesDir, entry.name));
    all.push(...apps);
  }
  return all;
}

/**
 * O(1) root domain directory resolution: checks candidate domain suffixes directly in sitesDir.
 */
function findRootDomainDir(sitesDir, hostname) {
  const host = hostname.toLowerCase();
  const parts = host.split('.');
  // Check exact host first (handles multi-part platform roots), then progressively shorter suffixes down to eTLD+1
  for (let i = 0; i <= parts.length - 2; i++) {
    const cand = parts.slice(i).join('.');
    const dir = path.join(sitesDir, cand);
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      return { rootDomain: cand, dir };
    }
  }
  const etld = extractRootDomain(host);
  const etldDir = path.join(sitesDir, etld);
  if (fs.existsSync(etldDir) && fs.statSync(etldDir).isDirectory()) {
    return { rootDomain: etld, dir: etldDir };
  }
  return null;
}

/**
 * Merge local user-workspace heal overlay into a loaded page object (non-mutating on skill dir).
 */
export function mergeWorkspaceOverlay(pageObj, siteId, pageId, workspaceDir) {
  if (!workspaceDir) return { page: pageObj, overlayApplied: false };
  const overlayPath = path.join(workspaceDir, 'overlays', ...siteId.split('/'), `${pageId}.overlay.json`);
  if (!fs.existsSync(overlayPath)) return { page: pageObj, overlayApplied: false };

  const overlay = readJsonSafe(overlayPath);
  const merged = structuredClone(pageObj);
  merged.locators = merged.locators || {};

  if (overlay.locators && typeof overlay.locators === 'object') {
    for (const [locName, patch] of Object.entries(overlay.locators)) {
      const base = merged.locators[locName] || {};
      merged.locators[locName] = {
        ...base,
        ...patch,
        fallbacks: patch.fallbacks ?? base.fallbacks,
        i18n: patch.i18n ? { ...(base.i18n || {}), ...patch.i18n } : base.i18n,
        rejected: patch.rejected ?? base.rejected,
      };
    }
  }
  return { page: merged, overlayApplied: true, overlayPath };
}

/**
 * Match a URL against the WebsiteGPS sites directory.
 * Steps:
 *   1. Parse URL + strip locale segments/params
 *   2. O(1) root domain lookup -> subapp selection by domain + longest path_prefix
 *   3. Check auth_redirect_hosts & same-host auth_redirect_paths across site/all sites
 *   4. Match canonical & parameterized pages via URLPattern, extract params
 *   5. Merge shared/*.json locators/overlays + optional workspace heal overlay
 */
export function matchUrl(rawUrl, opts = {}) {
  const sitesDir = opts.sitesDir || path.resolve(process.cwd(), 'sites');
  const workspaceDir = opts.workspaceDir || null;

  let parsedRaw;
  try {
    parsedRaw = new URL(rawUrl);
  } catch (err) {
    return {
      matched: false,
      error: 'INVALID_URL',
      message: `Invalid URL: ${rawUrl}`,
    };
  }

  const { normalizedUrl, url: normUrlObj, locale } = stripLocaleFromUrl(rawUrl);
  const hostname = normUrlObj.hostname.toLowerCase();
  const pathname = normUrlObj.pathname;

  // Step 1: O(1) root domain lookup
  const rootHit = findRootDomainDir(sitesDir, hostname);
  let candidateApps = rootHit ? loadSiteAppsUnderDir(rootHit.dir) : [];

  // If not found by O(1) root dir, check secondary domains listed in site.domains
  // AND check auth_redirect_hosts across sites (e.g. external SSO hosts)
  if (!candidateApps.length) {
    const allSites = discoverAllSites(sitesDir);
    const domainMatches = allSites.filter(({ site }) =>
      Array.isArray(site.domains) && site.domains.some((d) => hostMatchesRule(hostname, d))
    );
    if (domainMatches.length) {
      candidateApps = domainMatches;
    } else {
      const authOwners = allSites.filter(({ site }) =>
        Array.isArray(site.auth_redirect_hosts) &&
        site.auth_redirect_hosts.some((h) => hostMatchesRule(hostname, h))
      );
      if (authOwners.length) {
        return {
          matched: true,
          authRedirect: true,
          redirectHost: hostname,
          affectedSites: authOwners.map((a) => a.site.id),
          locale,
          normalizedUrl,
        };
      }
      return {
        matched: false,
        rootDomain: extractRootDomain(hostname),
        locale,
        normalizedUrl,
      };
    }
  }

  // Step 2: Select best subapp by domain match + longest path_prefix match
  const scoredApps = [];
  for (const app of candidateApps) {
    const { site } = app;
    const domOk = !site.domains || site.domains.some((d) => hostMatchesRule(hostname, d));
    if (!domOk) continue;

    const prefixes = Array.isArray(site.path_prefixes) && site.path_prefixes.length ? site.path_prefixes : ['/'];
    let bestPrefixLen = -1;
    for (const pref of prefixes) {
      if (pref === '/' || pathname === pref || pathname.startsWith(pref.endsWith('/') ? pref : pref + '/')) {
        if (pref.length > bestPrefixLen) bestPrefixLen = pref.length;
      }
    }
    if (bestPrefixLen >= 0) {
      const exactHostBonus = site.domains.includes(hostname) ? 1000 : 0;
      scoredApps.push({ app, score: exactHostBonus + bestPrefixLen });
    }
  }

  if (!scoredApps.length) {
    // Check if this host+path hits a same-host auth_redirect_path of a domain-matching subapp
    const authPathApps = candidateApps.filter(({ site }) => {
      const domOk = !site.domains || site.domains.some((d) => hostMatchesRule(hostname, d));
      return domOk && Boolean(findMatchedAuthPath(site, pathname, parsedRaw.pathname));
    });
    if (authPathApps.length) {
      const matchedAuthPath = findMatchedAuthPath(authPathApps[0].site, pathname, parsedRaw.pathname);
      return {
        matched: true,
        authRedirect: true,
        redirectHost: hostname,
        redirectPath: pathname,
        matchedAuthPath,
        affectedSites: authPathApps.map((a) => a.site.id),
        locale,
        normalizedUrl,
      };
    }

    // Check if this host is an auth_redirect_host of one of the root domain's apps
    const authApps = candidateApps.filter(({ site }) =>
      Array.isArray(site.auth_redirect_hosts) &&
      site.auth_redirect_hosts.some((h) => hostMatchesRule(hostname, h))
    );
    if (authApps.length) {
      return {
        matched: true,
        authRedirect: true,
        redirectHost: hostname,
        affectedSites: authApps.map((a) => a.site.id),
        locale,
        normalizedUrl,
      };
    }
    return {
      matched: false,
      rootDomain: rootHit ? rootHit.rootDomain : extractRootDomain(hostname),
      locale,
      normalizedUrl,
    };
  }

  scoredApps.sort((a, b) => b.score - a.score);
  const chosen = scoredApps[0].app;
  const { site, dir: siteDir } = chosen;

  // Step 2b: Same-host auth_redirect_paths check (prefix or exact path match -> AUTH_REQUIRED)
  const matchedAuthPath = findMatchedAuthPath(site, pathname, parsedRaw.pathname);
  if (matchedAuthPath) {
    return {
      matched: true,
      authRedirect: true,
      redirectHost: hostname,
      redirectPath: pathname,
      matchedAuthPath,
      affectedSites: [site.id],
      site: {
        id: site.id,
        root_domain: site.root_domain,
        subapp: site.subapp || null,
        title: site.title,
        status: site.status,
        health_score: site.health_score ?? null,
        ...(site.locale_region ? { locale_region: site.locale_region } : {}),
        ...(site.multi_locale === true ? { multi_locale: true } : {}),
        ...(site.dom_hints && Object.keys(site.dom_hints).length > 0 ? { dom_hints: site.dom_hints } : {}),
        dir: siteDir,
      },
      locale,
      normalizedUrl,
      sharedLoaded: [],
      page: null,
      capabilities: (site.capabilities || []).map((c) => ({
        id: c.id,
        title: c.title,
        description: c.description,
        status: c.status,
        path: c.path,
      })),
    };
  }

  // Step 3: Load shared bundles
  const sharedLocators = {};
  const sharedOverlays = {};
  const sharedLoaded = [];
  if (Array.isArray(site.shared)) {
    for (const rel of site.shared) {
      const full = path.join(siteDir, rel);
      if (fs.existsSync(full)) {
        const bundle = readJsonSafe(full);
        sharedLoaded.push(rel);
        if (bundle.locators) Object.assign(sharedLocators, bundle.locators);
        if (bundle.overlays) Object.assign(sharedOverlays, bundle.overlays);
      }
    }
  }

  // Step 4: Match pages (both canonical and parameterized), preferring highest specificity & canonical tie-break
  let bestPageMatch = null;
  for (const pageMeta of site.pages || []) {
    const pagePath = path.join(siteDir, pageMeta.path);
    if (!fs.existsSync(pagePath)) continue;
    const pageData = readJsonSafe(pagePath);
    const patterns = pageData.url_patterns || pageMeta.url_patterns || [];

    for (const pat of patterns) {
      // Try normalized (locale-stripped) URL first, then raw URL
      const tryUrls = [normUrlObj, parsedRaw];
      for (const candidateUrl of tryUrls) {
        const res = matchUrlPattern(pat, candidateUrl);
        if (res.matched) {
          const kindBonus = pageData.kind === 'canonical' ? 5 : 0;
          const totalScore = res.specificity + kindBonus;
          if (!bestPageMatch || totalScore > bestPageMatch.score) {
            bestPageMatch = {
              score: totalScore,
              pageMeta,
              pageData,
              pagePath,
              params: res.params,
              matchedPattern: typeof pat === 'string' ? pat : pat.pattern,
            };
          }
          break;
        }
      }
    }
  }

  let resolvedPage = null;
  let overlayApplied = false;
  if (bestPageMatch) {
    const mergedPage = {
      ...bestPageMatch.pageData,
      locators: {
        ...sharedLocators,
        ...(bestPageMatch.pageData.locators || {}),
      },
      overlays: {
        ...sharedOverlays,
        ...(bestPageMatch.pageData.overlays || {}),
      },
    };
    const ov = mergeWorkspaceOverlay(mergedPage, site.id, mergedPage.id, workspaceDir);
    resolvedPage = ov.page;
    overlayApplied = ov.overlayApplied;
  }

  // Check same-host auth redirect heuristic if no page matched and hostname is listed in auth_redirect_hosts
  const isAuthHost =
    !resolvedPage &&
    Array.isArray(site.auth_redirect_hosts) &&
    site.auth_redirect_hosts.some((h) => hostMatchesRule(hostname, h)) &&
    /(?:^|\/|-|_)(login|signin|passport|sso|oauth|auth)(?:$|\/|-|_)/i.test(pathname);

  return {
    matched: true,
    authRedirect: isAuthHost,
    ...(isAuthHost ? { redirectHost: hostname } : {}),
    site: {
      id: site.id,
      root_domain: site.root_domain,
      subapp: site.subapp || null,
      title: site.title,
      status: site.status,
      health_score: site.health_score ?? null,
      ...(site.locale_region ? { locale_region: site.locale_region } : {}),
      ...(site.multi_locale === true ? { multi_locale: true } : {}),
      ...(site.dom_hints && Object.keys(site.dom_hints).length > 0 ? { dom_hints: site.dom_hints } : {}),
      dir: siteDir,
    },
    locale,
    normalizedUrl,
    sharedLoaded,
    page: resolvedPage
      ? {
          id: resolvedPage.id,
          kind: resolvedPage.kind,
          title: resolvedPage.title,
          root_hint: resolvedPage.root_hint || null,
          matchedPattern: bestPageMatch.matchedPattern,
          params: bestPageMatch.params,
          overlayApplied,
          locators: resolvedPage.locators,
          modes: resolvedPage.modes || null,
          overlays: resolvedPage.overlays || null,
        }
      : null,
    capabilities: (site.capabilities || []).map((c) => ({
      id: c.id,
      title: c.title,
      description: c.description,
      status: c.status,
      path: c.path,
    })),
  };
}
