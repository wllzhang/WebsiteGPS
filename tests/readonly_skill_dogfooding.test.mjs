import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { runCli } from '../core/cli.mjs';
import { ERROR_CODES } from '../core/errors.mjs';
import { writeTraceFile } from '../core/trace.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

function snapshotTreeDigests(rootDir) {
  const out = {};
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        out[rel + '/'] = 'dir';
        walk(full);
      } else if (entry.isFile()) {
        const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        out[rel] = hash;
      }
    }
  }
  walk(rootDir);
  return out;
}

test('Read-Only Installed Skill Dogfooding (Zero Skill-Tree Pollution)', async (t) => {
  await t.test('runs full match -> self-heal -> workspace overlay -> unknown-site compile/promote -> receipt with ZERO mutations inside simulated .skills-manager install', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'websitegps-dogfood-'));
    try {
      // Simulate installing WebsiteGPS inside ~/.skills-manager/skills/websitegps/
      const skillInstallDir = path.join(tmp, '.skills-manager', 'skills', 'websitegps');
      const installedSitesDir = path.join(skillInstallDir, 'sites');
      const userWorkspaceDir = path.join(tmp, 'user-workspace');

      fs.mkdirSync(skillInstallDir, { recursive: true });
      fs.copyFileSync(path.join(REPO_ROOT, 'SKILL.md'), path.join(skillInstallDir, 'SKILL.md'));
      fs.cpSync(path.join(REPO_ROOT, 'sites'), installedSitesDir, { recursive: true });

      const digestBefore = snapshotTreeDigests(skillInstallDir);

      // 1. Doctor verifies the installed read-only skill sites + separate user workspace
      const docOk = runCli(['doctor', '--sites-dir', installedSitesDir, '--workspace', userWorkspaceDir]);
      assert.equal(docOk.exitCode, 0, docOk.output);
      assert.equal(docOk.envelope.data.healthy, true);

      // 2. Any direct write into the installed skill directory MUST be blocked with SECURITY_BLOCK (exit 78)
      const healEvtPath = path.join(tmp, 'heal-event.json');
      const matchBefore = runCli([
        'match',
        'https://creator.douyin.com/creator-micro/content/upload',
        '--sites-dir',
        installedSitesDir,
        '--workspace',
        userWorkspaceDir,
        '--full',
      ]);
      assert.equal(matchBefore.exitCode, 0);
      assert.equal(matchBefore.envelope.data.page.overlayApplied, false);

      // Capture live fingerprint from pre-redesign Douyin Save Draft button, then simulate redesigned selector -> 0-token local self-heal
      const origLoc = matchBefore.envelope.data.page.locators.save_draft_btn;
      const w = new Window({ url: 'https://creator.douyin.com/creator-micro/content/upload', width: 1280, height: 800 });
      try {
        w.document.documentElement.lang = 'zh-CN';
        w.document.body.innerHTML =
          '<footer><div class="content-publish-footer"><button class="semi-button">暂存离开</button><button class="semi-button">发布</button></div></footer>';
        w.eval(RADAR_SRC);
        const liveEl = w.__gps.resolveLocator(origLoc).el;
        const liveFp = w.__gps.fingerprint(liveEl);
        const sabotaged = {
          ...structuredClone(origLoc),
          primary: { type: 'css', selector: '#broken-old-save-btn' },
          fallbacks: [],
          fingerprint: liveFp,
        };
        const healed = w.__gps.audit({ save_draft_btn: sabotaged }).results.save_draft_btn;
        assert.equal(healed.status, 'healed');
        assert.equal(healed.verified_unique, true);

        const healPayload = {
          site_id: 'douyin.com/creator',
          page_id: 'upload_publish',
          locator_name: 'save_draft_btn',
          current_locator: sabotaged,
          heal: {
            candidate_locator: healed.candidate_locator,
            candidate_fingerprint: healed.candidate_fingerprint,
            score: healed.score,
            margin: healed.margin,
            heal_mode: healed.heal_mode,
            verified_unique: healed.verified_unique,
          },
          verify: { passed: true, outcome: 'ok' },
        };
        fs.writeFileSync(healEvtPath, JSON.stringify(healPayload), 'utf8');

        // Blocked: --in-place targeting installed skill dir
        const blockedInPlace = runCli([
          'heal-apply',
          '--input',
          healEvtPath,
          '--sites-dir',
          installedSitesDir,
          '--workspace',
          userWorkspaceDir,
          '--in-place',
        ]);
        assert.equal(blockedInPlace.exitCode, 78);
        assert.equal(blockedInPlace.envelope.error.code, ERROR_CODES.SECURITY_BLOCK);

        // Blocked: default overlay mode with --workspace pointed inside installed skill dir
        const blockedOverlayWs = runCli([
          'heal-apply',
          '--input',
          healEvtPath,
          '--sites-dir',
          installedSitesDir,
          '--workspace',
          skillInstallDir,
        ]);
        assert.equal(blockedOverlayWs.exitCode, 78);
        assert.equal(blockedOverlayWs.envelope.error.code, ERROR_CODES.SECURITY_BLOCK);

        // Blocked: stats --record with --workspace pointed inside installed skill dir
        const blockedStatsWs = runCli([
          'stats',
          '--workspace',
          skillInstallDir,
          '--record',
          JSON.stringify({ site: 'douyin.com', baseline_tokens: 1000, actual_tokens: 100 }),
        ]);
        assert.equal(blockedStatsWs.exitCode, 78);
        assert.equal(blockedStatsWs.envelope.error.code, ERROR_CODES.SECURITY_BLOCK);

        // Blocked: writing trace inside skill install dir
        assert.throws(
          () => writeTraceFile(path.join(skillInstallDir, 'stray.jsonl'), [{ action: 'navigate', url: 'https://example.org/' }]),
          (err) => err.code === ERROR_CODES.SECURITY_BLOCK
        );

        // Blocked: compiling directly into installed skill dir
        const userTracePath = path.join(userWorkspaceDir, 'traces', 'unknown-site.jsonl');
        writeTraceFile(userTracePath, [
          { action: 'navigate', url: 'https://docs.example.org/guides/start' },
          { action: 'click', url: 'https://docs.example.org/guides/start', locator_name: 'copy_btn', role: 'button', aria_name: 'Copy Command' },
        ]);
        const blockedCompile = runCli([
          'compile',
          '--trace',
          userTracePath,
          '--out-dir',
          installedSitesDir,
          '--cap-id',
          'copy_command',
        ]);
        assert.equal(blockedCompile.exitCode, 78);
        assert.equal(blockedCompile.envelope.error.code, ERROR_CODES.SECURITY_BLOCK);

        // Blocked: promoting directly inside installed skill dir
        const replayPath = path.join(tmp, 'clean-replay.json');
        fs.writeFileSync(
          replayPath,
          JSON.stringify({ verify_passed: true, outcome: 'ok', self_heal_disabled: true, healed: false, healed_count: 0 }),
          'utf8'
        );
        const blockedPromote = runCli([
          'promote',
          '--site',
          'douyin.com/creator',
          '--capability',
          'publish_video',
          '--replay',
          replayPath,
          '--sites-dir',
          installedSitesDir,
        ]);
        assert.equal(blockedPromote.exitCode, 78);
        assert.equal(blockedPromote.envelope.error.code, ERROR_CODES.SECURITY_BLOCK);

        // 3. Allowed: apply 2 verified heals strictly into user workspace overlay -> promoted to primary
        const h1 = runCli(['heal-apply', '--input', healEvtPath, '--sites-dir', installedSitesDir, '--workspace', userWorkspaceDir]);
        assert.equal(h1.exitCode, 0);
        assert.equal(h1.envelope.data.action, 'probation');
        const h2 = runCli(['heal-apply', '--input', healEvtPath, '--sites-dir', installedSitesDir, '--workspace', userWorkspaceDir]);
        assert.equal(h2.exitCode, 0);
        assert.equal(h2.envelope.data.action, 'promoted');

        // Re-match merges workspace overlay -> exact 0-token replay with selfHeal: false
        const matchAfter = runCli([
          'match',
          'https://creator.douyin.com/creator-micro/content/upload',
          '--sites-dir',
          installedSitesDir,
          '--workspace',
          userWorkspaceDir,
          '--full',
        ]);
        assert.equal(matchAfter.exitCode, 0);
        assert.equal(matchAfter.envelope.data.page.overlayApplied, true);
        const replayCheck = w.__gps.audit(
          { save_draft_btn: matchAfter.envelope.data.page.locators.save_draft_btn },
          { selfHeal: false }
        );
        assert.equal(replayCheck.results.save_draft_btn.status, 'ok');
        assert.equal(replayCheck.results.save_draft_btn.match_level, 'exact');

        // 4. Allowed: compile & promote unknown site strictly inside userWorkspaceDir/compiled-sites
        const compOk = runCli([
          'compile',
          '--trace',
          userTracePath,
          '--workspace',
          userWorkspaceDir,
          '--cap-id',
          'copy_command',
          '--write-registry',
        ]);
        assert.equal(compOk.exitCode, 0, compOk.output);
        const promOk = runCli([
          'promote',
          '--site',
          'example.org',
          '--capability',
          'copy_command',
          '--replay',
          replayPath,
          '--workspace',
          userWorkspaceDir,
          '--write-registry',
        ]);
        assert.equal(promOk.exitCode, 0, promOk.output);
        assert.equal(promOk.envelope.data.promoted, true);
        assert.equal(promOk.envelope.data.status, 'verified');
      } finally {
        w.close();
      }

      // 5. Record telemetry and render receipt strictly inside user workspace
      const rec = runCli([
        'stats',
        '--workspace',
        userWorkspaceDir,
        '--record',
        JSON.stringify({
          site: 'douyin.com',
          subapp: 'creator',
          capability: 'publish_video',
          strategy_used: 'slot_workflow',
          match_level: 'reidentified',
          healed: true,
          baseline_tokens: 6400,
          actual_tokens: 180,
        }),
      ]);
      assert.equal(rec.exitCode, 0);
      const receiptOut = runCli(['stats', '--workspace', userWorkspaceDir, '--receipt']);
      assert.equal(receiptOut.exitCode, 0);
      assert.match(receiptOut.output, /WebsiteGPS Token Savings Receipt/);

      // 6. CRITICAL ASSERTION: Installed skill directory has ZERO byte/file/directory changes
      const digestAfter = snapshotTreeDigests(skillInstallDir);
      assert.deepEqual(digestAfter, digestBefore, 'Installed skill directory MUST remain 100% untouched!');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
