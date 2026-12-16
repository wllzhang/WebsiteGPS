/**
 * WebsiteGPS core/validator.mjs
 * Fail-closed validator & 3-tier registry.json compiler:
 *  1. Validates all 4 JSON schemas (Draft 2020-12, v: 1, additionalProperties: false)
 *  2. Verifies cross-file index consistency & cross-site $ref integrity
 *  3. Emits HASH_CLASS_WARNING for suspected CSS-module / bundler hash classes
 *  4. Hard-blocks credentials, cookies, tokens, JWTs, API keys, PII, personal paths,
 *     and CAPTCHA/anti-bot bypass abuse patterns (SECURITY_BLOCK)
 *  5. Enforces non-empty descriptions across sites, pages, capabilities, and input parameters
 *  6. Enforces --allow-removals=N against previous registry.json
 *  7. Compiles 3-tier progressive sites/registry.json (sites -> subapps -> capabilities)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { SchemaRegistry } from './schema_engine.mjs';
import { discoverAllSites } from './matcher.mjs';
import { ERROR_CODES, WebsiteGPSError } from './errors.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

// ── Privacy, Credential, PII & Abuse Scanners (Hard Errors) ──────────────────
const SECURITY_RULES = [
  {
    id: 'SECRET_PRIVATE_KEY',
    re: /-----BEGIN\s+(?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/,
    msg: 'Embedded private key detected',
  },
  {
    id: 'SECRET_JWT',
    re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
    msg: 'Embedded JWT token detected',
  },
  {
    id: 'SECRET_AUTH_HEADER',
    re: /\b(?:Authorization\s*:\s*(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}|Cookie\s*:\s*[^\n"']{8,})/i,
    msg: 'Embedded Authorization or Cookie header detected',
  },
  {
    id: 'SECRET_SESSION_COOKIE',
    re: /\b(?:sessionid|session_id|csrftoken|access_token|refresh_token|auth_token|SESSDATA|BDUSS)\s*=\s*[A-Za-z0-9._-]{8,}/i,
    msg: 'Embedded session cookie or auth token detected',
  },
  {
    id: 'SECRET_API_KEY',
    re: /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{16,})\b/,
    msg: 'Embedded cloud/API secret key detected',
  },
  {
    id: 'PII_CN_PHONE',
    re: /(?<!\d)1[3-9]\d{9}(?!\d)/,
    msg: 'Potential real mobile phone number (PII) detected',
  },
  {
    id: 'PII_EMAIL',
    re: /\b[A-Za-z0-9._%+-]+@(?!example\.(?:com|org|net)|test\.local|placeholder\.invalid)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
    msg: 'Potential personal email address (PII) detected',
  },
  {
    id: 'PII_LOCAL_PATH',
    re: /(?:[A-Za-z]:(?:\\{1,2}|\/)[Uu]sers(?:\\{1,2}|\/)[^\\/"'\s]+|(?<![A-Za-z0-9._:-])\/(?:Users|home)\/[^/"'\s]+)/,
    msg: 'Personal local filesystem path detected',
  },
  {
    id: 'ABUSE_CAPTCHA_BYPASS',
    re: /\b(?:2captcha|anticaptcha|anti-captcha|capsolver|ruokuai|deathbycaptcha|bypass[_\s-]?captcha|solve[_\s-]?recaptcha|credential[_\s-]?stuffing|brute[_\s-]?force[_\s-]?login)\b/i,
    msg: 'Prohibited CAPTCHA bypass or credential-abuse pattern detected',
  },
];

// ── Hash-Class Linter (Warnings) ─────────────────────────────────────────────
const HASH_CLASS_TOKEN_RE =
  /^(?:css-[a-z0-9]{4,}|sc-[A-Za-z]{5,}|jsx-\d{5,}|_[A-Za-z0-9]{6,}|[A-Za-z0-9_-]+__[A-Za-z0-9_-]+___[A-Za-z0-9]{4,}|[A-Za-z][A-Za-z0-9_-]*[-_][0-9a-f]{6,})$/i;

const COMMON_UPPER_ACRONYMS =
  /^(?:ID|UI|UX|AI|OS|IO|URL|API|DOM|CSS|SVG|PNG|JPG|GIF|PDF|OTP|SMS|SDK|CTA|SEO|IME|FPS|FAQ|VIP|B2B|C2C)$/;

const COMMON_SHORT_UI_ABBR = new Set([
  'btn', 'txt', 'img', 'msg', 'src', 'ref', 'cfg', 'ops', 'ctx', 'svg', 'css', 'dom', 'url', 'api', 'nav', 'bar', 'box',
  'row', 'col', 'tab', 'tag', 'tip', 'top', 'sub', 'mid', 'min', 'max', 'len', 'idx', 'pos', 'num', 'cnt', 'sum', 'fmt',
  'hdr', 'ftr', 'tgt', 'opt', 'err', 'req', 'res', 'cur', 'new', 'old', 'raw', 'web', 'app', 'dev', 'pro', 'hub', 'lab',
  'log', 'dir', 'env', 'map', 'set', 'get', 'add', 'del', 'put', 'has', 'can', 'not', 'off', 'pre', 'end', 'key', 'val',
  'pad', 'gap', 'cls', 'chk', 'sel', 'inp', 'lbl', 'dlg', 'pop', 'ico', 'pic', 'vid', 'aud', 'doc', 'pdf', 'csv', 'xml',
  'pwd', 'usr', 'uid', 'gid', 'pid', 'sid', 'tid', 'rid', 'aid', 'bid', 'cid', 'did', 'eid', 'fid', 'oid', 'xid', 'act',
  'alt', 'bg', 'fg', 'hd', 'bd', 'ft', 'wrp', 'ctn', 'itm', 'lst', 'pnl', 'tbl', 'tr', 'td', 'th', 'ul', 'li', 'is', 'in',
  'on', 'to', 'no', 'by', 'up', 'go', 'my', 're', 'at', 'as', 'or', 'if', 'of', 'ok', 'id', 'ui', 'ux', 'ai', 'ad', 'qa',
]);

/**
 * Detects digitless 6-char mixed-case CSS-Modules hash suffixes (e.g. ByteDance
 * `card-DIeeiS`, `box-DIbwVi`, `wrap-EdbKED`, `item-YnxfqW`, `row-pQJmjk`,
 * `video-card-sfaSzz`) while preserving TitleCase/camelCase semantic classes
 * (`Button`, `Header`, `Wrapper`, `Container`, `NavBar`, `isOpen`, `userID`).
 */
