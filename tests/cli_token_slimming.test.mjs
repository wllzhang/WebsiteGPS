import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../core/cli.mjs';
import { ERROR_CODES, EXIT_CODES } from '../core/errors.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROD_SITES_DIR = path.resolve(__dirname, '..', 'sites');

function createSyntheticSiteFixture() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-slim-'));
  const siteDir = path.join(tmpDir, 'example.test');
  fs.mkdirSync(path.join(siteDir, 'pages', 'canonical'), { recursive: true });
  fs.mkdirSync(path.join(siteDir, 'capabilities', 'submit_form'), { recursive: true });

  fs.writeFileSync(
    path.join(siteDir, 'site.json'),
    JSON.stringify({
      v: 1,
      id: 'example.test',
      root_domain: 'example.test',
      title: 'Example Test',
      description: 'Synthetic site fixture for CLI token slimming tests.',
      domains: ['app.example.test'],
      locales: ['en', 'zh'],
      pages: [{ id: 'editor', kind: 'canonical', path: 'pages/canonical/editor.json' }],
      capabilities: [{ id: 'submit_form', path: 'capabilities/submit_form/capability.json' }],
      updated_at: '2026-12-15T00:00:00Z',
    })
  );

  fs.writeFileSync(
    path.join(siteDir, 'pages', 'canonical', 'editor.json'),
    JSON.stringify({
      v: 1,
      id: 'editor',
      kind: 'canonical',
      title: 'Editor',
      description: 'Editor page with rich locator fields, modes, and overlays.',
      status: 'verified',
      url_patterns: ['https://app.example.test/editor'],
      wait_ready: { locator: 'title_input', timeout_ms: 5000 },
      locators: {
        title_input: {
          description: 'Verbose prose description of the title input that should be stripped in --selectors.',
          primary: { type: 'css', selector: 'input[name="title"]' },
          fallbacks: [
            { locator: { type: 'role_name', role: 'textbox', name: { en: ['Title'], zh: ['标题'] } }, status: 'verified' },
          ],
          i18n: { en: ['Title'], zh: ['标题'] },
          root_hint: 'shadow:editor-shell',
          allow_methods: ['fill', 'focus'],
          depends_on: ['editor_tab'],
          custom_runtime_hint: 'preserve-via-exclusion-list',
          status: 'verified',
          verify_count: 5,
          fingerprint: { tag: 'input', role: 'textbox', text: '', ancestorSig: [{ tag: 'form' }] },
          rejected: [{ selector: 'input.wrong', reason: 'Wrong input' }],
          probation: [{ selector: 'input.cand', hits: 1 }],
        },
        draft_field: {
          description: 'Draft field without fingerprint.',
          primary: { type: 'css', selector: 'textarea.draft-body' },
          allow_methods: ['fill'],
          status: 'draft',
          verify_count: 0,
        },
      },
      modes: {
        advanced_mode: {
          description: 'Verbose advanced mode description.',
          trigger_locator: 'advanced_tab_btn',
          active_indicator: '.advanced-panel.active',
          locators: {
            advanced_toggle: {
              description: 'Advanced mode toggle.',
              primary: { type: 'css', selector: 'button.adv-toggle' },
              allow_methods: ['click'],
              status: 'verified',
              verify_count: 2,
              fingerprint: { tag: 'button', role: 'button', text: 'Advanced' },
            },
          },
        },
        unused_mode: {
          description: 'Another mode.',
          trigger_locator: 'unused_tab_btn',
          locators: {
            unused_slot: {
              description: 'Unused slot.',
              primary: { type: 'css', selector: '.unused' },
              status: 'verified',
            },
          },
        },
      },
      overlays: {
        confirm_modal: {
          description: 'Verbose modal description.',
          kind: 'modal',
          root_hint: 'shadow:modal-host',
          ignore_modal_scope: true,
          detect_locator: {
            description: 'Modal detect locator prose.',
            primary: { type: 'css', selector: '.confirm-modal' },
            status: 'verified',
            fingerprint: { tag: 'div', role: 'dialog' },
          },
          locators: {
            confirm_btn: {
              description: 'Confirm button inside modal.',
              primary: { type: 'css', selector: '.confirm-modal button.ok' },
              depends_on: ['title_input'],
              allow_methods: ['click'],
              status: 'verified',
              verify_count: 3,
              fingerprint: { tag: 'button', role: 'button', text: 'OK' },
            },
          },
        },
      },
      updated_at: '2026-12-15T00:00:00Z',
    })
  );

  fs.writeFileSync(
    path.join(siteDir, 'capabilities', 'submit_form', 'capability.json'),
    JSON.stringify({
      v: 1,
      id: 'submit_form',
      title: 'Submit Form',
      description: 'Submit editor form.',
      status: 'verified',
      pages: ['editor'],
      annotations: { readOnlyHint: false, untrustedContentHint: false, consequentialHint: true, debugging: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      strategies: [{ type: 'slot_workflow', description: 'Fill editor.', slots: { required: ['title_input'] } }],
      modes: ['draft'],
      retry_policy: 'check_first',
      verify: { description: 'Saved.', strategy: 'dom_state' },
      updated_at: '2026-12-15T00:00:00Z',
    })
  );

  return tmpDir;
}

