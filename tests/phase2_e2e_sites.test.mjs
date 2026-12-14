import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { validateSites } from '../core/validator.mjs';
import { matchUrl } from '../core/matcher.mjs';
import { applyHealEvent } from '../core/healer.mjs';
import { formatReceipt, readLedger, recordRun, summarizeStats } from '../core/stats.mjs';
import { runCli } from '../core/cli.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

test('Phase 2 · SKILL.md, Benchmark Production Maps, Runners & Destructive Self-Heal Drill', async (t) => {
  await t.test('SKILL.md contains valid frontmatter and enforces core WebsiteGPS contracts', () => {
    const skillMd = fs.readFileSync(path.join(REPO_ROOT, 'SKILL.md'), 'utf8');
    assert.match(skillMd, /^---\r?\nname:\s*websitegps\r?\ndescription:\s*.+/);
    assert.ok(skillMd.includes('document.modelContext'), 'SKILL.md must specify document.modelContext');
    assert.ok(skillMd.includes('~/.websitegps/'), 'SKILL.md must document read-only skill workspace overlay');
    for (const code of ['ARGUMENT_ERROR', 'EMPTY_RESULT', 'AUTH_REQUIRED', 'SECURITY_BLOCK', 'EVAL_ERROR']) {
      assert.ok(skillMd.includes(code), `SKILL.md must document error code ${code}`);
    }
  });

  await t.test('validates production sites/ with 0 errors, 0 warnings, and synced registry.json', () => {
    const res = validateSites({ repoRoot: REPO_ROOT, sitesDir: SITES_DIR });
    assert.equal(res.ok, true, JSON.stringify(res.errors, null, 2));
    assert.equal(res.securityViolations.length, 0);
    assert.equal(res.warnings.length, 0, JSON.stringify(res.warnings, null, 2));
    assert.ok(res.sitesCount >= 6);

    const diskReg = JSON.parse(fs.readFileSync(path.join(SITES_DIR, 'registry.json'), 'utf8'));
    assert.deepEqual(diskReg.summary, res.registry.summary);
    assert.deepEqual(diskReg.tiers, res.registry.tiers);

    // Progressive 3-tier CLI checks against live sites/
    const listT1 = runCli(['list', '--sites-dir', SITES_DIR]);
    assert.equal(listT1.exitCode, 0);
    assert.equal(listT1.envelope.data.tier, 'sites');

    const inspectCap = runCli(['inspect', 'douyin.com/creator/publish_video', '--sites-dir', SITES_DIR]);
    assert.equal(inspectCap.exitCode, 0);
    assert.ok(inspectCap.envelope.data.guide.includes('暂存离开'));
    assert.equal(inspectCap.envelope.data.capability.constraints.emoji_weight, 2);

    const inspectSign = runCli(['inspect', 'fanqienovel.com/writer/initiate_contract_sign', '--sites-dir', SITES_DIR]);
    assert.equal(inspectSign.exitCode, 0);
    assert.equal(inspectSign.envelope.data.capability.handoffs[0].$ref, 'letsign.com#/capabilities/sign_contract');
  });

  await t.test('executes pure browser-native runner.js files with page_state and honest dom_extract fallback', () => {
    // 1. Xiaohongshu read_note: page_state hit + DOM fallback
    const xhsRunnerSrc = fs.readFileSync(
      path.join(SITES_DIR, 'xiaohongshu.com/www/capabilities/read_note/runner.js'),
      'utf8'
    );
    const w1 = new Window({ url: 'https://www.xiaohongshu.com/explore/abc123' });
    w1.__INITIAL_STATE__ = {
      note: {
        noteDetailMap: {
          _rawValue: {
            abc123: {
              note: {
                noteId: 'abc123',
                title: 'AI Browser Navigation Tips',
                desc: 'Zero-token map matching works cleanly.',
                user: { nickname: 'TechExplorer' },
                tagList: [{ name: 'AI' }, { name: 'Browser' }],
              },
            },
          },
        },
      },
    };
    w1.eval(xhsRunnerSrc);
    const stateHit = w1.__gpsRunners['xiaohongshu.com/www/read_note'].readNote({ note_id: 'abc123' });
    assert.equal(stateHit.ok, true);
    assert.equal(stateHit.strategy_used, 'page_state');
    assert.deepEqual(Array.from(stateHit.fell_back_from), []);
    assert.equal(stateHit.data.title, 'AI Browser Navigation Tips');
    assert.deepEqual(Array.from(stateHit.data.tags), ['AI', 'Browser']);
    w1.close();

    const w2 = new Window({ url: 'https://www.xiaohongshu.com/explore/abc123' });
    w2.document.body.innerHTML = '<main><div id="detail-title">DOM Fallback Title</div><div id="detail-desc">Body text</div></main>';
    w2.eval(xhsRunnerSrc);
    const domFallback = w2.__gpsRunners['xiaohongshu.com/www/read_note'].readNote({ note_id: 'abc123' });
    assert.equal(domFallback.ok, true);
    assert.equal(domFallback.strategy_used, 'dom_extract');
    assert.equal(domFallback.match_level, 'stable');
    assert.deepEqual(Array.from(domFallback.fell_back_from), ['page_state']);
    assert.equal(domFallback.data.title, 'DOM Fallback Title');
    w2.close();

    // SPA stale-state guard: requesting note_id 'new999' must NOT return stale 'old111' from __INITIAL_STATE__
    const wStale = new Window({ url: 'https://www.xiaohongshu.com/explore/new999' });
    wStale.__INITIAL_STATE__ = {
      note: {
        noteDetailMap: {
          old111: { note: { noteId: 'old111', title: 'Stale Old Note', desc: 'Old body' } },
          descOnly: { note: { noteId: 'descOnly', title: '', desc: 'Desc-only note headline text' } },
        },
      },
    };
    wStale.document.body.innerHTML = '<main><div id="detail-title">Fresh SPA Note</div><div id="detail-desc">Fresh</div></main>';
    wStale.eval(xhsRunnerSrc);
    const spaGuard = wStale.__gpsRunners['xiaohongshu.com/www/read_note'].readNote({ note_id: 'new999' });
    assert.equal(spaGuard.strategy_used, 'dom_extract');
    assert.equal(spaGuard.data.title, 'Fresh SPA Note');
    const descOnly = wStale.__gpsRunners['xiaohongshu.com/www/read_note'].readNote({ note_id: 'descOnly' });
    assert.equal(descOnly.strategy_used, 'page_state');
    assert.equal(descOnly.data.title, 'Desc-only note headline text');
    wStale.close();

    // 2. Fanqie reader read_book_meta: page_state hit + formatted Wan word_count + chapter_count
    const fqRunnerSrc = fs.readFileSync(
      path.join(SITES_DIR, 'fanqienovel.com/reader/capabilities/read_book_meta/runner.js'),
      'utf8'
    );
    const w3 = new Window({ url: 'https://fanqienovel.com/page/7001' });
    w3.__INITIAL_STATE__ = {
      page: {
        bookInfo: {
          bookId: '7001',
          bookName: 'Starlight Chronicles',
          author: 'Author A',
          abstract: 'Sci-fi novel',
          creationStatus: '连载中',
          wordNumber: '12.5万',
          chapterTotal: 48,
        },
      },
    };
    w3.eval(fqRunnerSrc);
    const fqHit = w3.__gpsRunners['fanqienovel.com/reader/read_book_meta'].readBookMeta({ book_id: '7001' });
    assert.equal(fqHit.ok, true);
    assert.equal(fqHit.strategy_used, 'page_state');
    assert.equal(fqHit.match_level, 'exact');
    assert.equal(fqHit.data.word_count, 125000);
    assert.equal(fqHit.data.chapter_count, 48);
    assert.equal(fqHit.data.status, '连载中');
    w3.close();

    // Apex vs www domain routing + no false AUTH_REQUIRED on /author/* paths
    assert.equal(matchUrl('https://douyin.com/search/test', { sitesDir: SITES_DIR }).page?.id, 'search_results');
    assert.equal(matchUrl('https://www.fanqienovel.com/main/writer/publish-short', { sitesDir: SITES_DIR }).page?.id, 'publish_short');
    const xhsAuthor = matchUrl('https://www.xiaohongshu.com/author/profile123', { sitesDir: SITES_DIR });
    assert.equal(xhsAuthor.authRedirect, false);

    // 3. Douyin www search_videos DOM extract
    const dyRunnerSrc = fs.readFileSync(
      path.join(SITES_DIR, 'douyin.com/www/capabilities/search_videos/runner.js'),
      'utf8'
    );
    const w4 = new Window({ url: 'https://www.douyin.com/search/robotics' });
    w4.document.body.innerHTML = `
      <ul data-e2e="scroll-list">
        <li><a href="/video/9001"><p>Robotics Demo 1</p></a><span class="author-name">LabA</span></li>
        <li><a href="/video/9002"><p>Robotics Demo 2</p></a><span class="author-name">LabB</span></li>
      </ul>`;
    w4.eval(dyRunnerSrc);
    const dyRes = w4.__gpsRunners['douyin.com/www/search_videos'].extractSearchCards({ keyword: 'robotics', limit: 5 });
    assert.equal(dyRes.ok, true);
    assert.equal(dyRes.data.items.length, 2);
    assert.equal(dyRes.data.items[0].href, '/video/9001');
    w4.close();
  });

  await t.test('destructive 3-locator self-heal drill: break primaries -> 0-token heal -> workspace overlay -> 0-token replay + receipt', () => {
    const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'websitegps-phase2-drill-'));
    try {
      const drillScenarios = [
        {
          url: 'https://fanqienovel.com/main/writer/publish-short/',
          locatorName: 'save_draft_btn',
          brokenPrimary: { type: 'css', selector: 'button.legacy-broken-fanqie-draft-btn' },
          liveHtml: `
            <footer>
              <div class="publish-footer-actions">
                <button class="arco-btn">存草稿</button>
                <button class="arco-btn-primary">发布</button>
              </div>
            </footer>`,
          expectedTargetText: '存草稿',
        },
        {
          url: 'https://creator.douyin.com/creator-micro/content/upload',
          locatorName: 'save_draft_btn',
          brokenPrimary: { type: 'css', selector: 'button.legacy-broken-douyin-draft-btn' },
          liveHtml: `
            <footer>
              <div class="content-publish-footer">
                <button class="semi-button">暂存离开</button>
                <button class="semi-button">发布</button>
              </div>
            </footer>`,
          expectedTargetText: '暂存离开',
        },
        {
          url: 'https://www.xiaohongshu.com/explore/note888',
          locatorName: 'note_title',
          brokenPrimary: { type: 'css', selector: '#legacy-removed-note-title' },
          liveHtml: `
            <main>
              <div class="note-content">
                <div id="detail-title" class="title note-detail-title">Redesigned Note Title</div>
                <div id="detail-desc" class="desc">Note content</div>
              </div>
            </main>`,
          expectedTargetId: 'detail-title',
        },
      ];

      for (const sc of drillScenarios) {
        // Step A: Match production site map & deliberately sabotage primary selector in memory (leaving sites/ untouched)
        const matchedBefore = matchUrl(sc.url, { sitesDir: SITES_DIR, workspaceDir: tmpWs });
        assert.equal(matchedBefore.matched, true);
        assert.ok(matchedBefore.page, `Expected page match for ${sc.url}`);
        assert.equal(matchedBefore.page.overlayApplied, false);

        const origLoc = matchedBefore.page.locators[sc.locatorName];
        assert.ok(origLoc, `Expected locator ${sc.locatorName}`);

        // Step B: Capture live fingerprint on pre-redesign DOM via __gps.fingerprint(el), then sabotage primary -> 0-token self-heal
        const w = new Window({ url: sc.url, width: 1280, height: 800 });
        w.document.documentElement.lang = 'zh-CN';
        w.document.body.innerHTML = sc.liveHtml;
        w.eval(RADAR_SRC);

        const liveTarget = w.__gps.resolveLocator(origLoc).el;
        assert.ok(liveTarget, `Expected live primary resolution for ${sc.url}#${sc.locatorName}`);
        const liveFp = w.__gps.fingerprint(liveTarget);
        const sabotagedLoc = { ...structuredClone(origLoc), primary: sc.brokenPrimary, fallbacks: [], fingerprint: liveFp };

        const auditRes = w.__gps.audit({ [sc.locatorName]: sabotagedLoc });
        const item = auditRes.results[sc.locatorName];
        assert.equal(item.status, 'healed', `Expected 0-token heal for ${sc.url}#${sc.locatorName}: ${JSON.stringify(item)}`);
        assert.equal(item.verified_unique, true);

        const resolvedEl = w.__gps.resolvePrimitive(item.candidate_locator)[0];
        if (sc.expectedTargetText) {
          assert.equal(String(resolvedEl.textContent || '').trim(), sc.expectedTargetText);
        } else {
          assert.equal(resolvedEl.id, sc.expectedTargetId);
        }

        // Step C: Apply verified heal twice (probation -> consensus promotion) strictly into workspace overlay
        const healEvent = {
          site_id: matchedBefore.site.id,
          page_id: matchedBefore.page.id,
          locator_name: sc.locatorName,
          current_locator: sabotagedLoc,
          heal: {
            candidate_locator: item.candidate_locator,
            candidate_fingerprint: item.candidate_fingerprint,
            score: item.score,
            margin: item.margin,
            heal_mode: item.heal_mode,
            verified_unique: item.verified_unique,
          },
          verify: { passed: true, outcome: 'ok' },
        };

        const h1 = applyHealEvent(healEvent, { sitesDir: SITES_DIR, workspaceDir: tmpWs });
        assert.equal(h1.action, 'probation');
        assert.equal(h1.storage, 'workspace_overlay');

        const h2 = applyHealEvent(healEvent, { sitesDir: SITES_DIR, workspaceDir: tmpWs });
        assert.equal(h2.action, 'promoted');
        assert.equal(h2.storage, 'workspace_overlay');

        // Step D: Re-match URL with workspace overlay -> primary now resolves with 0-token exact match (selfHeal: false)
        const matchedAfter = matchUrl(sc.url, { sitesDir: SITES_DIR, workspaceDir: tmpWs });
        assert.equal(matchedAfter.page.overlayApplied, true);

        const replayAudit = w.__gps.audit(
          { [sc.locatorName]: matchedAfter.page.locators[sc.locatorName] },
          { selfHeal: false }
        );
        assert.equal(replayAudit.results[sc.locatorName].status, 'ok');
        assert.equal(replayAudit.results[sc.locatorName].match_level, 'exact');

        // Step E: Record token savings telemetry
        recordRun(
          {
            site: matchedBefore.site.root_domain,
            subapp: matchedBefore.site.subapp,
            capability: matchedBefore.capabilities[0].id,
            strategy_used: 'slot_workflow',
            match_level: 'reidentified',
            baseline_tokens: 7200,
            actual_tokens: 410,
            healed: true,
            baseline_ms: 4800,
            duration_ms: 480,
          },
          { workspaceDir: tmpWs }
        );

        w.close();
      }

      const summary = summarizeStats(readLedger({ workspaceDir: tmpWs }));
      assert.equal(summary.runs, 3);
      assert.equal(summary.self_heals, 3);
      assert.ok(summary.compression_pct > 90, `Expected >90% token savings, got ${summary.compression_pct}`);
      const receipt = formatReceipt(summary);
      assert.match(receipt, /WebsiteGPS Token Savings Receipt/);
      assert.match(receipt, /heals: 3/);
    } finally {
      fs.rmSync(tmpWs, { recursive: true, force: true });
    }
  });
});
