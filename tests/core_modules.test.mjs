import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractRootDomain, matchUrl, matchUrlPattern, stripLocaleFromUrl } from '../core/matcher.mjs';
import { applyHealEvent, applyHealTransition, stripRuntimeVars } from '../core/healer.mjs';
import { isLikelyHashClass, scanContentSecurity, validateSites } from '../core/validator.mjs';
import { formatReceipt, readLedger, recordRun, summarizeStats } from '../core/stats.mjs';
import { runCli } from '../core/cli.mjs';
import { ERROR_CODES, EXIT_CODES } from '../core/errors.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const FIXTURE_SITES_DIR = path.join(REPO_ROOT, 'tests', 'fixtures', 'sites');
const PROD_SITES_DIR = path.join(REPO_ROOT, 'sites');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('core/matcher.mjs', () => {
  it('extracts eTLD+1 root domains and strips BCP-47 locale path/query segments', () => {
    assert.equal(extractRootDomain('creator.douyin.com'), 'douyin.com');
    assert.equal(extractRootDomain('www.bbc.co.uk'), 'bbc.co.uk');
    assert.equal(extractRootDomain('channels.weixin.qq.com'), 'weixin.qq.com');

    const stripped = stripLocaleFromUrl('https://flow.google.com/en-US/fx/tools/flow/project/proj_42?hl=zh-CN&view=grid');
    assert.equal(stripped.locale, 'zh-CN');
    assert.equal(stripped.normalizedUrl, 'https://flow.google.com/fx/tools/flow/project/proj_42?view=grid');
  });

  it('routes multi-app path-prefix splits, subdomains, flat sites, auth_redirect_hosts, shared bundles, and param extraction', () => {
    // 1. Fanqie dual-side same-host split (/main/writer vs /page/:book_id)
    const writerMatch = matchUrl(
      'https://fanqienovel.com/main/writer/7123456/publish/?draft_id=dr_99',
      { sitesDir: FIXTURE_SITES_DIR }
    );
    assert.equal(writerMatch.matched, true);
    assert.equal(writerMatch.site.id, 'fanqienovel.com/writer');
    assert.equal(writerMatch.page.id, 'chapter_editor');
    assert.equal(writerMatch.page.kind, 'parameterized');
    assert.deepEqual(writerMatch.page.params, { book_id: '7123456', draft_id: 'dr_99' });

    const readerMatch = matchUrl('https://fanqienovel.com/page/7999888', { sitesDir: FIXTURE_SITES_DIR });
    assert.equal(readerMatch.matched, true);
    assert.equal(readerMatch.site.id, 'fanqienovel.com/reader');
    assert.deepEqual(readerMatch.page.params, { book_id: '7999888' });

    // 2. Flat single-app site (letsign.com) with wildcard host URLPattern
    const signMatch = matchUrl('https://sign.letsign.com/sign/ct_2026_01', { sitesDir: FIXTURE_SITES_DIR });
    assert.equal(signMatch.matched, true);
    assert.equal(signMatch.site.id, 'letsign.com');
    assert.equal(signMatch.site.subapp, null);
    assert.deepEqual(signMatch.page.params, { contract_id: 'ct_2026_01' });

    // 3. WeChat Channels merges shared/shell.json into matched page
    const wxMatch = matchUrl('https://channels.weixin.qq.com/platform/post/create', { sitesDir: FIXTURE_SITES_DIR });
    assert.equal(wxMatch.matched, true);
    assert.equal(wxMatch.site.id, 'weixin.qq.com/channels');
    assert.equal(wxMatch.page.root_hint, 'shadow:wujie-app');
    assert.ok(wxMatch.page.locators.user_avatar, 'Shared shell locator must be merged');
    assert.ok(wxMatch.page.locators.save_draft_btn);
    assert.ok(wxMatch.page.overlays.toast_notice);

    // 4. Locale-prefixed Google Flow URL matches parameterized page cleanly
    const flowMatch = matchUrl('https://flow.google.com/ja/fx/tools/flow/project/p_abc123?hl=ja', {
      sitesDir: FIXTURE_SITES_DIR,
    });
    assert.equal(flowMatch.matched, true);
    assert.equal(flowMatch.site.id, 'google.com/flow');
    assert.equal(flowMatch.locale, 'ja');
    assert.deepEqual(flowMatch.page.params, { project_id: 'p_abc123' });

    // 5. auth_redirect_hosts detection
    const authHit = matchUrl('https://sso.douyin.com/login?next=creator', { sitesDir: FIXTURE_SITES_DIR });
    assert.equal(authHit.matched, true);
    assert.equal(authHit.authRedirect, true);
    assert.ok(authHit.affectedSites.includes('douyin.com/creator'));
  });

  it('supports URLPattern custom regex params and optional params', () => {
    const m = matchUrlPattern('https://example.com/books/:id(\\d+)/:tab?', 'https://example.com/books/42');
    assert.equal(m.matched, true);
    assert.equal(m.params.id, '42');
    assert.equal(m.params.tab, undefined);
    const bad = matchUrlPattern('https://example.com/books/:id(\\d+)', 'https://example.com/books/abc');
    assert.equal(bad.matched, false);
  });
});