function isMixedCaseAlpha6Hash(cls) {
  const m = cls.match(/^[A-Za-z][A-Za-z0-9_-]*-([A-Za-z]{6})$/);
  if (!m) return false;
  const suf = m[1];
  if (!(/[A-Z]/.test(suf) && /[a-z]/.test(suf))) return false;
  // Standard single-word TitleCase (e.g. Button, Header, Footer, Dialog, Select, Active)
  if (/^[A-Z][a-z]{5}$/.test(suf)) return false;

  let transitions = 0;
  for (let i = 1; i < 6; i++) {
    if ((suf[i] >= 'A' && suf[i] <= 'Z') !== (suf[i - 1] >= 'A' && suf[i - 1] <= 'Z')) {
      transitions++;
    }
  }

  // Ends with uppercase letter (exclude lower + known acronym like userID, getURL, mainUI)
  if (/[A-Z]$/.test(suf)) {
    const acMatch = suf.match(/^([a-z]{2,4})([A-Z]{2,4})$/);
    if (acMatch && COMMON_UPPER_ACRONYMS.test(acMatch[2])) return false;
    return true;
  }

  // Contains 2+ consecutive uppercase letters (exclude known acronym + TitleWord like UIView, AIForm)
  if (/[A-Z]{2}/.test(suf)) {
    const leadAc = suf.match(/^([A-Z]{2,3})([A-Z][a-z]{2,3})$/);
    if (leadAc && COMMON_UPPER_ACRONYMS.test(leadAc[1])) return false;
    return true;
  }

  // High case-alternation entropy (>= 4 transitions in 6 letters, e.g. vbIsTx)
  if (transitions >= 4) return true;

  // Lower-transition mixed-case: flag only non-linguistic base52 gibberish segments
  const parts = suf.split(/(?=[A-Z])/).filter(Boolean);
  for (const part of parts) {
    const lp = part.toLowerCase();
    if (COMMON_SHORT_UI_ABBR.has(lp)) continue;
    if (part.length >= 2 && !/[aeiouy]/i.test(lp)) return true;
    if (
      /[^aeiouy]{3}/i.test(lp) &&
      !/(?:str|scr|spr|spl|thr|shr|chr|sch|ght|tch|nch|rst|nds|nts|cts|pts|rth|lth|nth)/i.test(lp)
    ) {
      return true;
    }
  }
  return false;
}

