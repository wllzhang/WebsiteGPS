import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyHealEvent } from '../core/healer.mjs';
import { ERROR_CODES } from '../core/errors.mjs';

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
});
