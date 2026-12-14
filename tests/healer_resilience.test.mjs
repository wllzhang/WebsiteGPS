import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyHealEvent, exportWorkspaceOverlays } from '../core/healer.mjs';
import { runCli } from '../core/cli.mjs';
import { ERROR_CODES, EXIT_CODES } from '../core/errors.mjs';

describe('core/healer.mjs resilience (atomic writes, traversal guard, corrupt overlay recovery)', () => {
  it('blocks path traversal in site_id and page_id and recovers gracefully from corrupt overlay JSON', () => {
    const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-healer-res-'));
    const tmpSites = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-healer-sites-'));
    try {
      // 1. Path traversal rejected
      assert.throws(
        () =>
          applyHealEvent(
            { site_id: '../escape', page_id: 'home', locator_name: 'btn', verify: { passed: true, outcome: 'ok' } },
            { workspaceDir: tmpWs, sitesDir: tmpSites }
          ),
        (err) => err.code === ERROR_CODES.ARGUMENT_ERROR
      );
      assert.throws(
        () =>
          applyHealEvent(
            { site_id: 'example.com', page_id: '../evil', locator_name: 'btn', verify: { passed: true, outcome: 'ok' } },
            { workspaceDir: tmpWs, sitesDir: tmpSites }
          ),
        (err) => err.code === ERROR_CODES.ARGUMENT_ERROR
      );
      assert.throws(
        () =>
          applyHealEvent(
            { site_id: 'example.com', page_id: 'sub/page', locator_name: 'btn', verify: { passed: true, outcome: 'ok' } },
            { workspaceDir: tmpWs, sitesDir: tmpSites }
          ),
        (err) => err.code === ERROR_CODES.ARGUMENT_ERROR
      );
      for (const badSite of ['.', 'example.com/', 'a//b', 'C:evil']) {
        assert.throws(
          () =>
            applyHealEvent(
              { site_id: badSite, page_id: 'home', locator_name: 'btn', verify: { passed: true, outcome: 'ok' } },
              { workspaceDir: tmpWs, sitesDir: tmpSites }
            ),
          (err) => err.code === ERROR_CODES.ARGUMENT_ERROR,
          `Expected ARGUMENT_ERROR for unsafe site_id "${badSite}"`
        );
      }

      // 2. Corrupt overlay JSON on disk recovers cleanly via atomic temp-rename without crashing
      const overlayDir = path.join(tmpWs, 'overlays', 'example.com');
      fs.mkdirSync(overlayDir, { recursive: true });
      const overlayFile = path.join(overlayDir, 'home.overlay.json');
      fs.writeFileSync(overlayFile, '{ broken json truncated', 'utf8');

      const res = applyHealEvent(
        {
          site_id: 'example.com',
          page_id: 'home',
          locator_name: 'submit_btn',
          current_locator: { primary: { type: 'css', selector: '.old-btn' } },
          heal: {
            verified_unique: true,
            score: 0.91,
            margin: 0.25,
            heal_mode: 'normal',
            candidate_locator: { type: 'css', selector: '.new-btn' },
          },
          verify: { passed: true, outcome: 'ok' },
        },
        { workspaceDir: tmpWs, sitesDir: tmpSites }
      );
      assert.equal(res.action, 'probation');
      assert.equal(res.recovered_corrupt_overlay, true);

      // No leftover .tmp files in overlayDir
      const entries = fs.readdirSync(overlayDir);
      assert.equal(entries.some((f) => f.endsWith('.tmp')), false);
      const saved = JSON.parse(fs.readFileSync(overlayFile, 'utf8'));
      assert.equal(saved.site_id, 'example.com');
      assert.equal(saved.locators.submit_btn.fallbacks[0].locator.selector, '.new-btn');
    } finally {
      fs.rmSync(tmpWs, { recursive: true, force: true });
      fs.rmSync(tmpSites, { recursive: true, force: true });
    }
  });

  it('exports privacy-checked promoted/probation overlay diffs via heal-export and fail-closes on leaked secrets', () => {
    const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-heal-exp-ws-'));
    const tmpSites = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-heal-exp-sites-'));
    try {
      // Create baseline site page
      const pageDir = path.join(tmpSites, 'example.org', 'pages', 'canonical');
      fs.mkdirSync(pageDir, { recursive: true });
      fs.writeFileSync(
        path.join(pageDir, 'editor.json'),
        JSON.stringify({
          v: 1,
          id: 'editor',
          kind: 'canonical',
          locators: {
            publish_btn: { primary: { type: 'css', selector: '.old-publish' } },
            draft_btn: { primary: { type: 'css', selector: '.old-draft' } },
          },
        })
      );

      // 2 verified hits promote publish_btn; 1 hit puts draft_btn in probation
      for (let i = 0; i < 2; i++) {
        applyHealEvent(
          {
            site_id: 'example.org',
            page_id: 'editor',
            locator_name: 'publish_btn',
            heal: {
              verified_unique: true,
              score: 0.92,
              margin: 0.22,
              heal_mode: 'normal',
              candidate_locator: { type: 'css', selector: '.new-publish-v2' },
            },
            verify: { passed: true, outcome: 'ok' },
          },
          { workspaceDir: tmpWs, sitesDir: tmpSites }
        );
      }
      applyHealEvent(
        {
          site_id: 'example.org',
          page_id: 'editor',
          locator_name: 'draft_btn',
          heal: {
            verified_unique: true,
            score: 0.88,
            margin: 0.18,
            heal_mode: 'normal',
            candidate_locator: { type: 'css', selector: '.new-draft-prob' },
          },
          verify: { passed: true, outcome: 'ok' },
        },
        { workspaceDir: tmpWs, sitesDir: tmpSites }
      );

      const allExport = runCli(['heal-export', '--workspace', tmpWs, '--sites-dir', tmpSites]);
      assert.equal(allExport.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(allExport.envelope.data.patches_count, 1);
      assert.equal(allExport.envelope.data.patches[0].target_file, 'sites/example.org/pages/canonical/editor.json');
      assert.equal(allExport.envelope.data.patches[0].changes.length, 2);

      const promotedOnly = runCli(['heal-export', '--promoted-only', '--site', 'example.org/', '--workspace', tmpWs, '--sites-dir', tmpSites]);
      assert.equal(promotedOnly.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(promotedOnly.envelope.data.patches[0].changes.length, 1);
      assert.equal(promotedOnly.envelope.data.patches[0].changes[0].locator, 'publish_btn');
      assert.equal(promotedOnly.envelope.data.patches[0].changes[0].primary_changed, true);
      assert.equal(promotedOnly.envelope.data.patches[0].changes[0].healed_primary.selector, '.new-publish-v2');
      // Redacted workspace_dir must never expose raw os.homedir() / personal user path
      assert.equal(promotedOnly.envelope.data.workspace_dir.includes(os.homedir()), false);

      // Untrusted overlay with traversal page_id is skipped as corrupt rather than emitted
      const evilOverlayPath = path.join(tmpWs, 'overlays', 'example.org', 'evil.overlay.json');
      fs.writeFileSync(
        evilOverlayPath,
        JSON.stringify({ v: 1, site_id: 'example.org', page_id: '../../site', locators: { x: { primary: { type: 'css', selector: '.x' } } } }),
        'utf8'
      );
      const afterEvil = runCli(['heal-export', '--workspace', tmpWs, '--sites-dir', tmpSites]);
      assert.equal(afterEvil.exitCode, EXIT_CODES.SUCCESS);
      assert.equal(afterEvil.envelope.data.corrupt_files_skipped, 1);
      assert.equal(afterEvil.envelope.data.patches_count, 1);

      // Poison overlay with a secret token -> heal-export MUST fail closed with SECURITY_BLOCK (exit 78) and relative file label
      const overlayPath = path.join(tmpWs, 'overlays', 'example.org', 'editor.overlay.json');
      const poisoned = JSON.parse(fs.readFileSync(overlayPath, 'utf8'));
      poisoned.locators.publish_btn.primary.selector = 'button[data-token="ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890"]';
      fs.writeFileSync(overlayPath, JSON.stringify(poisoned), 'utf8');

      const blocked = runCli(['heal-export', '--workspace', tmpWs, '--sites-dir', tmpSites]);
      assert.equal(blocked.exitCode, EXIT_CODES.SECURITY_BLOCK);
      assert.equal(blocked.envelope.error.code, ERROR_CODES.SECURITY_BLOCK);
      assert.equal(blocked.envelope.error.details[0].file, 'example.org/editor');
    } finally {
      fs.rmSync(tmpWs, { recursive: true, force: true });
      fs.rmSync(tmpSites, { recursive: true, force: true });
    }
  });
});