export function isLikelyHashClass(cls) {
  if (!cls) return false;
  if (HASH_CLASS_TOKEN_RE.test(cls)) return true;
  const m = cls.match(/[-_]([A-Za-z0-9]{5,})$/);
  if (m) {
    const suf = m[1];
    if (
      /[0-9]/.test(suf) &&
      /[A-Za-z]/.test(suf) &&
      !/^(v\d+|h[1-6]|col\d+|row\d+|size\d+|lg\d+|md\d+|sm\d+|xs\d+|xl\d+|2xl|3xl|mt\d+|mb\d+|px\d+|py\d+|w\d+|h\d+)$/i.test(
        suf
      )
    ) {
      return true;
    }
  }
  if (isMixedCaseAlpha6Hash(cls)) return true;
  return false;
}

export function extractClassTokensFromCss(selector) {
  const classes = [];
  const re = /\.([A-Za-z_-][A-Za-z0-9_-]*)/g;
  let m;
  while ((m = re.exec(selector)) !== null) {
    classes.push(m[1]);
  }
  return classes;
}

export function scanContentSecurity(content, filePath) {
  const findings = [];
  for (const rule of SECURITY_RULES) {
    const match = rule.re.exec(content);
    if (match) {
      findings.push({
        code: ERROR_CODES.SECURITY_BLOCK,
        rule: rule.id,
        file: filePath,
        message: rule.msg,
        excerpt: match[0].slice(0, 24) + (match[0].length > 24 ? '...' : ''),
      });
    }
  }
  return findings;
}

const SINGLE_LANG_CSS_ATTR_RE =
  /(?:aria-label|placeholder|title)\s*[*^$~|]?=\s*['"][A-Za-z\u4e00-\u9fff\u3040-\u30ff][^'"]*['"]/i;