describe('core/healer.mjs', () => {
  it('enforces post-verify gate, DOM identity gate, %var% stripping, 2-hit consensus promotion, rejected[] blacklist, and read-only skill protection', () => {
    const existing = {
      description: 'Save Draft Button',
      primary: { type: 'css', selector: '#broken-save-v1' },
      status: 'verified',
    };

    // 1. Failed verify -> NEVER write fallback, MUST record into rejected[]
    const failed = applyHealTransition(existing, {
      heal: {
        heal_mode: 'normal',
        score: 0.91,
        margin: 0.35,
        verified_unique: true,
        candidate_locator: { type: 'css', selector: '.wrong-btn' },
        candidate_signature: 'button|button||Cancel|0',
      },
      verify: { passed: false, outcome: 'error', reason: 'toast_not_seen' },
    });
    assert.equal(failed.action, 'rejected');
    assert.equal(failed.locator.primary.selector, '#broken-save-v1');
    assert.equal(failed.locator.rejected.length, 1);
    assert.equal(failed.locator.rejected[0].selector, '.wrong-btn');

    // 2. Unverified DOM identity -> skipped
    const nonUnique = applyHealTransition(existing, {
      heal: {
        heal_mode: 'normal',
        score: 0.9,
        margin: 0.3,
        verified_unique: false,
        candidate_locator: { type: 'css', selector: 'button' },
      },
      verify: { passed: true, outcome: 'ok' },
    });
    assert.equal(nonUnique.action, 'skipped');
    assert.equal(nonUnique.written, false);

    // 3. %var% placeholder stripping
    const scrubbed = stripRuntimeVars(
      { type: 'role_name', role: 'link', name: 'Open My Secret Novel 2026' },
      { book_title: 'My Secret Novel 2026' }
    );
    assert.equal(scrubbed.name, 'Open %book_title%');

    // 4. Cross-locale verified hit 1 -> probation + i18n append; hit 2 -> consensus promotion to primary
    const wsDir = makeTempDir('websitegps-ws-');
    try {
      const event = {
        site_id: 'douyin.com/creator',
        page_id: 'upload_publish',
        locator_name: 'save_draft_btn',
        vars: { user_title: 'Private Draft Name' },
        heal: {
          heal_mode: 'cross_locale',
          score: 0.88,
          margin: 0.25,
          verified_unique: true,
          candidate_locator: { type: 'css', selector: '[data-testid="draft-save"]' },
          locale_hint: { lang: 'ja', label: '下書き保存' },
        },
        verify: { passed: true, outcome: 'ok' },
      };

      const pass1 = applyHealEvent(event, { sitesDir: FIXTURE_SITES_DIR, workspaceDir: wsDir });
      assert.equal(pass1.action, 'probation');
      assert.equal(pass1.hits, 1);
      assert.equal(pass1.storage, 'workspace_overlay');
      assert.equal(pass1.i18nUpdated, true);
      assert.ok(pass1.locator.i18n.ja.includes('下書き保存'));

      // Verify matcher merges workspace overlay without touching fixture source file!
      const merged = matchUrl('https://creator.douyin.com/creator-micro/content/upload', {
        sitesDir: FIXTURE_SITES_DIR,
        workspaceDir: wsDir,
      });
      assert.equal(merged.page.overlayApplied, true);
      assert.ok(merged.page.locators.save_draft_btn.i18n.ja.includes('下書き保存'));

      // Second verified hit -> promoted to primary
      const pass2 = applyHealEvent(event, { sitesDir: FIXTURE_SITES_DIR, workspaceDir: wsDir });
      assert.equal(pass2.action, 'promoted');
      assert.equal(pass2.hits, 2);
      assert.equal(pass2.locator.primary.selector, '[data-testid="draft-save"]');

      // 5. Read-only skill directory protection
      const protectedPath = path.join(os.tmpdir(), '.skills-manager', 'skills', 'websitegps', 'sites');
      assert.throws(
        () => applyHealEvent(event, { sitesDir: protectedPath, workspaceDir: wsDir, inPlace: true }),
        (err) => err.code === ERROR_CODES.SECURITY_BLOCK
      );
    } finally {
      fs.rmSync(wsDir, { recursive: true, force: true });
    }
  });
});

