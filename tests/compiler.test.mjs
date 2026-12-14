import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { extractLeanPath, readTraceFile, redactTraceEvent, writeTraceFile } from '../core/trace.mjs';
import {
  applyAtomicPatchWithRollback,
  compileTrajectory,
  generalizeDynamicNumbers,
  promoteDraftToVerified,
  templatizeUrls,
} from '../core/compiler.mjs';
import { matchUrl } from '../core/matcher.mjs';
import { validateSites } from '../core/validator.mjs';
import { runCli } from '../core/cli.mjs';
import { ERROR_CODES } from '../core/errors.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Trajectory Trace Format, Lean Path, Compiler & Draft->Verified Promotion Loop', async (t) => {
  await t.test('redacts secrets/passwords/%vars%, reads/writes JSONL, and extracts Lean Path cleanly', () => {
    const tmp = makeTempDir('websitegps-trace-');
    try {
      const tracePath = path.join(tmp, 'session.jsonl');
      const rawEvents = [
        { action: 'navigate', url: 'https://news.example.org/submit' },
        { action: 'scroll', url: 'https://news.example.org/submit', deltaY: 400 },
        { action: 'click', url: 'https://news.example.org/submit', target_text: 'Accept All', category: 'cookie_banner' },
        { action: 'navigate', url: 'https://news.example.org/about' },
        { action: 'navigate', url: 'https://news.example.org/submit' }, // dead-end detour A->B->A
        {
          action: 'fill',
          url: 'https://news.example.org/submit',
          locator_name: 'title_input',
          value: 'Secret Launch Title',
          ok: false,
          outcome: 'error',
        },
        {
          action: 'fill',
          url: 'https://news.example.org/submit',
          locator_name: 'title_input',
          value: 'First draft',
        },
        {
          action: 'fill',
          url: 'https://news.example.org/submit',
          locator_name: 'title_input',
          value: 'Secret Launch Title',
          authorization: 'Bearer live_secret_token_1234567890',
        },
        {
          action: 'fill',
          url: 'https://news.example.org/submit',
          locator_name: 'pwd_input',
          input_type: 'password',
          value: 'SuperSecretPass!',
        },
        { action: 'noop', url: 'https://news.example.org/submit' },
      ];

      writeTraceFile(tracePath, rawEvents, { vars: { title: 'Secret Launch Title' } });
      const loaded = readTraceFile(tracePath);
      assert.equal(loaded.length, rawEvents.length);

      // Verify redaction and %var% placeholder substitution
      const fillEvent = loaded[7];
      assert.equal(fillEvent.value, '%title%');
      assert.equal(fillEvent.authorization, '••••••••');
      assert.equal(loaded[8].value, '••••••••');

      // Verify Lean Path noise stripping
      const lean = extractLeanPath(loaded);
      assert.equal(lean.stats.dropped.noise, 3); // scroll, cookie_banner, noop
      assert.equal(lean.stats.dropped.failed_retries, 1);
      assert.equal(lean.stats.dropped.collapsed_fills, 1);
      assert.equal(lean.stats.dropped.detours, 1);
      assert.equal(lean.events.length, 3); // navigate + final title fill + pwd fill

      // Malformed JSONL must raise EVAL_ERROR with body_head
      const badPath = path.join(tmp, 'bad.jsonl');
      fs.writeFileSync(badPath, '{"ok":true}\nNOT_VALID_JSON\n', 'utf8');
      assert.throws(
        () => readTraceFile(badPath),
        (err) => err.code === ERROR_CODES.EVAL_ERROR && err.body_head.includes('NOT_VALID_JSON')
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await t.test('performs two-pass URL path templatization and dynamic number (\\d+) generalization', () => {
    const res = templatizeUrls([
      'https://news.example.org/en-US/dashboard',
      'https://news.example.org/articles/1029384',
      'https://news.example.org/articles/9981234',
      'https://news.example.org/users/alice-chen/profile',
      'https://news.example.org/users/bob-smith/profile',
      'https://news.example.org/edit?draft_id=441122',
      'https://news.example.org/items/550e8400-e29b-41d4-a716-446655440000',
    ]);

    const byId = Object.fromEntries(res.pages.map((p) => [p.id, p]));
    assert.equal(byId.dashboard.kind, 'canonical');
    assert.deepEqual(byId.dashboard.url_patterns, ['https://news.example.org/dashboard']);
    assert.deepEqual(byId.dashboard.locales, ['en-US']);

    assert.equal(byId.articles.kind, 'parameterized');
    assert.deepEqual(byId.articles.url_patterns, ['https://news.example.org/articles/:article_id']);

    // Pass 2 cross-sample generalization turned alice-chen / bob-smith into :user_id
    assert.equal(byId.users_profile.kind, 'parameterized');
    assert.deepEqual(byId.users_profile.url_patterns, ['https://news.example.org/users/:user_id/profile']);

    // Query parameter page classified as parameterized
    assert.equal(byId.edit.kind, 'parameterized');
    assert.deepEqual(byId.edit.url_patterns, ['https://news.example.org/edit?draft_id=:draft_id']);

    // UUID page classified as parameterized
    assert.equal(byId.items.kind, 'parameterized');
    assert.deepEqual(byId.items.url_patterns, ['https://news.example.org/items/:item_id']);

    // Dynamic number generalization verified live via dom_radar.js
    const gen = generalizeDynamicNumbers('草稿箱 (12)');
    assert.equal(typeof gen, 'object');
    assert.ok(gen.pattern.includes('\\d+'));
    assert.equal(generalizeDynamicNumbers('保存草稿'), '保存草稿');

    const w = new Window({ url: 'https://news.example.org/dashboard' });
    w.document.body.innerHTML = '<button>草稿箱 (99)</button><button>已发布 (4)</button>';
    w.eval(RADAR_SRC);
    const hits = w.__gps.resolvePrimitive({ type: 'role_name', role: 'button', name: gen });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].textContent, '草稿箱 (99)');
    w.close();
  });

  await t.test('enforces frozen-snapshot atomic rollback on security/validation failure and protects read-only skill dirs', () => {
    const tmp = makeTempDir('websitegps-rollback-');
    try {
      const existingFile = path.join(tmp, 'keep.json');
      fs.writeFileSync(existingFile, '{"original":true}\n', 'utf8');
      const newFile = path.join(tmp, 'nested', 'created.json');

      assert.throws(() => {
        applyAtomicPatchWithRollback(
          [
            { path: existingFile, content: '{"corrupted":true}\n' },
            { path: newFile, content: '{"temp":1}\n' },
          ],
          () => {
            throw new Error('simulated validation failure');
          }
        );
      }, /simulated validation failure/);

      // Original restored and created file + directory cleaned up
      assert.equal(fs.readFileSync(existingFile, 'utf8'), '{"original":true}\n');
      assert.equal(fs.existsSync(newFile), false);
      assert.equal(fs.existsSync(path.dirname(newFile)), false);

      // End-to-end compiler rollback when security scanner blocks a leaked personal path in opts.description
      const outDir = path.join(tmp, 'sites-out');
      const events = [
        { action: 'navigate', url: 'https://portal.example.org/submit' },
        {
          action: 'click',
          url: 'https://portal.example.org/submit',
          locator_name: 'submit_btn',
          role: 'button',
          aria_name: 'Submit Story',
        },
      ];
      assert.throws(
        () =>
          compileTrajectory(events, {
            outDir,
            capabilityId: 'bad_cap',
            description: 'Leaked path C:\\Users\\Alice\\secret.txt should trigger rollback',
          }),
        (err) => err.code === ERROR_CODES.SECURITY_BLOCK && err.rolledBack === true
      );
      assert.equal(fs.existsSync(path.join(outDir, 'portal.example.org')), false);

      // Protected read-only skill path refusal
      const protectedOut = path.join(os.tmpdir(), '.skills-manager', 'skills', 'websitegps', 'sites');
      assert.throws(
        () => compileTrajectory(events, { outDir: protectedOut, capabilityId: 'blocked_cap' }),
        (err) => err.code === ERROR_CODES.SECURITY_BLOCK
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await t.test('end-to-end unknown site loop: explore trace -> CLI compile (draft) -> validate -> zero-recovery replay -> CLI promote (verified) -> match', () => {
    const tmp = makeTempDir('websitegps-phase3-e2e-');
    try {
      const wsDir = path.join(tmp, 'workspace');
      const tracePath = path.join(tmp, 'portal-trace.jsonl');
      const compiledSitesDir = path.join(wsDir, 'compiled-sites');

      // 1. Record an exploration trajectory on a brand-new unmapped site (including noise, hash classes, dynamic counts)
      const explorationTrace = [
        { action: 'navigate', url: 'https://portal.example.org/en-US/articles/new' },
        { action: 'scroll', url: 'https://portal.example.org/en-US/articles/new', deltaY: 300 },
        { action: 'click', url: 'https://portal.example.org/en-US/articles/new', target_text: 'Accept Cookies' },
        {
          action: 'fill',
          url: 'https://portal.example.org/en-US/articles/new',
          locator_name: 'article_title',
          param_name: 'title',
          value: 'Exploring Mars',
          selector: '.css-a1b2c3d4 input', // hashed class must NOT survive compilation
          fingerprint: {
            tag: 'input',
            role: 'textbox',
            stableAttrs: { 'data-testid': 'article-title-input', name: 'title' },
            semanticClasses: ['css-a1b2c3d4', 'article-title'],
            lang: 'en-US',
          },
        },
        {
          action: 'click',
          url: 'https://portal.example.org/en-US/articles/new',
          locator_name: 'drafts_tab',
          role: 'button',
          aria_name: 'Save to Drafts (3)',
          fingerprint: {
            tag: 'button',
            role: 'button',
            semanticClasses: ['drafts-btn'],
            text: 'Save to Drafts (3)',
            ariaName: 'Save to Drafts (3)',
            lang: 'en-US',
          },
        },
        { action: 'navigate', url: 'https://portal.example.org/en-US/articles/88421' },
      ];
      writeTraceFile(tracePath, explorationTrace, { vars: { title: 'Exploring Mars' } });

      // 2. Compile via CLI into user workspace compiled-sites/
      const compCli = runCli([
        'compile',
        '--trace',
        tracePath,
        '--workspace',
        wsDir,
        '--cap-id',
        'save_article_draft',
        '--title',
        'Save Portal Article Draft',
        '--vars',
        JSON.stringify({ title: 'Exploring Mars' }),
        '--write-registry',
      ]);
      assert.equal(compCli.exitCode, 0, compCli.output);
      assert.equal(compCli.envelope.data.status, 'draft');
      assert.equal(compCli.envelope.data.site_id, 'example.org');
      assert.equal(compCli.envelope.data.warnings.length, 0);

      // 3. Validate compiled sites dir via CLI (0 errors, 0 hash-class warnings)
      const valCli = runCli(['validate', '--sites-dir', compiledSitesDir]);
      assert.equal(valCli.exitCode, 0, valCli.output);
      assert.equal(valCli.envelope.data.warningsCount, 0);

      // 4. Match compiled map on a fresh URL (with dynamic count mutated from 3 -> 17) and replay with selfHeal: false
      const matched = matchUrl('https://portal.example.org/en-US/articles/new', {
        sitesDir: compiledSitesDir,
        workspaceDir: wsDir,
      });
      assert.equal(matched.matched, true);
      assert.equal(matched.page.id, 'articles_new');
      assert.equal(matched.page.kind, 'canonical');

      const w = new Window({ url: 'https://portal.example.org/en-US/articles/new' });
      w.document.documentElement.lang = 'en-US';
      w.document.body.innerHTML = `
        <main>
          <input data-testid="article-title-input" name="title" class="article-title" />
          <button class="drafts-btn">Save to Drafts (17)</button>
        </main>`;
      w.eval(RADAR_SRC);

      const cleanAudit = w.__gps.audit(matched.page.locators, { selfHeal: false });
      assert.equal(cleanAudit.results.article_title.status, 'ok');
      assert.equal(cleanAudit.results.article_title.match_level, 'exact');
      assert.equal(cleanAudit.results.drafts_tab.status, 'ok');
      assert.equal(cleanAudit.results.drafts_tab.match_level, 'exact');
      w.close();

      // 5. Promotion gate MUST reject a replay that needed self-healing or left selfHeal enabled
      const badReplayPath = path.join(tmp, 'bad-replay.json');
      fs.writeFileSync(
        badReplayPath,
        JSON.stringify({ verify_passed: true, outcome: 'ok', self_heal_disabled: false, healed: true, healed_count: 1 }),
        'utf8'
      );
      const rejectedPromote = runCli([
        'promote',
        '--site',
        'example.org',
        '--capability',
        'save_article_draft',
        '--replay',
        badReplayPath,
        '--sites-dir',
        compiledSitesDir,
      ]);
      assert.equal(rejectedPromote.exitCode, 0);
      assert.equal(rejectedPromote.envelope.data.promoted, false);
      assert.equal(rejectedPromote.envelope.data.status, 'draft');
      assert.ok(rejectedPromote.envelope.data.reasons.length >= 2);

      // 6. Clean zero-recovery replay passes promotion gate -> verified + updated registry.json
      const goodReplayPath = path.join(tmp, 'good-replay.json');
      fs.writeFileSync(
        goodReplayPath,
        JSON.stringify({ verify_passed: true, outcome: 'ok', self_heal_disabled: true, healed: false, healed_count: 0 }),
        'utf8'
      );
      const okPromote = runCli([
        'promote',
        '--site',
        'example.org',
        '--capability',
        'save_article_draft',
        '--replay',
        goodReplayPath,
        '--sites-dir',
        compiledSitesDir,
        '--write-registry',
      ]);
      assert.equal(okPromote.exitCode, 0, okPromote.output);
      assert.equal(okPromote.envelope.data.promoted, true);
      assert.equal(okPromote.envelope.data.status, 'verified');
      assert.equal(okPromote.envelope.data.site_status, 'verified');
      assert.equal(okPromote.envelope.data.verify_count, 1);
      assert.match(okPromote.envelope.data.last_verified_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
      const promotedReg = JSON.parse(fs.readFileSync(path.join(compiledSitesDir, 'registry.json'), 'utf8'));
      const promotedRegCap = promotedReg.tiers.capabilities.find(
        (c) => c.site_id === 'example.org' && c.id === 'save_article_draft'
      );
      assert.equal(promotedRegCap.last_verified_at, okPromote.envelope.data.last_verified_at);

      // 7. Re-match & verify parameterized article detail URL also resolves cleanly
      const matchDetail = matchUrl('https://portal.example.org/articles/999001', {
        sitesDir: compiledSitesDir,
        workspaceDir: wsDir,
      });
      assert.equal(matchDetail.matched, true);
      assert.equal(matchDetail.site.status, 'verified');
      assert.equal(matchDetail.page.kind, 'parameterized');
      assert.equal(matchDetail.page.params.article_id, '999001');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await t.test('hardens path traversal, /home/* URL false positives, CJK collisions, Web3 numbers, click-only safety, and CLI error codes', () => {
    const tmp = makeTempDir('websitegps-wave2-hardening-');
    try {
      // 1. Path traversal rejected upfront
      const simpleEvents = [
        { action: 'navigate', url: 'https://app.example.org/home/dashboard' },
        { action: 'click', url: 'https://app.example.org/home/dashboard', role: 'button', aria_name: '保存草稿' },
        { action: 'click', url: 'https://app.example.org/home/dashboard', role: 'button', aria_name: '下一步' },
      ];
      assert.throws(
        () => compileTrajectory(simpleEvents, { outDir: tmp, rootDomain: '../escape' }),
        (err) => err.code === ERROR_CODES.ARGUMENT_ERROR
      );
      assert.throws(
        () => compileTrajectory(simpleEvents, { outDir: tmp, subapp: '../evil' }),
        (err) => err.code === ERROR_CODES.ARGUMENT_ERROR
      );

      // 2. /home/dashboard URL passes security scan (no false positive on PII_LOCAL_PATH),
      //    CJK buttons disambiguate without collision, and click-only trace defaults to mutating/consequential
      const outDir = path.join(tmp, 'my-node_modules-out'); // must NOT false-trigger node_modules substring block
      const compiled = compileTrajectory(simpleEvents, { outDir, capabilityId: 'cjk_click_flow' });
      assert.equal(compiled.compiled, true);
      const pagePath = path.join(outDir, 'example.org', 'pages', 'canonical', 'home_dashboard.json');
      const pageDoc = JSON.parse(fs.readFileSync(pagePath, 'utf8'));
      assert.equal(Object.keys(pageDoc.locators).length, 2, 'Both CJK buttons must be preserved without collision');
      const capDoc = JSON.parse(
        fs.readFileSync(path.join(outDir, 'example.org', 'capabilities', 'cjk_click_flow', 'capability.json'), 'utf8')
      );
      assert.equal(capDoc.annotations.readOnlyHint, false);
      assert.equal(capDoc.annotations.consequentialHint, true);
      assert.equal(capDoc.retry_policy, 'check_first');

      // 3. Boundary-scoped dynamic number generalization preserves "Web3" and "%item1%"
      const web3Gen = generalizeDynamicNumbers('Web3 Comments (42)');
      assert.equal(web3Gen.pattern, '^Web3 Comments \\(\\d+\\+?\\)$');
      assert.equal(new RegExp(web3Gen.pattern, web3Gen.flags).test('Web3 Comments (105)'), true);
      assert.equal(new RegExp(web3Gen.pattern, web3Gen.flags).test('Web9 Comments (105)'), false);
      const phGen = generalizeDynamicNumbers('Step %item1% (5)');
      assert.ok(phGen.pattern.includes('%item1%'));

      // 4. Lean Path never collapses distinct fills identified by param_name or lacking identity
      const leanFills = extractLeanPath([
        { action: 'fill', url: 'https://app.example.org/f', param_name: 'first', value: 'A' },
        { action: 'fill', url: 'https://app.example.org/f', param_name: 'second', value: 'B' },
        { action: 'fill', url: 'https://app.example.org/f', value: 'unidentified-1' },
        { action: 'fill', url: 'https://app.example.org/f', value: 'unidentified-2' },
      ]);
      assert.equal(leanFills.events.length, 4);

      // 5. CLI bare flag returns ARGUMENT_ERROR (exit 2), missing replay file returns EMPTY_RESULT (exit 66)
      const bareFlag = runCli(['compile', '--trace', '--write-registry']);
      assert.equal(bareFlag.exitCode, 2);
      assert.equal(bareFlag.envelope.error.code, ERROR_CODES.ARGUMENT_ERROR);

      const missingReplay = runCli([
        'promote',
        '--site',
        'example.org',
        '--capability',
        'cjk_click_flow',
        '--replay',
        path.join(tmp, 'does-not-exist.json'),
        '--sites-dir',
        outDir,
      ]);
      assert.equal(missingReplay.exitCode, 66);
      assert.equal(missingReplay.envelope.error.code, ERROR_CODES.EMPTY_RESULT);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