function lintLocatorsMap(locatorsMap, filePath, warnings, opts = {}) {
  if (!locatorsMap || typeof locatorsMap !== 'object') return;
  const checkMultiLocaleCss = Boolean(opts.checkMultiLocaleCss);
  for (const [locName, spec] of Object.entries(locatorsMap)) {
    if (!spec || typeof spec !== 'object') continue;
    const primitives = [];
    if (spec.primary) primitives.push({ label: 'primary', prim: spec.primary });
    if (Array.isArray(spec.fallbacks)) {
      spec.fallbacks.forEach((fb, idx) => {
        if (fb && fb.locator) primitives.push({ label: `fallbacks[${idx}]`, prim: fb.locator });
      });
    }

    const inspectPrim = (prim, label) => {
      if (!prim) return;
      if (prim.type === 'css' && typeof prim.selector === 'string') {
        for (const cls of extractClassTokensFromCss(prim.selector)) {
          if (isLikelyHashClass(cls)) {
            warnings.push({
              code: 'HASH_CLASS_WARNING',
              file: filePath,
              locator: locName,
              path: label,
              className: cls,
              message: `Suspected hashed CSS class ".${cls}" in selector "${prim.selector}"; prefer role_name, anchored, or data-testid.`,
            });
          }
        }
        if (checkMultiLocaleCss && label === 'primary' && SINGLE_LANG_CSS_ATTR_RE.test(prim.selector)) {
          warnings.push({
            code: 'SINGLE_LANG_CSS_WARNING',
            file: filePath,
            locator: locName,
            path: label,
            selector: prim.selector,
            message: `Primary CSS selector "${prim.selector}" hardcodes a single-language aria-label/placeholder/title attribute on a multi-locale site; use role_name with i18n dictionary or a language-agnostic attribute.`,
          });
        }
      } else if (prim.type === 'anchored') {
        if (prim.anchor && prim.anchor.css) inspectPrim({ type: 'css', selector: prim.anchor.css }, `${label}.anchor`);
        if (prim.container && prim.container.selector) {
          inspectPrim({ type: 'css', selector: prim.container.selector }, `${label}.container`);
        }
        if (prim.target) inspectPrim(prim.target, `${label}.target`);
      }
    };

    for (const p of primitives) inspectPrim(p.prim, p.label);

    if (spec.fingerprint && Array.isArray(spec.fingerprint.semanticClasses)) {
      for (const cls of spec.fingerprint.semanticClasses) {
        if (isLikelyHashClass(cls)) {
          warnings.push({
            code: 'HASH_CLASS_WARNING',
            file: filePath,
            locator: locName,
            path: 'fingerprint.semanticClasses',
            className: cls,
            message: `Suspected hashed class "${cls}" in fingerprint.semanticClasses.`,
          });
        }
      }
    }
  }
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

/**
 * Compile 3-tier progressive registry.json from discovered validated sites.
 */
export function compileRegistry(siteRecords) {
  const sitesMap = new Map();
  const subapps = [];
  const capabilities = [];

  for (const rec of siteRecords) {
    const { site, capDetails } = rec;
    const root = site.root_domain;
    if (!sitesMap.has(root)) {
      sitesMap.set(root, {
        root_domain: root,
        subapps: [],
        capability_count: 0,
        health_scores: [],
      });
    }
    const bucket = sitesMap.get(root);
    if (site.subapp) bucket.subapps.push(site.subapp);
    bucket.capability_count += (site.capabilities || []).length;
    if (typeof site.health_score === 'number') bucket.health_scores.push(site.health_score);

    subapps.push({
      id: site.id,
      root_domain: root,
      subapp: site.subapp || null,
      title: site.title,
      description: site.description,
      domains: site.domains,
      path_prefixes: site.path_prefixes || ['/'],
      auth_redirect_hosts: site.auth_redirect_hosts || [],
      ...(Array.isArray(site.auth_redirect_paths) && site.auth_redirect_paths.length
        ? { auth_redirect_paths: site.auth_redirect_paths }
        : {}),
      ...(site.locale_region ? { locale_region: site.locale_region } : {}),
      ...(site.multi_locale === true ? { multi_locale: true } : {}),
      ...(site.dom_hints && typeof site.dom_hints === 'object' && Object.keys(site.dom_hints).length > 0
        ? { dom_hints: site.dom_hints }
        : {}),
      status: site.status,
      health_score: site.health_score ?? null,
      page_count: (site.pages || []).length,
      capability_ids: (site.capabilities || []).map((c) => c.id),
    });

    for (const cap of capDetails) {
      capabilities.push({
        site_id: site.id,
        id: cap.id,
        title: cap.title,
        description: cap.description,
        status: cap.status,
        ...(cap.last_verified_at ? { last_verified_at: cap.last_verified_at } : {}),
        strategies: (cap.strategies || []).map((s) => s.type),
        annotations: cap.annotations,
        modes: cap.modes || [],
        default_mode: cap.default_mode || null,
        retry_policy: cap.retry_policy,
        path: `${site.id}/capabilities/${cap.id}/capability.json`,
      });
    }
  }

  const tier1Sites = Array.from(sitesMap.values())
    .map((b) => ({
      root_domain: b.root_domain,
      layout: b.subapps.length > 0 ? 'multi_app' : 'flat',
      subapps: b.subapps.sort(),
      capability_count: b.capability_count,
      health_score: b.health_scores.length
        ? Number((b.health_scores.reduce((x, y) => x + y, 0) / b.health_scores.length).toFixed(4))
        : null,
    }))
    .sort((a, b) => a.root_domain.localeCompare(b.root_domain));

  subapps.sort((a, b) => a.id.localeCompare(b.id));
  capabilities.sort((a, b) => `${a.site_id}/${a.id}`.localeCompare(`${b.site_id}/${b.id}`));

  return {
    v: 1,
    generated_at: new Date().toISOString(),
    summary: {
      sites: tier1Sites.length,
      subapps: subapps.length,
      capabilities: capabilities.length,
    },
    tiers: {
      sites: tier1Sites,
      subapps,
      capabilities,
    },
  };
}

/**
 * Validate all schemas and site maps in `sitesDir`, enforce security/lint/removal gates,
 * and build the 3-tier registry.
 */
export function validateSites(opts = {}) {
  const repoRoot = opts.repoRoot || REPO_ROOT;
  const schemasDir = opts.schemasDir || path.join(repoRoot, 'schemas');
  const sitesDir = opts.sitesDir || path.join(repoRoot, 'sites');
  const allowRemovals = Number.isInteger(opts.allowRemovals) ? opts.allowRemovals : 0;
  const registryPath = opts.registryPath || path.join(sitesDir, 'registry.json');
  const writeRegistry = Boolean(opts.writeRegistry);

  const errors = [];
  const securityViolations = [];
  const warnings = [];

  // Step 1: Load and verify all 4 official JSON schemas
  const requiredSchemas = [
    'site.schema.json',
    'page.schema.json',
    'locators.schema.json',
    'capability.schema.json',
  ];
  const registry = new SchemaRegistry();
  for (const name of requiredSchemas) {
    const sp = path.join(schemasDir, name);
    if (!fs.existsSync(sp)) {
      errors.push({ file: sp, message: `Missing required schema: ${name}` });
      continue;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(sp, 'utf8'));
      registry.addSchema(parsed, name);
    } catch (err) {
      errors.push({ file: sp, message: `Invalid JSON in schema ${name}: ${err.message}` });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, securityViolations, warnings, registry: null, checkedFiles: 0 };
  }

  // Step 2: Discover sites and validate every file
  const discovered = discoverAllSites(sitesDir);
  const allSiteIds = new Set(discovered.map((d) => d.site.id));
  const siteRecords = [];
  let checkedFiles = 0;

  // Scan ALL text files under sitesDir for security/PII/abuse (excluding registry.json)
  for (const file of walkFiles(sitesDir)) {
    if (path.resolve(file) === path.resolve(registryPath)) continue;
    if (!/\.(json|md|js|mjs|txt)$/i.test(file)) continue;
    const raw = fs.readFileSync(file, 'utf8');
    const sec = scanContentSecurity(raw, file);
    if (sec.length) securityViolations.push(...sec);
  }

  for (const { dir: siteDir, site } of discovered) {
    const siteFile = path.join(siteDir, 'site.json');
    checkedFiles++;

    // Validate site.json against site.schema.json
    const sRes = registry.validate('site.schema.json', site);
    if (!sRes.valid) {
      for (const e of sRes.errors) {
        errors.push({ file: siteFile, path: e.path, message: e.message });
      }
    }

    // Verify directory deterministic rule: level-1 dir === root_domain
    const relFromSites = path.relative(sitesDir, siteDir).split(path.sep);
    if (relFromSites[0] !== site.root_domain) {
      errors.push({
        file: siteFile,
        path: '$.root_domain',
        message: `Level-1 directory "${relFromSites[0]}" must match root_domain "${site.root_domain}"`,
      });
    }
    if (relFromSites.length === 2 && site.subapp !== relFromSites[1]) {
      errors.push({
        file: siteFile,
        path: '$.subapp',
        message: `Level-2 directory "${relFromSites[1]}" must match subapp "${site.subapp}"`,
      });
    }

    const checkMultiLocaleCss = site.multi_locale === true;

    // Validate shared bundles
    const sharedLocatorKeys = new Set();
    for (const rel of site.shared || []) {
      const full = path.join(siteDir, rel);
      if (!fs.existsSync(full)) {
        errors.push({ file: siteFile, path: '$.shared', message: `Missing shared file: ${rel}` });
        continue;
      }
      checkedFiles++;
      try {
        const bundle = JSON.parse(fs.readFileSync(full, 'utf8'));
        const res = registry.validate('locators.schema.json', bundle);
        if (!res.valid) {
          for (const e of res.errors) errors.push({ file: full, path: e.path, message: e.message });
        }
        for (const k of Object.keys(bundle.locators || {})) sharedLocatorKeys.add(k);
        lintLocatorsMap(bundle.locators, full, warnings, { checkMultiLocaleCss });
      } catch (err) {
        errors.push({ file: full, message: `JSON parse failed: ${err.message}` });
      }
    }

    // Validate pages
    const pageIds = new Set();
    const pageLocatorKeysById = new Map();
    for (const pMeta of site.pages || []) {
      pageIds.add(pMeta.id);
      const full = path.join(siteDir, pMeta.path);
      if (!fs.existsSync(full)) {
        errors.push({ file: siteFile, path: '$.pages', message: `Missing page file: ${pMeta.path}` });
        continue;
      }
      checkedFiles++;
      try {
        const pageObj = JSON.parse(fs.readFileSync(full, 'utf8'));
        const res = registry.validate('page.schema.json', pageObj);
        if (!res.valid) {
          for (const e of res.errors) errors.push({ file: full, path: e.path, message: e.message });
        }
        if (pageObj.id !== pMeta.id) {
          errors.push({ file: full, path: '$.id', message: `Page id "${pageObj.id}" differs from site.json "${pMeta.id}"` });
        }
        if (pageObj.kind !== pMeta.kind) {
          errors.push({ file: full, path: '$.kind', message: `Page kind "${pageObj.kind}" differs from site.json "${pMeta.kind}"` });
        }

        const pageLocKeys = new Set(sharedLocatorKeys);
        for (const k of Object.keys(pageObj.locators || {})) pageLocKeys.add(k);
        lintLocatorsMap(pageObj.locators, full, warnings, { checkMultiLocaleCss });
        if (pageObj.modes) {
          for (const m of Object.values(pageObj.modes)) {
            if (m && m.locators) {
              for (const k of Object.keys(m.locators)) pageLocKeys.add(k);
              lintLocatorsMap(m.locators, full, warnings, { checkMultiLocaleCss });
            }
          }
        }
        if (pageObj.overlays) {
          for (const ov of Object.values(pageObj.overlays)) {
            if (ov && ov.locators) {
              for (const k of Object.keys(ov.locators)) pageLocKeys.add(k);
              lintLocatorsMap(ov.locators, full, warnings, { checkMultiLocaleCss });
            }
          }
        }
        pageLocatorKeysById.set(pageObj.id, pageLocKeys);

        // Verify wait_ready.locator references an existing locator on this page or shared bundle
        if (pageObj.wait_ready && pageObj.wait_ready.locator && !pageLocKeys.has(pageObj.wait_ready.locator)) {
          errors.push({
            file: full,
            path: '$.wait_ready.locator',
            message: `wait_ready.locator "${pageObj.wait_ready.locator}" not found in page locators or shared bundles`,
          });
        }

        // Verify depends_on (locators, mode IDs, or overlay IDs per SPEC.md) and mode.trigger_locator
        const pageValidDeps = new Set(pageLocKeys);
        for (const mKey of Object.keys(pageObj.modes || {})) pageValidDeps.add(mKey);
        for (const ovKey of Object.keys(pageObj.overlays || {})) pageValidDeps.add(ovKey);
        const checkDependsOn = (locMap, basePath) => {
          for (const [locName, spec] of Object.entries(locMap || {})) {
            if (!spec || !Array.isArray(spec.depends_on)) continue;
            for (const dep of spec.depends_on) {
              if (!pageValidDeps.has(dep)) {
                errors.push({
                  file: full,
                  path: `${basePath}.${locName}.depends_on`,
                  message: `Dangling depends_on locator "${dep}" not found in page locators, modes, overlays, or shared bundles`,
                });
              }
            }
          }
        };
        checkDependsOn(pageObj.locators, '$.locators');
        for (const [mKey, m] of Object.entries(pageObj.modes || {})) {
          if (!m || typeof m !== 'object') continue;
          if (typeof m.trigger_locator === 'string' && !pageLocKeys.has(m.trigger_locator)) {
            errors.push({
              file: full,
              path: `$.modes.${mKey}.trigger_locator`,
              message: `Dangling mode trigger_locator "${m.trigger_locator}" not found in page locators or shared bundles`,
            });
          }
          checkDependsOn(m.locators, `$.modes.${mKey}.locators`);
        }
        for (const [ovKey, ov] of Object.entries(pageObj.overlays || {})) {
          if (!ov || typeof ov !== 'object') continue;
          checkDependsOn(ov.locators, `$.overlays.${ovKey}.locators`);
        }
      } catch (err) {
        errors.push({ file: full, message: `JSON parse failed: ${err.message}` });
      }
    }

    // Validate capabilities
    const capDetails = [];
    for (const cMeta of site.capabilities || []) {
      const full = path.join(siteDir, cMeta.path);
      if (!fs.existsSync(full)) {
        errors.push({ file: siteFile, path: '$.capabilities', message: `Missing capability file: ${cMeta.path}` });
        continue;
      }
      checkedFiles++;
      try {
        const capObj = JSON.parse(fs.readFileSync(full, 'utf8'));
        const res = registry.validate('capability.schema.json', capObj);
        if (!res.valid) {
          for (const e of res.errors) errors.push({ file: full, path: e.path, message: e.message });
        }
        if (capObj.id !== cMeta.id) {
          errors.push({ file: full, path: '$.id', message: `Capability id "${capObj.id}" differs from site.json "${cMeta.id}"` });
        }
        // Verify non-empty descriptions on all inputSchema properties
        if (capObj.inputSchema && capObj.inputSchema.properties) {
          for (const [propName, propSchema] of Object.entries(capObj.inputSchema.properties)) {
            if (!propSchema || typeof propSchema.description !== 'string' || !propSchema.description.trim()) {
              errors.push({
                file: full,
                path: `$.inputSchema.properties.${propName}.description`,
                message: `Input parameter "${propName}" must have a non-empty description`,
              });
            }
          }
        }
        // Verify local page references exist and gather available slots
        const capAvailableSlots = new Set(sharedLocatorKeys);
        let hasCrossSitePageRef = false;
        for (const pRef of capObj.pages || []) {
          if (typeof pRef === 'string') {
            if (!pageIds.has(pRef)) {
              errors.push({
                file: full,
                path: '$.pages',
                message: `Referenced local page "${pRef}" not found in ${site.id}/site.json`,
              });
            } else {
              const pLocs = pageLocatorKeysById.get(pRef);
              if (pLocs) for (const k of pLocs) capAvailableSlots.add(k);
            }
          } else if (pRef && typeof pRef.$ref === 'string') {
            hasCrossSitePageRef = true;
            const targetSite = pRef.$ref.split('#')[0];
            if (!allSiteIds.has(targetSite)) {
              errors.push({
                file: full,
                path: '$.pages.$ref',
                message: `Cross-site page $ref target site "${targetSite}" not found`,
              });
            }
          }
        }
        // Verify explicitly declared guide file stays inside capDir and is a regular file
        const capDir = path.dirname(full);
        const isContainedFile = (baseDir, relPath) => {
          const resolvedBase = path.resolve(baseDir);
          const resolvedTarget = path.resolve(baseDir, relPath);
          const rel = path.relative(resolvedBase, resolvedTarget);
          if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
            return { ok: false, reason: 'escapes capability directory', target: resolvedTarget };
          }
          let st;
          try {
            st = fs.statSync(resolvedTarget);
          } catch {
            return { ok: false, reason: 'does not exist', target: resolvedTarget };
          }
          if (!st.isFile()) {
            return { ok: false, reason: 'is not a regular file', target: resolvedTarget };
          }
          return { ok: true, target: resolvedTarget };
        };
        if (typeof capObj.guide === 'string' && capObj.guide.trim()) {
          const gCheck = isContainedFile(capDir, capObj.guide);
          if (!gCheck.ok) {
            errors.push({
              file: full,
              path: '$.guide',
              message: `Declared guide file "${capObj.guide}" ${gCheck.reason}`,
            });
          }
        }
        // Verify strategy slot references and runner/entry integrity
        for (let si = 0; si < (capObj.strategies || []).length; si++) {
          const strat = capObj.strategies[si];
          if (strat && strat.slots && !hasCrossSitePageRef) {
            for (const bucket of ['required', 'optional']) {
              for (const slotName of strat.slots[bucket] || []) {
                if (!capAvailableSlots.has(slotName)) {
                  errors.push({
                    file: full,
                    path: `$.strategies[${si}].slots.${bucket}`,
                    message: `Dangling slot "${slotName}" not found in referenced pages or shared bundles`,
                  });
                }
              }
            }
          }
          if (strat && strat.runner) {
            const rCheck = isContainedFile(capDir, strat.runner);
            if (!rCheck.ok) {
              errors.push({
                file: full,
                path: `$.strategies[${si}].runner`,
                message: `Declared runner file "${strat.runner}" ${rCheck.reason}`,
              });
            } else {
              const runnerPath = rCheck.target;
              const runnerSrc = fs.readFileSync(runnerPath, 'utf8');
              try {
                new vm.Script(runnerSrc, { filename: runnerPath });
              } catch (syntaxErr) {
                errors.push({
                  file: runnerPath,
                  path: `$.strategies[${si}].runner`,
                  message: `Runner JS syntax error: ${syntaxErr.message}`,
                });
              }
              if (strat.entry) {
                const entryRe = new RegExp(`\\b${String(strat.entry).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
                if (!entryRe.test(runnerSrc)) {
                  errors.push({
                    file: full,
                    path: `$.strategies[${si}].entry`,
                    message: `Declared runner entry "${strat.entry}" not found in ${strat.runner}`,
                  });
                }
              }
            }
          }
        }
        // Verify cross-site handoffs
        for (const h of capObj.handoffs || []) {
          if (h && typeof h.$ref === 'string') {
            const targetSite = h.$ref.split('#')[0];
            if (!allSiteIds.has(targetSite)) {
              errors.push({
                file: full,
                path: '$.handoffs.$ref',
                message: `Cross-site handoff $ref target site "${targetSite}" not found`,
              });
            }
          }
        }
        capDetails.push(capObj);
      } catch (err) {
        errors.push({ file: full, message: `JSON parse failed: ${err.message}` });
      }
    }

    // Verify site cross_site_refs
    for (const ref of site.cross_site_refs || []) {
      const targetSite = String(ref.$ref || '').split('#')[0];
      if (targetSite && !allSiteIds.has(targetSite)) {
        errors.push({
          file: siteFile,
          path: '$.cross_site_refs',
          message: `Cross-site $ref target "${targetSite}" not found in sitesDir`,
        });
      }
    }

    siteRecords.push({ dir: siteDir, site, capDetails });
  }

  // Step 3: Compile 3-tier registry & enforce --allow-removals=N
  const compiledRegistry = compileRegistry(siteRecords);
  let removedEntries = [];
  if (fs.existsSync(registryPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
      const prevCaps = new Set(
        ((prev.tiers && prev.tiers.capabilities) || []).map((c) => `${c.site_id}/${c.id}`)
      );
      const nextCaps = new Set(compiledRegistry.tiers.capabilities.map((c) => `${c.site_id}/${c.id}`));
      for (const oldKey of prevCaps) {
        if (!nextCaps.has(oldKey)) removedEntries.push(oldKey);
      }
      if (removedEntries.length > allowRemovals) {
        errors.push({
          code: ERROR_CODES.ARGUMENT_ERROR,
          file: registryPath,
          message: `Blocked accidental removal of ${removedEntries.length} capabilities (${removedEntries.join(', ')}); pass --allow-removals=${removedEntries.length} to permit.`,
        });
      }
    } catch {
      // Ignore corrupt previous registry; allow fresh compile
    }
  }

  const ok = errors.length === 0 && securityViolations.length === 0;

  if (ok && writeRegistry) {
    const regDir = path.dirname(registryPath);
    fs.mkdirSync(regDir, { recursive: true });
    const tmpReg = path.join(regDir, `.registry.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
    const retryable = new Set(['EPERM', 'EACCES', 'EBUSY']);
    try {
      fs.writeFileSync(tmpReg, JSON.stringify(compiledRegistry, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
      const maxAttempts = process.platform === 'win32' ? 4 : 1;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          fs.renameSync(tmpReg, registryPath);
          break;
        } catch (err) {
          if (attempt < maxAttempts && err && retryable.has(err.code)) {
            const until = Date.now() + attempt * 15;
            while (Date.now() < until) {}
            continue;
          }
          throw err;
        }
      }
    } catch (err) {
      try {
        fs.unlinkSync(tmpReg);
      } catch {}
      throw err;
    }
  }

  return {
    ok,
    checkedFiles,
    sitesCount: discovered.length,
    errors,
    securityViolations,
    warnings,
    removedEntries,
    registry: compiledRegistry,
  };
}

export function assertValidSites(opts = {}) {
  const result = validateSites(opts);
  if (result.securityViolations.length > 0) {
    throw new WebsiteGPSError(
      ERROR_CODES.SECURITY_BLOCK,
      `Blocked ${result.securityViolations.length} privacy/credential/abuse violation(s)`,
      { details: result.securityViolations }
    );
  }
  if (!result.ok) {
    throw new WebsiteGPSError(
      ERROR_CODES.ARGUMENT_ERROR,
      `Validation failed with ${result.errors.length} error(s)`,
      { details: result.errors }
    );
  }
  return result;
}