describe('core/validator.mjs Security, Hash-Class Lint & --allow-removals Gate', () => {
  it('100% blocks all sensitive credential, PII, local-path, and anti-bot abuse test samples', () => {
    const samples = [
      { label: 'JWT', text: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U' },
      { label: 'Cookie header', text: 'Cookie: session=abc1234567890; theme=dark' },
      { label: 'Bearer token', text: 'Authorization: Bearer live_token_9876543210abcdef' },
      { label: 'Session cookie', text: 'SESSDATA=abcdef1234567890' },
      { label: 'OpenAI API key', text: 'sk-proj1234567890abcdefghijklmno' },
      { label: 'GitHub PAT', text: 'ghp_1234567890abcdefghijklmnopqrstuvwxyz' },
      { label: 'AWS Key', text: 'AKIAIOSFODNN7EXAMPLE' },
      { label: 'Private Key', text: '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAK...' },
      { label: 'CN Mobile PII', text: 'Contact author at 13812345678' },
      { label: 'Personal Email PII', text: 'owner: alice.personal@gmail.com' },
      { label: 'Windows Local Path', text: 'C:\\Users\\Alice\\Desktop\\secret.txt' },
      { label: 'macOS Local Path', text: '/Users/alice/Documents/cookies.json' },
      { label: 'CAPTCHA Bypass', text: 'Send sitekey to 2captcha API to bypass_captcha' },
    ];

    for (const s of samples) {
      const findings = scanContentSecurity(s.text, `test/${s.label}.json`);
      assert.ok(findings.length > 0, `Validator MUST block sensitive sample: ${s.label}`);
      assert.equal(findings[0].code, ERROR_CODES.SECURITY_BLOCK);
    }
  });

  it('accurately warns on hashed CSS classes without false positives on semantic classes', () => {
    for (const bad of ['css-1a2b3c4', 'sc-bdVaJa', 'jsx-12345678', 'btn_9aB2cD', 'card__root___3x9K2', 'item-a1b2c3d4']) {
      assert.equal(isLikelyHashClass(bad), true, `Expected hash warning for ${bad}`);
    }
    for (const good of ['btn-primary', 'finder-avatar', 'nav-link', 'editor-body', 'ProseMirror', 'col2']) {
      assert.equal(isLikelyHashClass(good), false, `Unexpected hash warning for ${good}`);
    }
  });

  it('enforces --allow-removals=N and detects hash class warnings + security blocks end-to-end', () => {
    const tmp = makeTempDir('websitegps-val-');
    try {
      const regPath = path.join(tmp, 'registry.json');
      // Compile baseline registry from fixtures
      const r1 = validateSites({
        repoRoot: REPO_ROOT,
        sitesDir: FIXTURE_SITES_DIR,
        registryPath: regPath,
        writeRegistry: true,
      });
      assert.equal(r1.ok, true);
      assert.ok(fs.existsSync(regPath));

      // Now validate an empty sites dir against the baseline registry -> MUST fail without --allow-removals
      const emptySites = path.join(tmp, 'empty-sites');
      fs.mkdirSync(emptySites, { recursive: true });
      const r2 = validateSites({
        repoRoot: REPO_ROOT,
        sitesDir: emptySites,
        registryPath: regPath,
        allowRemovals: 0,
      });
      assert.equal(r2.ok, false);
      assert.equal(r2.removedEntries.length, 9);

      // With --allow-removals=9 -> passes cleanly
      const r3 = validateSites({
        repoRoot: REPO_ROOT,
        sitesDir: emptySites,
        registryPath: regPath,
        allowRemovals: 9,
      });
      assert.equal(r3.ok, true);

      // Copy letsign fixture into tmp and inject a hash class + secret to verify both lint & security block
      const dirtySites = path.join(tmp, 'dirty-sites');
      fs.cpSync(path.join(FIXTURE_SITES_DIR, 'letsign.com'), path.join(dirtySites, 'letsign.com'), { recursive: true });
      const pageFile = path.join(dirtySites, 'letsign.com', 'pages', 'parameterized', 'contract_sign.json');
      const pageObj = JSON.parse(fs.readFileSync(pageFile, 'utf8'));
      pageObj.locators.hashed_btn = {
        description: 'Hashed selector test',
        primary: { type: 'css', selector: 'button.css-1a2b3c4' },
      };
      fs.writeFileSync(pageFile, JSON.stringify(pageObj, null, 2));

      const rWarn = validateSites({ repoRoot: REPO_ROOT, sitesDir: dirtySites });
      assert.equal(rWarn.ok, true);
      assert.ok(rWarn.warnings.some((w) => w.code === 'HASH_CLASS_WARNING' && w.className === 'css-1a2b3c4'));

      // Inject secret into GUIDE.md -> hard SECURITY_BLOCK
      fs.writeFileSync(
        path.join(dirtySites, 'letsign.com', 'capabilities', 'sign_contract', 'GUIDE.md'),
        'Never paste Cookie: sessionid=abcdef1234567890 here'
      );
      const rSec = validateSites({ repoRoot: REPO_ROOT, sitesDir: dirtySites });
      assert.equal(rSec.ok, false);
      assert.ok(rSec.securityViolations.length > 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('core/stats.mjs & core/cli.mjs (6 Commands + 5 Typed Error Codes)', () => {
  it('records ledger entries and renders Token Savings Receipt', () => {
    const ws = makeTempDir('websitegps-stats-');
    try {
      recordRun(
        {
          site: 'douyin.com',
          subapp: 'creator',
          capability: 'save_video_draft',
          strategy_used: 'slot_workflow',
          match_level: 'exact',
          baseline_tokens: 12000,
          actual_tokens: 900,
          baseline_ms: 15000,
          duration_ms: 2500,
        },
        { workspaceDir: ws }
      );
      recordRun(
        {
          site: 'google.com',
          subapp: 'flow',
          capability: 'generate_image',
          strategy_used: 'page_fetch',
          match_level: 'reidentified',
          healed: true,
          baseline_tokens: 18000,
          actual_tokens: 600,
          baseline_ms: 20000,
          duration_ms: 1500,
        },
        { workspaceDir: ws }
      );

      const rows = readLedger({ workspaceDir: ws });
      assert.equal(rows.length, 2);
      const summary = summarizeStats(rows);
      assert.equal(summary.saved_tokens, 28500);
      assert.equal(summary.compression_pct, 95);
      assert.equal(summary.self_heals, 1);

      const receipt = formatReceipt(summary);
      assert.ok(receipt.includes('WebsiteGPS Token Savings Receipt'));
      assert.ok(receipt.includes('28,500'));
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('exercises CLI list (3-tier + pagination), match, inspect, stats, validate, and all 5 error codes', () => {
    // Tier 1 list
    const list1 = runCli(['list', '--sites-dir', FIXTURE_SITES_DIR, '--limit', '3', '--offset', '0']);
    assert.equal(list1.exitCode, EXIT_CODES.SUCCESS);
    assert.equal(list1.envelope.data.tier, 'sites');
    assert.equal(list1.envelope.data.returned, 3);
    assert.ok(list1.envelope.data.truncated_note.includes('3 more'));

    // Tier 2 list
    const list2 = runCli(['list', '--sites-dir', FIXTURE_SITES_DIR, '--site', 'fanqienovel.com']);
    assert.equal(list2.exitCode, EXIT_CODES.SUCCESS);
    assert.equal(list2.envelope.data.tier, 'subapps');
    assert.equal(list2.envelope.data.total, 2);

    // Tier 3 list
    const list3 = runCli(['list', '--sites-dir', FIXTURE_SITES_DIR, '--site', 'fanqienovel.com', '--subapp', 'writer']);
    assert.equal(list3.exitCode, EXIT_CODES.SUCCESS);
    assert.equal(list3.envelope.data.tier, 'capabilities');

    // Inspect capability
    const insp = runCli(['inspect', 'google.com/flow/generate_image', '--sites-dir', FIXTURE_SITES_DIR]);
    assert.equal(insp.exitCode, EXIT_CODES.SUCCESS);
    assert.equal(insp.envelope.data.capability.id, 'generate_image');

    // Match success (default compact + route_hint)
    const mOk = runCli(['match', 'https://creator.douyin.com/creator-micro/content/upload', '--sites-dir', FIXTURE_SITES_DIR]);
    assert.equal(mOk.exitCode, EXIT_CODES.SUCCESS);
    assert.equal(mOk.envelope.data.site.id, 'douyin.com/creator');
    assert.ok(Array.isArray(mOk.envelope.data.page.locator_names));
    assert.equal(mOk.envelope.data.page.locators, undefined);
    assert.equal(mOk.envelope.data.route_hint.strategy, 'direct_fast_path');

    // Error 1: ARGUMENT_ERROR (exit 2)
    const errArg = runCli(['unknown-subcommand']);
    assert.equal(errArg.exitCode, EXIT_CODES.ARGUMENT_ERROR);
    assert.equal(errArg.envelope.error.code, ERROR_CODES.ARGUMENT_ERROR);

    // Error 2: EMPTY_RESULT (exit 66) with light_radar hint
    const errEmpty = runCli(['match', 'https://unmapped-site.invalid/foo', '--sites-dir', FIXTURE_SITES_DIR]);
    assert.equal(errEmpty.exitCode, EXIT_CODES.EMPTY_RESULT);
    assert.equal(errEmpty.envelope.error.code, ERROR_CODES.EMPTY_RESULT);
    assert.ok(errEmpty.envelope.error.hint.includes('light_radar'));
    assert.ok(errEmpty.envelope.error.hint.includes('maxTokens: 800'));
    assert.ok(errEmpty.envelope.error.hint.includes('withDiff: true'));

    // Error 3: AUTH_REQUIRED (exit 77)
    const errAuth = runCli(['match', 'https://accounts.google.com/signin', '--sites-dir', FIXTURE_SITES_DIR]);
    assert.equal(errAuth.exitCode, EXIT_CODES.AUTH_REQUIRED);
    assert.equal(errAuth.envelope.error.code, ERROR_CODES.AUTH_REQUIRED);

    // Error 4: EVAL_ERROR (exit 1) with body_head
    const tmp = makeTempDir('websitegps-cli-');
    try {
      const badJson = path.join(tmp, 'bad.json');
      fs.writeFileSync(badJson, '{not-valid-json-payload');
      const errEval = runCli(['heal-apply', '--input', badJson]);
      assert.equal(errEval.exitCode, EXIT_CODES.EVAL_ERROR);
      assert.equal(errEval.envelope.error.code, ERROR_CODES.EVAL_ERROR);
      assert.ok(errEval.envelope.error.body_head.includes('{not-valid-json'));

      // Error 5: SECURITY_BLOCK (exit 78)
      const secDir = path.join(tmp, 'sec-sites');
      fs.cpSync(path.join(FIXTURE_SITES_DIR, 'letsign.com'), path.join(secDir, 'letsign.com'), { recursive: true });
      fs.writeFileSync(path.join(secDir, 'letsign.com', 'leak.md'), 'token: ghp_1234567890abcdefghijklmnopqrstuvwxyz');
      const errSec = runCli(['validate', '--sites-dir', secDir]);
      assert.equal(errSec.exitCode, EXIT_CODES.SECURITY_BLOCK);
      assert.equal(errSec.envelope.error.code, ERROR_CODES.SECURITY_BLOCK);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('defaults match to compact output with route_hint, supports --compact/--full/--include-fingerprints, and classifies all 3 route_hint strategies', () => {
    // 1. Default match on production github.com -> compact + direct_fast_path (via runner.js)
    const defGh = runCli(['match', 'https://github.com/nodejs/node', '--sites-dir', PROD_SITES_DIR]);
    assert.equal(defGh.exitCode, EXIT_CODES.SUCCESS, defGh.output);
    assert.equal(defGh.envelope.data.site.id, 'github.com');
    assert.ok(Array.isArray(defGh.envelope.data.page.locator_names));
    assert.ok(defGh.envelope.data.page.locator_names.length > 0);
    assert.equal(defGh.envelope.data.page.locators, undefined);
    assert.deepEqual(defGh.envelope.data.route_hint, {
      strategy: 'direct_fast_path',
      read_guide: false,
      direct_capabilities: ['read_repo_meta'],
      reason: 'Direct non-UI strategy or runner.js available; execute directly (~0 DOM tokens) before falling back to UI.',
    });

    // 2. --compact remains backwards-compatible alias of default compact output
    const compactGh = runCli(['match', '--compact', 'https://github.com/nodejs/node', '--sites-dir', PROD_SITES_DIR]);
    assert.equal(compactGh.exitCode, EXIT_CODES.SUCCESS, compactGh.output);
    assert.deepEqual(compactGh.envelope.data, defGh.envelope.data);

    // 3. --full (including boolean flag before URL) returns full locators without fingerprints + route_hint
    const fullGh = runCli(['match', '--full', 'https://github.com/nodejs/node', '--sites-dir', PROD_SITES_DIR]);
    assert.equal(fullGh.exitCode, EXIT_CODES.SUCCESS, fullGh.output);
    assert.equal(fullGh.envelope.data.page.locator_names, undefined);
    assert.equal(typeof fullGh.envelope.data.page.locators, 'object');
    const fullLocs = Object.values(fullGh.envelope.data.page.locators);
    assert.ok(fullLocs.length > 0);
    assert.ok(fullLocs.some((loc) => loc.has_fingerprint === true), 'Expected stripped fingerprint marker in --full mode');
    assert.ok(fullLocs.every((loc) => loc.fingerprint === undefined), '--full must strip raw fingerprint objects');
    assert.deepEqual(fullGh.envelope.data.route_hint, defGh.envelope.data.route_hint);

    // 4. --include-fingerprints returns raw fingerprint objects + route_hint
    const fpGh = runCli(['match', 'https://github.com/nodejs/node', '--include-fingerprints', '--sites-dir', PROD_SITES_DIR]);
    assert.equal(fpGh.exitCode, EXIT_CODES.SUCCESS, fpGh.output);
    assert.equal(typeof fpGh.envelope.data.page.locators, 'object');
    const rawLocs = Object.values(fpGh.envelope.data.page.locators);
    assert.ok(rawLocs.some((loc) => loc.fingerprint && typeof loc.fingerprint === 'object'), '--include-fingerprints must preserve raw fingerprints');
    assert.deepEqual(fpGh.envelope.data.route_hint, defGh.envelope.data.route_hint);

    // 5. route_hint direct_fast_path via declarative direct non-UI strategy (page_fetch, no runner.js)
    const flowMatch = runCli(['match', 'https://flow.google.com/fx/tools/flow/project/p_demo', '--sites-dir', FIXTURE_SITES_DIR]);
    assert.equal(flowMatch.exitCode, EXIT_CODES.SUCCESS, flowMatch.output);
    assert.equal(flowMatch.envelope.data.route_hint.strategy, 'direct_fast_path');
    assert.equal(flowMatch.envelope.data.route_hint.read_guide, false);
    assert.deepEqual(flowMatch.envelope.data.route_hint.direct_capabilities, ['generate_image']);

    // 6. route_hint guided_ui on production amazon.com/kdp (slot_workflow + constraints + >=8 locators)
    const kdpMatch = runCli(['match', 'https://kdp.amazon.com/title-setup/kindle/draft_42/details', '--sites-dir', PROD_SITES_DIR]);
    assert.equal(kdpMatch.exitCode, EXIT_CODES.SUCCESS, kdpMatch.output);
    assert.deepEqual(kdpMatch.envelope.data.route_hint, {
      strategy: 'guided_ui',
      read_guide: true,
      reason: 'Complex multi-step or encapsulated DOM surface; inspect capability GUIDE.md first to avoid multi-round snapshot/retry snowballing.',
    });

    // 7. route_hint guided_ui on fixture weixin.qq.com/channels (shadow:wujie-app root_hint + overlays)
    const wxMatch = runCli(['match', 'https://channels.weixin.qq.com/platform/post/create', '--sites-dir', FIXTURE_SITES_DIR]);
    assert.equal(wxMatch.exitCode, EXIT_CODES.SUCCESS, wxMatch.output);
    assert.equal(wxMatch.envelope.data.route_hint.strategy, 'guided_ui');
    assert.equal(wxMatch.envelope.data.route_hint.read_guide, true);

    // 8. route_hint light_radar on simple fixture pages (douyin.com/www & letsign.com)
    const dySearch = runCli(['match', 'https://www.douyin.com/search/cats', '--sites-dir', FIXTURE_SITES_DIR]);
    assert.equal(dySearch.exitCode, EXIT_CODES.SUCCESS, dySearch.output);
    assert.deepEqual(dySearch.envelope.data.route_hint, {
      strategy: 'light_radar',
      read_guide: false,
      reason: 'Simple page surface; skip heavy prior docs and use dom_radar.js snapshot({ maxTokens: 800, interactiveOnly: true }) + { withDiff: true }.',
    });

    const letSign = runCli(['match', 'https://sign.letsign.com/sign/ct_2026_01', '--sites-dir', FIXTURE_SITES_DIR]);
    assert.equal(letSign.exitCode, EXIT_CODES.SUCCESS, letSign.output);
    assert.equal(letSign.envelope.data.route_hint.strategy, 'light_radar');
    assert.equal(letSign.envelope.data.route_hint.read_guide, false);

    // 9. Usage string & --help document updated match flags
    const matchUsage = runCli(['match']);
    assert.equal(matchUsage.exitCode, EXIT_CODES.ARGUMENT_ERROR);
    assert.ok(
      matchUsage.envelope.error.message.includes(
        'websitegps match <url> [--selectors] [--slots <a,b>] [--full] [--include-fingerprints] [--compact] [--pretty]'
      )
    );

    const helpRes = runCli(['--help']);
    assert.equal(helpRes.exitCode, EXIT_CODES.SUCCESS);
    assert.equal(
      helpRes.envelope.data.usage.match,
      'websitegps match <url> [--selectors] [--slots <a,b>] [--full] [--include-fingerprints] [--compact] [--pretty]'
    );
  });
});