describe('Workstream C · CLI Token Slimming (compact JSON, --pretty, --selectors, --slots)', () => {
  it('defaults to compact single-line JSON for both success and error outputs, and pretty-prints only with --pretty', () => {
    const isoWs = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-iso-ws-'));
    try {
      // Success: compact default vs --pretty
      const compactOk = runCli([
        'match',
        'https://github.com/nodejs/node',
        '--sites-dir',
        PROD_SITES_DIR,
        '--workspace',
        isoWs,
      ]);
      assert.equal(compactOk.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(compactOk.output, JSON.stringify(compactOk.envelope));
      assert.equal(compactOk.output.includes('\n'), false, 'Default success output must be compact single-line JSON');

      const prettyOk = runCli([
        'match',
        'https://github.com/nodejs/node',
        '--sites-dir',
        PROD_SITES_DIR,
        '--workspace',
        isoWs,
        '--pretty',
      ]);
      assert.equal(prettyOk.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(prettyOk.output, JSON.stringify(prettyOk.envelope, null, 2));
      assert.equal(prettyOk.output.includes('\n  '), true, '--pretty success output must be indented');
      assert.ok(compactOk.output.length < prettyOk.output.length);

      // --pretty=true also works; --pretty=false stays compact
      const prettyEqTrue = runCli(['--help', '--pretty=true']);
      assert.equal(prettyEqTrue.output, JSON.stringify(prettyEqTrue.envelope, null, 2));
      const prettyEqFalse = runCli(['--help', '--pretty=false']);
      assert.equal(prettyEqFalse.output, JSON.stringify(prettyEqFalse.envelope));

      // Error: compact default vs --pretty
      const compactErr = runCli([
        'match',
        'https://unmapped-domain.invalid/x',
        '--sites-dir',
        PROD_SITES_DIR,
        '--workspace',
        isoWs,
      ]);
      assert.equal(compactErr.exitCode, EXIT_CODES.EMPTY_RESULT);
      assert.equal(compactErr.output, JSON.stringify(compactErr.envelope));
      assert.equal(compactErr.output.includes('\n'), false, 'Default error output must be compact single-line JSON');

      const prettyErr = runCli([
        'match',
        'https://unmapped-domain.invalid/x',
        '--sites-dir',
        PROD_SITES_DIR,
        '--workspace',
        isoWs,
        '--pretty',
      ]);
      assert.equal(prettyErr.exitCode, EXIT_CODES.EMPTY_RESULT);
      assert.equal(prettyErr.output, JSON.stringify(prettyErr.envelope, null, 2));
      assert.equal(prettyErr.output.includes('\n  '), true, '--pretty error output must be indented');

      // Site-only match (!res.page) with --slots emits missing_slots consistently
      const siteOnlySlots = runCli([
        'match',
        'https://github.com/about',
        '--slots',
        'nonexistent_a,nonexistent_b',
        '--sites-dir',
        PROD_SITES_DIR,
        '--workspace',
        isoWs,
      ]);
      assert.equal(siteOnlySlots.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(siteOnlySlots.envelope.data.page, null);
      assert.deepEqual(siteOnlySlots.envelope.data.missing_slots, ['nonexistent_a', 'nonexistent_b']);

      // Raw string outputs remain untouched
      const rawProbe = runCli(['env-check', '--print-probe', '--raw']);
      assert.equal(rawProbe.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(rawProbe.output, rawProbe.envelope.data.script);

      const rec = runCli(['stats', '--workspace', isoWs, '--receipt']);
      assert.equal(rec.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(rec.output, rec.envelope.data.receipt);
      assert.match(rec.output, /WebsiteGPS/);
    } finally {
      fs.rmSync(isoWs, { recursive: true, force: true });
    }
  });

  it('--selectors uses an exclusion list: drops prose/metadata while preserving runtime fields, non-verified status, modes, and overlays', () => {
    const tmpDir = createSyntheticSiteFixture();
    try {
      const res = runCli(['match', 'https://app.example.test/editor', '--sites-dir', tmpDir, '--selectors']);
      assert.equal(res.exitCode, EXIT_CODES.SUCCESS, res.output);
      const page = res.envelope.data.page;

      // Top-level verified locator: dropped keys absent, runtime fields preserved
      const titleLoc = page.locators.title_input;
      assert.equal(titleLoc.description, undefined);
      assert.equal(titleLoc.fingerprint, undefined);
      assert.equal(titleLoc.verify_count, undefined);
      assert.equal(titleLoc.rejected, undefined);
      assert.equal(titleLoc.probation, undefined);
      assert.equal(titleLoc.status, undefined, 'status === "verified" must be dropped in --selectors');
      assert.equal(titleLoc.has_fingerprint, true);
      assert.deepEqual(titleLoc.primary, { type: 'css', selector: 'input[name="title"]' });
      assert.equal(titleLoc.fallbacks.length, 1);
      assert.deepEqual(titleLoc.i18n, { en: ['Title'], zh: ['标题'] });
      assert.equal(titleLoc.root_hint, 'shadow:editor-shell');
      assert.deepEqual(titleLoc.allow_methods, ['fill', 'focus']);
      assert.deepEqual(titleLoc.depends_on, ['editor_tab']);
      assert.equal(titleLoc.custom_runtime_hint, 'preserve-via-exclusion-list');

      // Non-verified locator without fingerprint: preserves status: "draft" and omits has_fingerprint
      const draftLoc = page.locators.draft_field;
      assert.equal(draftLoc.description, undefined);
      assert.equal(draftLoc.verify_count, undefined);
      assert.equal(draftLoc.status, 'draft', 'non-verified status must be preserved');
      assert.equal(draftLoc.has_fingerprint, undefined);
      assert.deepEqual(draftLoc.allow_methods, ['fill']);

      // Modes preserve trigger_locator & active_indicator and slim their locators
      const advMode = page.modes.advanced_mode;
      assert.equal(advMode.description, undefined);
      assert.equal(advMode.trigger_locator, 'advanced_tab_btn');
      assert.equal(advMode.active_indicator, '.advanced-panel.active');
      assert.equal(advMode.locators.advanced_toggle.description, undefined);
      assert.equal(advMode.locators.advanced_toggle.fingerprint, undefined);
      assert.equal(advMode.locators.advanced_toggle.status, undefined);
      assert.equal(advMode.locators.advanced_toggle.has_fingerprint, true);
      assert.deepEqual(advMode.locators.advanced_toggle.allow_methods, ['click']);

      // Overlays preserve detect_locator, kind, root_hint, ignore_modal_scope and slim their locators
      const modal = page.overlays.confirm_modal;
      assert.equal(modal.description, undefined);
      assert.equal(modal.kind, 'modal');
      assert.equal(modal.root_hint, 'shadow:modal-host');
      assert.equal(modal.ignore_modal_scope, true);
      assert.deepEqual(modal.detect_locator.primary, { type: 'css', selector: '.confirm-modal' });
      assert.equal(modal.detect_locator.fingerprint, undefined);
      assert.equal(modal.detect_locator.has_fingerprint, true);
      assert.deepEqual(modal.locators.confirm_btn.depends_on, ['title_input']);
      assert.equal(modal.locators.confirm_btn.has_fingerprint, true);
      assert.equal(modal.locators.confirm_btn.description, undefined);

      // Envelope itself is slimmed (matching compact mode's lean site/capabilities shape, omitting prose)
      assert.equal(res.envelope.data.page.title, undefined);
      assert.deepEqual(res.envelope.data.page.params, {});
      assert.equal(res.envelope.data.capabilities[0].description, undefined);
      assert.deepEqual(Object.keys(res.envelope.data.capabilities[0]).sort(), ['id', 'path', 'status']);
      assert.deepEqual(Object.keys(res.envelope.data.site).sort(), ['dir', 'id', 'status']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('--slots implies --selectors, filters across locators/modes/overlays, reports missing_slots only when non-empty, and rejects empty values', () => {
    const tmpDir = createSyntheticSiteFixture();
    try {
      // 1. --slots without --selectors/--full/--include-fingerprints automatically implies --selectors
      const implied = runCli([
        'match',
        'https://app.example.test/editor',
        '--sites-dir',
        tmpDir,
        '--slots',
        ' title_input , advanced_toggle , confirm_btn ',
      ]);
      assert.equal(implied.exitCode, EXIT_CODES.SUCCESS, implied.output);
      const pg = implied.envelope.data.page;
      assert.deepEqual(Object.keys(pg.locators), ['title_input']);
      assert.equal(pg.locators.title_input.description, undefined, '--slots must imply --selectors');
      assert.equal(pg.locators.title_input.has_fingerprint, true);
      assert.deepEqual(Object.keys(pg.modes), ['advanced_mode'], 'non-matching modes must be pruned');
      assert.deepEqual(Object.keys(pg.modes.advanced_mode.locators), ['advanced_toggle']);
      assert.equal(pg.modes.advanced_mode.trigger_locator, 'advanced_tab_btn');
      assert.deepEqual(Object.keys(pg.overlays), ['confirm_modal']);
      assert.deepEqual(Object.keys(pg.overlays.confirm_modal.locators), ['confirm_btn']);
      assert.equal(pg.overlays.confirm_modal.kind, 'modal');
      assert.equal(pg.missing_slots, undefined, 'missing_slots must be omitted when all requested slots are found');

      // 2. Unknown slot names are reported in page.missing_slots (deduplicated, order preserved)
      const withMissing = runCli([
        'match',
        'https://app.example.test/editor',
        '--sites-dir',
        tmpDir,
        '--slots',
        'title_input,ghost_one,ghost_two,ghost_one',
      ]);
      assert.equal(withMissing.exitCode, EXIT_CODES.SUCCESS, withMissing.output);
      assert.deepEqual(Object.keys(withMissing.envelope.data.page.locators), ['title_input']);
      assert.deepEqual(withMissing.envelope.data.page.missing_slots, ['ghost_one', 'ghost_two']);

      // 3. --slots also works with --full and --include-fingerprints
      const fullSlots = runCli([
        'match',
        'https://app.example.test/editor',
        '--sites-dir',
        tmpDir,
        '--full',
        '--slots',
        'title_input',
      ]);
      assert.equal(fullSlots.exitCode, EXIT_CODES.SUCCESS);
      assert.deepEqual(Object.keys(fullSlots.envelope.data.page.locators), ['title_input']);
      assert.ok(fullSlots.envelope.data.page.locators.title_input.description, '--full --slots must keep description');
      assert.equal(fullSlots.envelope.data.page.locators.title_input.fingerprint, undefined);

      const fpSlots = runCli([
        'match',
        'https://app.example.test/editor',
        '--sites-dir',
        tmpDir,
        '--include-fingerprints',
        '--slots',
        'title_input',
      ]);
      assert.equal(fpSlots.exitCode, EXIT_CODES.SUCCESS);
      assert.deepEqual(Object.keys(fpSlots.envelope.data.page.locators), ['title_input']);
      assert.ok(fpSlots.envelope.data.page.locators.title_input.fingerprint, '--include-fingerprints --slots must keep fingerprint');

      // 4. Empty or bare --slots throws ARGUMENT_ERROR
      const badCases = [
        ['match', 'https://app.example.test/editor', '--sites-dir', tmpDir, '--slots'],
        ['match', 'https://app.example.test/editor', '--sites-dir', tmpDir, '--slots', '--pretty'],
        ['match', 'https://app.example.test/editor', '--sites-dir', tmpDir, '--slots='],
        ['match', 'https://app.example.test/editor', '--sites-dir', tmpDir, '--slots', '   '],
        ['match', 'https://app.example.test/editor', '--sites-dir', tmpDir, '--slots', ' , , '],
      ];
      for (const argv of badCases) {
        const bad = runCli(argv);
        assert.equal(bad.exitCode, EXIT_CODES.ARGUMENT_ERROR, `Expected ARGUMENT_ERROR for ${JSON.stringify(argv)}`);
        assert.equal(bad.envelope.error.code, ERROR_CODES.ARGUMENT_ERROR);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces exact flag precedence: --include-fingerprints > --full > --selectors > compact', () => {
    const tmpDir = createSyntheticSiteFixture();
    try {
      const url = 'https://app.example.test/editor';

      // Default -> compact
      const defRes = runCli(['match', url, '--sites-dir', tmpDir]);
      assert.equal(defRes.envelope.data.page.locators, undefined);
      assert.ok(Array.isArray(defRes.envelope.data.page.locator_names));

      // --selectors beats --compact
      const selVsCompact = runCli(['match', url, '--sites-dir', tmpDir, '--compact', '--selectors']);
      assert.equal(selVsCompact.envelope.data.page.locator_names, undefined);
      assert.equal(selVsCompact.envelope.data.page.locators.title_input.description, undefined);
      assert.equal(selVsCompact.envelope.data.page.locators.title_input.has_fingerprint, true);

      // --full beats --selectors (and --compact)
      const fullVsSel = runCli(['match', url, '--sites-dir', tmpDir, '--selectors', '--full', '--compact']);
      assert.ok(fullVsSel.envelope.data.page.locators.title_input.description, '--full must beat --selectors');
      assert.equal(fullVsSel.envelope.data.page.locators.title_input.fingerprint, undefined);

      // --include-fingerprints beats --full, --selectors, and --compact
      const fpVsAll = runCli([
        'match',
        url,
        '--sites-dir',
        tmpDir,
        '--include-fingerprints',
        '--full',
        '--selectors',
        '--compact',
      ]);
      assert.ok(fpVsAll.envelope.data.page.locators.title_input.fingerprint, '--include-fingerprints must beat all');

      // Updated usage strings in cmdMatch and --help
      const expectedUsage =
        'websitegps match <url> [--selectors] [--slots <a,b>] [--full] [--include-fingerprints] [--compact] [--pretty]';
      const usageErr = runCli(['match']);
      assert.equal(usageErr.exitCode, EXIT_CODES.ARGUMENT_ERROR);
      assert.ok(usageErr.envelope.error.message.includes(expectedUsage));
      const helpRes = runCli(['--help']);
      assert.equal(helpRes.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(helpRes.envelope.data.usage.match, expectedUsage);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('delivers measurable byte reduction on real production site maps (letsign.com and google.com/flow)', () => {
    const isoWs = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-prod-ws-'));
    try {
      const letsignUrl = 'https://www.letsign.com/v2/open/sign?signCode=demo&token=demo';
      const lsFpPretty = runCli(['match', letsignUrl, '--include-fingerprints', '--pretty', '--sites-dir', PROD_SITES_DIR, '--workspace', isoWs]);
      const lsFullPretty = runCli(['match', letsignUrl, '--full', '--pretty', '--sites-dir', PROD_SITES_DIR, '--workspace', isoWs]);
      const lsFullCompact = runCli(['match', letsignUrl, '--full', '--sites-dir', PROD_SITES_DIR, '--workspace', isoWs]);
      const lsSelectors = runCli(['match', letsignUrl, '--selectors', '--sites-dir', PROD_SITES_DIR, '--workspace', isoWs]);
      const lsSlots = runCli([
        'match',
        letsignUrl,
        '--slots',
        'security_otp_input,security_otp_confirm_btn,contract_sign_btn,intent_otp_input',
        '--sites-dir',
        PROD_SITES_DIR,
        '--workspace',
        isoWs,
      ]);

      assert.equal(lsFpPretty.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(lsFullPretty.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(lsFullCompact.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(lsSelectors.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(lsSlots.exitCode, EXIT_CODES.SUCCESS);

      // Strictly decreasing payload bytes across tiers on letsign.com
      assert.ok(lsFullPretty.output.length < lsFpPretty.output.length);
      assert.ok(lsFullCompact.output.length < lsFullPretty.output.length);
      assert.ok(lsSelectors.output.length < lsFullCompact.output.length);
      assert.ok(lsSlots.output.length < lsSelectors.output.length);

      // Verify letsign.com mode & overlay runtime structure preserved in --selectors / --slots
      const lsSlotsPage = lsSlots.envelope.data.page;
      assert.deepEqual(Object.keys(lsSlotsPage.locators), ['contract_sign_btn']);
      assert.equal(lsSlotsPage.modes.security_otp_gate.active_indicator, '.ds-captcha-block__wrapper');
      assert.deepEqual(Object.keys(lsSlotsPage.modes.security_otp_gate.locators), [
        'security_otp_input',
        'security_otp_confirm_btn',
      ]);
      assert.equal(lsSlotsPage.overlays.intent_verification_modal.kind, 'modal');
      assert.equal(lsSlotsPage.overlays.intent_verification_modal.detect_locator, '.letsign-modal.ds-captcha-next__wrapper');
      assert.deepEqual(Object.keys(lsSlotsPage.overlays.intent_verification_modal.locators), ['intent_otp_input']);
      assert.equal(lsSlotsPage.overlays.signing_result_modal, undefined, 'unrequested overlay must be pruned');
      assert.equal(lsSlotsPage.missing_slots, undefined);

      // Google Flow project_canvas real map
      const flowUrl = 'https://labs.google/fx/tools/flow/project/demo-project-123';
      const flowFpPretty = runCli(['match', flowUrl, '--include-fingerprints', '--pretty', '--sites-dir', PROD_SITES_DIR, '--workspace', isoWs]);
      const flowFullPretty = runCli(['match', flowUrl, '--full', '--pretty', '--sites-dir', PROD_SITES_DIR, '--workspace', isoWs]);
      const flowFullCompact = runCli(['match', flowUrl, '--full', '--sites-dir', PROD_SITES_DIR, '--workspace', isoWs]);
      const flowSelectors = runCli(['match', flowUrl, '--selectors', '--sites-dir', PROD_SITES_DIR, '--workspace', isoWs]);
      const flowSlots = runCli([
        'match',
        flowUrl,
        '--slots',
        'prompt_input,add_media_btn,upload_media_btn,generate_btn',
        '--sites-dir',
        PROD_SITES_DIR,
        '--workspace',
        isoWs,
      ]);

      assert.equal(flowFpPretty.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(flowFullPretty.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(flowFullCompact.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(flowSelectors.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(flowSlots.exitCode, EXIT_CODES.SUCCESS);

      assert.ok(flowFullPretty.output.length < flowFpPretty.output.length);
      assert.ok(flowFullCompact.output.length < flowFullPretty.output.length);
      assert.ok(flowSelectors.output.length < flowFullCompact.output.length);
      assert.ok(flowSlots.output.length < flowSelectors.output.length);

      // Confirm runtime depends_on & allow_methods survived on google.com/flow
      assert.deepEqual(flowSlots.envelope.data.page.locators.upload_media_btn.depends_on, ['add_media_btn']);
      assert.deepEqual(flowSlots.envelope.data.page.locators.prompt_input.allow_methods, [
        'rich_fill',
        'fill',
        'focus',
        'read',
      ]);
      assert.equal(flowSlots.envelope.data.page.locators.prompt_input.description, undefined);
      assert.equal(flowSlots.envelope.data.page.locators.prompt_input.has_fingerprint, true);

      // At least 90% byte reduction from raw --include-fingerprints --pretty to targeted --slots
      const lsSavingPct = (1 - lsSlots.output.length / lsFpPretty.output.length) * 100;
      const flowSavingPct = (1 - flowSlots.output.length / flowFpPretty.output.length) * 100;
      assert.ok(lsSavingPct >= 90, `Expected >=90% reduction on letsign.com, got ${lsSavingPct.toFixed(1)}%`);
      assert.ok(flowSavingPct >= 90, `Expected >=90% reduction on google.com/flow, got ${flowSavingPct.toFixed(1)}%`);

      // inspect --guide-only [--raw] cuts capability.json overhead cleanly
      const fullInspect = runCli(['inspect', 'google.com/flow/generate_image', '--sites-dir', PROD_SITES_DIR]);
      const guideOnly = runCli(['inspect', 'google.com/flow/generate_image', '--guide-only', '--sites-dir', PROD_SITES_DIR]);
      const guideRaw = runCli(['inspect', 'google.com/flow/generate_image', '--guide-only', '--raw', '--sites-dir', PROD_SITES_DIR]);
      assert.equal(fullInspect.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(guideOnly.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(guideRaw.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(guideOnly.envelope.data.capability, undefined);
      assert.equal(guideRaw.output, guideOnly.envelope.data.guide);
      assert.ok(guideRaw.output.length < fullInspect.output.length);
      assert.equal(runCli(['inspect', 'google.com/flow', '--guide-only', '--sites-dir', PROD_SITES_DIR]).exitCode, EXIT_CODES.ARGUMENT_ERROR);
      assert.equal(runCli(['inspect', 'google.com/flow', '--raw', '--sites-dir', PROD_SITES_DIR]).exitCode, EXIT_CODES.ARGUMENT_ERROR);
      assert.equal(runCli(['inspect', 'google.com/flow/generate_image', '--raw', '--sites-dir', PROD_SITES_DIR]).exitCode, EXIT_CODES.ARGUMENT_ERROR);
    } finally {
      fs.rmSync(isoWs, { recursive: true, force: true });
    }
  });
});
