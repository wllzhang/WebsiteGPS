#!/usr/bin/env node
/**
 * WebsiteGPS Reproducible Benchmark Suite (scripts/benchmark.mjs)
 * Measures verifiable offline metrics directly against core/dom_radar.js, core/matcher.mjs,
 * and production sites/ maps (zero fabricated numbers):
 *  1. DOM Radar compression ratio vs raw HTML across complex multi-root pages
 *  2. Mapped-prior execution token budget vs raw DOM & zero-prior exploration
 *  3. 0-Token local fingerprint self-healing hit rate & cross-locale ambiguous_margin guard
 *  4. Action-coupled incremental diff savings vs full snapshots
 *
 * Flags:
 *   --json    Emit structured JSON report
 *   --assert  Fail with non-zero exit if acceptance thresholds are missed (CI gate)
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';
import { formatReceipt, summarizeStats } from '../core/stats.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');

// Matches core/dom_radar.js estimateTokens() unit consistently
function estTokens(text) {
  return Math.ceil(String(text || '').length / 4);
}

function buildComplexShadowFeedHtml(cardCount = 40) {
  const cards = Array.from({ length: cardCount }, (_, i) => `
    <div class="card-wrapper css-a1b2c3d4" data-track-id="trk_${i}_abcdef123456" style="padding:16px;margin:8px;border-radius:12px;">
      <div class="card-inner" data-analytics='{"idx":${i},"exp":"v2_9921","slot":"feed"}'>
        <svg viewBox="0 0 24 24" width="24" height="24"><path d="M12 2L2 22h20L12 2zm0 4.5L18.5 20h-13L12 6.5z"/></svg>
        <span class="meta-badge" aria-hidden="true">decorative_noise_item_${i}</span>
        <a href="/item/${i}">Article ${i}</a>
      </div>
    </div>`).join('\n');

  return `
    <div id="app">
      <style>.card-wrapper{display:flex;box-shadow:0 2px 8px rgba(0,0,0,.08)}</style>
      <script>window.__BIG_STATE__=${JSON.stringify({ payload: 'x'.repeat(2500) })};</script>
      <div id="shadow-mount"></div>
      ${cards}
    </div>`;
}

function buildCreatorWorkbenchHtml() {
  const filler = Array.from({ length: 18 }, (_, i) => `
    <section class="help-tip" data-analytics="tip_${i}">
      <svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="7"/></svg>
      <p>Creator publishing guideline paragraph ${i} with extended formatting metadata and layout wrappers.</p>
    </section>`).join('\n');

  return `
    <main class="creator-shell">
      <nav aria-label="Creator Sidebar"><a href="/upload">Upload</a><a href="/drafts">Drafts</a></nav>
      ${filler}
      <form class="publish-form">
        <div class="title-field-row"><input placeholder="填写作品标题，为作品获得更多流量" class="semi-input publish-title-input" /></div>
        <div class="zone-container" contenteditable="true" role="textbox"></div>
        <div class="setting-row" style="width:420px"><span>谁可以看</span><label><input type="radio" name="vis" style="display:none" />私密</label></div>
      </form>
      <footer>
        <div class="content-publish-footer">
          <button class="semi-button draft-save-btn" data-testid="douyin-save-draft">暂存离开</button>
          <button class="semi-button publish-now-btn" data-testid="douyin-publish-now">发布</button>
        </div>
      </footer>
    </main>`;
}

function buildChannelsShadowHtml() {
  const notes = Array.from({ length: 14 }, (_, i) => `
    <div class="guide-row" data-step="${i}">
      <svg viewBox="0 0 16 16"><rect width="16" height="16"/></svg>
      <span>Channels studio publishing tip item ${i} with nested layout wrapper metadata.</span>
    </div>`).join('\n');
  return `
    <main class="channels-root">
      <div class="finder-avatar">Creator</div>
      ${notes}
      <input placeholder="输入短标题" class="short-title" />
      <div contenteditable="true" class="input-editor"></div>
      <div class="form-btns">
        <button data-testid="channels-save-draft" class="weui-desktop-btn channels-draft-btn-v2">保存草稿</button>
        <button class="weui-desktop-btn">发表</button>
      </div>
    </main>`;
}

export function runBenchmark() {
  // 1. Complex multi-root Shadow DOM compression
  const tFeedStart = performance.now();
  const wFeed = new Window({ url: 'https://creator.example.com/feed', width: 1280, height: 800 });
  wFeed.document.body.innerHTML = buildComplexShadowFeedHtml(40);
  const sr = wFeed.document.getElementById('shadow-mount').attachShadow({ mode: 'open' });
  sr.innerHTML = '<button data-testid="shadow-action">Create New Post</button>';
  wFeed.eval(RADAR_SRC);
  const feedSnap = wFeed.__gps.snapshot({ interactiveOnly: true });
  wFeed.close();
  const feedDurationMs = Math.max(1, Math.round(performance.now() - tFeedStart));

  // 2. Creator workbench (douyin.com/creator): Raw HTML vs Zero-Prior dom_radar vs Mapped Prior + Action-Coupled Diff
  const tCreatorStart = performance.now();
  const wCreator = new Window({ url: 'https://creator.douyin.com/creator-micro/content/upload', width: 1280, height: 800 });
  wCreator.document.documentElement.lang = 'zh-CN';
  wCreator.document.body.innerHTML = buildCreatorWorkbenchHtml();
  wCreator.eval(RADAR_SRC);

  const creatorSnap = wCreator.__gps.snapshot({ maxTokens: 1200 });
  const matched = matchUrl('https://creator.douyin.com/creator-micro/content/upload', { sitesDir: SITES_DIR });
  const mappedAudit = matched && matched.page
    ? wCreator.__gps.audit(
        {
          title_input: matched.page.locators.title_input,
          save_draft_btn: matched.page.locators.save_draft_btn,
        },
        { selfHeal: false }
      )
    : { summary: { ok: 0 }, results: {} };
  const mappedAuditOk = Boolean(matched && matched.page && mappedAudit.summary && mappedAudit.summary.ok === 2);
  const mappedPayloadTokens = estTokens(JSON.stringify(mappedAudit));

  // Measure action-coupled delta diff on title fill
  const fillRes = mappedAuditOk
    ? wCreator.__gps.setControlledValue(mappedAudit.results.title_input.ref, 'Benchmark Video Title', {
        withDiff: true,
      })
    : { ok: false, diff: null };
  const deltaValid = Boolean(
    fillRes && fillRes.ok === true && fillRes.diff && fillRes.diff.mode === 'delta' && fillRes.diff.changedCount >= 1
  );
  const deltaTokens = deltaValid ? estTokens(fillRes.diff.text) : creatorSnap.tokenEstimate;
  wCreator.close();
  const creatorDurationMs = Math.max(1, Math.round(performance.now() - tCreatorStart));

  // 3. Dedicated weixin.qq.com/channels shadowRoot self-healing benchmark (real tokens & duration)
  const tChStart = performance.now();
  const chMatched = matchUrl('https://channels.weixin.qq.com/platform/post/create', { sitesDir: SITES_DIR });
  const wCh = new Window({ url: 'https://channels.weixin.qq.com/platform/post/create', width: 1280, height: 800 });
  wCh.document.documentElement.lang = 'zh-CN';
  wCh.document.body.innerHTML = '<wujie-app></wujie-app>';
  const chShadowHtml = buildChannelsShadowHtml();
  wCh.document.querySelector('wujie-app').attachShadow({ mode: 'open' }).innerHTML = chShadowHtml;
  wCh.eval(RADAR_SRC);
  const chComposedRawTokens = estTokens(wCh.document.documentElement.outerHTML + chShadowHtml);
  const sabotagedChBtn = {
    ...structuredClone(chMatched.page.locators.save_draft_btn),
    primary: { type: 'css', selector: '#legacy-removed-channels-draft', root_hint: 'shadow:wujie-app' },
    fallbacks: [],
  };
  const chHealAudit = wCh.__gps.audit({ save_draft_btn: sabotagedChBtn });
  const chHealedTokens = estTokens(JSON.stringify(chHealAudit));
  const chHealedOk = chHealAudit.results.save_draft_btn.status === 'healed' && chHealAudit.results.save_draft_btn.verified_unique === true;
  wCh.close();
  const chDurationMs = Math.max(1, Math.round(performance.now() - tChStart));

  // 4. 0-Token Self-Healing & Cross-Locale Ambiguous-Margin Guard
  const mutationScenarios = [
    {
      name: 'CSS hash class rotation + wrapper shift',
      before: '<main><div class="actions"><button id="btn-old" class="btn-save css-1a2b3c" data-testid="save-draft">保存草稿</button><button class="btn-pub">发布</button></div></main>',
      after: '<main><section><div class="actions"><button class="btn-save css-9z8y7x" data-testid="save-draft">保存草稿</button><button class="btn-pub">发布</button></div></section></main>',
      beforeSel: '#btn-old',
      check: (el) => el && el.getAttribute('data-testid') === 'save-draft',
    },
    {
      name: 'Button tag replaced with role=button div keeping aria-label + semantic class',
      before: '<footer><div class="bar"><button class="draft-action" aria-label="Save Draft">Save Draft</button><button class="pub-action">Publish</button></div></footer>',
      after: '<footer><div class="bar"><div role="button" class="draft-action" aria-label="Save Draft">Save Draft</div><button class="pub-action">Publish</button></div></footer>',
      beforeSel: 'button.draft-action',
      check: (el) => el && el.getAttribute('aria-label') === 'Save Draft',
    },
    {
      name: 'Input placeholder wording updated while name and ancestor survive',
      before: '<form class="editor-form"><div class="title-row"><input id="legacy-title" name="title" placeholder="Enter title" class="title-field" /></div><div class="body-row"><input name="summary" class="summary-field" /></div></form>',
      after: '<form class="editor-form"><div class="title-row"><input name="title" placeholder="Write headline..." class="title-field" /></div><div class="body-row"><input name="summary" class="summary-field" /></div></form>',
      beforeSel: '#legacy-title',
      check: (el) => el && el.getAttribute('name') === 'title',
    },
    {
      name: 'wujie-app shadowRoot inner class rename + id removal',
      shadowBefore: '<div class="form-btns"><button id="old-ch-btn" data-testid="channels-save-draft" class="weui-desktop-btn channels-draft-btn">保存草稿</button><button class="weui-desktop-btn">发表</button></div>',
      shadowAfter: '<div class="form-btns"><button data-testid="channels-save-draft" class="weui-desktop-btn channels-draft-btn-v2">保存草稿</button><button class="weui-desktop-btn">发表</button></div>',
      before: '<wujie-app></wujie-app>',
      after: '<wujie-app></wujie-app>',
      rootHint: 'shadow:wujie-app',
      beforeSel: '#old-ch-btn',
      check: (el) => el && el.getAttribute('data-testid') === 'channels-save-draft',
    },
  ];

  let healedCount = 0;
  let totalScore = 0;
  for (const sc of mutationScenarios) {
    const w1 = new Window({ url: 'https://bench.example.com/edit', width: 1280, height: 800 });
    w1.document.documentElement.lang = 'zh-CN';
    w1.document.body.innerHTML = sc.before;
    if (sc.shadowBefore) {
      w1.document.querySelector('wujie-app').attachShadow({ mode: 'open' }).innerHTML = sc.shadowBefore;
    }
    w1.eval(RADAR_SRC);
    const el1 = w1.__gps.resolvePrimitive({ type: 'css', selector: sc.beforeSel, root_hint: sc.rootHint })[0];
    const fp = w1.__gps.fingerprint(el1);
    w1.close();

    const w2 = new Window({ url: 'https://bench.example.com/edit', width: 1280, height: 800 });
    w2.document.documentElement.lang = 'zh-CN';
    w2.document.body.innerHTML = sc.after;
    if (sc.shadowAfter) {
      w2.document.querySelector('wujie-app').attachShadow({ mode: 'open' }).innerHTML = sc.shadowAfter;
    }
    w2.eval(RADAR_SRC);
    const res = w2.__gps.audit({
      target: {
        description: sc.name,
        root_hint: sc.rootHint,
        primary: { type: 'css', selector: sc.beforeSel, root_hint: sc.rootHint },
        fingerprint: fp,
      },
    }).results.target;
    if (res.status === 'healed' && res.verified_unique) {
      const el2 = w2.__gps.resolvePrimitive(res.candidate_locator, { root_hint: sc.rootHint })[0];
      if (sc.check(el2)) {
        healedCount++;
        totalScore += res.score;
      }
    }
    w2.close();
  }

  // Cross-locale ambiguous sibling guard: use a bundler-hashed ID (dropped from fingerprint)
  // so top1 >= 0.78 structurally and the Top1-Top2 margin guard (< 0.10) is genuinely exercised!
  const wLoc1 = new Window({ url: 'https://bench.example.com/post', width: 1280, height: 800 });
  wLoc1.document.documentElement.lang = 'zh-CN';
  wLoc1.document.body.innerHTML =
    '<div class="dialog-footer"><button class="action-btn">取消</button><button id="btn-a1b2c3d4" class="action-btn">发布</button></div>';
  wLoc1.eval(RADAR_SRC);
  const pubFp = wLoc1.__gps.fingerprint(wLoc1.document.getElementById('btn-a1b2c3d4'));
  wLoc1.close();

  const wLoc2 = new Window({ url: 'https://bench.example.com/post', width: 1280, height: 800 });
  wLoc2.document.documentElement.lang = 'ja';
  wLoc2.document.body.innerHTML =
    '<div class="dialog-footer"><button class="action-btn">キャンセル</button><button class="action-btn">公開</button></div>';
  wLoc2.eval(RADAR_SRC);
  const crossAmbiguous = wLoc2.__gps.audit({
    publish_btn: {
      description: 'Publish button',
      primary: { type: 'css', selector: '#btn-a1b2c3d4' },
      fingerprint: pubFp,
    },
  }).results.publish_btn;
  wLoc2.close();

  const crossLocaleMisClicks = crossAmbiguous.status === 'healed' ? 1 : 0;
  const crossLocaleMarginGuardExercised =
    crossAmbiguous.heal_mode === 'cross_locale' && crossAmbiguous.reason === 'ambiguous_margin';

  // 5. Verifiable Token Savings Receipt strictly from actual measured pages & wall-clock times
  const ledgerSample = [
    {
      site: 'creator.example.com',
      capability: 'zero_prior_shadow_feed',
      strategy_used: 'dom_extract',
      match_level: 'stable',
      healed: false,
      outcome: 'ok',
      baseline_tokens: feedSnap.rawHtmlTokens,
      actual_tokens: feedSnap.tokenEstimate,
      saved_tokens: Math.max(0, feedSnap.rawHtmlTokens - feedSnap.tokenEstimate),
      baseline_ms: feedDurationMs,
      duration_ms: feedDurationMs,
      saved_ms: 0,
    },
    {
      site: 'douyin.com',
      subapp: 'creator',
      capability: 'save_video_draft',
      strategy_used: 'slot_workflow',
      match_level: 'exact',
      healed: false,
      outcome: mappedAuditOk ? 'ok' : 'error',
      baseline_tokens: creatorSnap.rawHtmlTokens,
      actual_tokens: mappedPayloadTokens,
      saved_tokens: Math.max(0, creatorSnap.rawHtmlTokens - mappedPayloadTokens),
      baseline_ms: creatorDurationMs,
      duration_ms: creatorDurationMs,
      saved_ms: 0,
    },
    {
      site: 'weixin.qq.com',
      subapp: 'channels',
      capability: 'save_channels_draft',
      strategy_used: 'slot_workflow',
      match_level: 'reidentified',
      healed: chHealedOk,
      outcome: chHealedOk ? 'ok' : 'error',
      baseline_tokens: chComposedRawTokens,
      actual_tokens: chHealedTokens,
      saved_tokens: Math.max(0, chComposedRawTokens - chHealedTokens),
      baseline_ms: chDurationMs,
      duration_ms: chDurationMs,
      saved_ms: 0,
    },
  ];
  const statsSummary = summarizeStats(ledgerSample);

  const shadowCompressionPct = Number((feedSnap.compressionRatio * 100).toFixed(2));
  const creatorRadarCompressionPct = Number((creatorSnap.compressionRatio * 100).toFixed(2));
  const mappedSavingsPct = Number(
    (((creatorSnap.rawHtmlTokens - mappedPayloadTokens) / Math.max(1, creatorSnap.rawHtmlTokens)) * 100).toFixed(2)
  );
  const deltaSavingsPct = Number(
    (((creatorSnap.tokenEstimate - deltaTokens) / Math.max(1, creatorSnap.tokenEstimate)) * 100).toFixed(2)
  );
  const healHitRatePct = Number(((healedCount / mutationScenarios.length) * 100).toFixed(2));

  const thresholds = {
    shadow_compression_pct_min: 85,
    heal_hit_rate_pct_min: 85,
    cross_locale_misclick_max: 0,
  };
  const passed =
    mappedAuditOk &&
    deltaValid &&
    chHealedOk &&
    crossLocaleMarginGuardExercised &&
    shadowCompressionPct >= thresholds.shadow_compression_pct_min &&
    healHitRatePct >= thresholds.heal_hit_rate_pct_min &&
    crossLocaleMisClicks <= thresholds.cross_locale_misclick_max;

  return {
    passed,
    thresholds,
    metrics: {
      shadow_feed: {
        raw_html_tokens: feedSnap.rawHtmlTokens,
        radar_tokens: feedSnap.tokenEstimate,
        compression_pct: shadowCompressionPct,
        measured_ms: feedDurationMs,
      },
      creator_workbench: {
        raw_html_tokens: creatorSnap.rawHtmlTokens,
        radar_tokens: creatorSnap.tokenEstimate,
        radar_compression_pct: creatorRadarCompressionPct,
        mapped_prior_tokens: mappedPayloadTokens,
        mapped_savings_pct: mappedSavingsPct,
        mapped_audit_ok: mappedAuditOk,
        action_delta_tokens: deltaTokens,
        delta_valid: deltaValid,
        delta_vs_snapshot_savings_pct: deltaSavingsPct,
        measured_ms: creatorDurationMs,
      },
      channels_shadow_heal: {
        raw_html_tokens: chComposedRawTokens,
        healed_audit_tokens: chHealedTokens,
        healed_ok: chHealedOk,
        measured_ms: chDurationMs,
      },
      self_healing: {
        scenarios: mutationScenarios.length,
        healed: healedCount,
        hit_rate_pct: healHitRatePct,
        avg_score: healedCount ? Number((totalScore / healedCount).toFixed(4)) : 0,
        cross_locale_ambiguous_misclicks: crossLocaleMisClicks,
        cross_locale_margin_guard_exercised: crossLocaleMarginGuardExercised,
        cross_locale_guard_reason: crossAmbiguous.reason || null,
      },
    },
    receipt: formatReceipt(statsSummary),
  };
}

export function formatBenchmarkMarkdown(report) {
  const m = report.metrics;
  const misclickPct = Number((m.self_healing.cross_locale_ambiguous_misclicks * 100).toFixed(1));
  return [
    '# WebsiteGPS Reproducible Benchmark Report',
    '',
    '| Benchmark | Baseline | WebsiteGPS | Improvement / Result | Gate |',
    '| :--- | ---: | ---: | ---: | :---: |',
    `| Complex Shadow DOM Feed (40 cards) | ${m.shadow_feed.raw_html_tokens} tok | ${m.shadow_feed.radar_tokens} tok | **${m.shadow_feed.compression_pct}% reduction** | >= 85% |`,
    `| Creator Workbench (Zero-Prior Radar) | ${m.creator_workbench.raw_html_tokens} tok | ${m.creator_workbench.radar_tokens} tok | **${m.creator_workbench.radar_compression_pct}% reduction** | — |`,
    `| Creator Workbench (Mapped Prior Audit) | ${m.creator_workbench.raw_html_tokens} tok | ${m.creator_workbench.mapped_prior_tokens} tok | **${m.creator_workbench.mapped_savings_pct}% reduction** | — |`,
    `| Action-Coupled Delta Diff (\`withDiff\`) | ${m.creator_workbench.radar_tokens} tok | ${m.creator_workbench.action_delta_tokens} tok | **${m.creator_workbench.delta_vs_snapshot_savings_pct}% vs full snapshot** | — |`,
    `| 0-Token DOM Mutation Self-Healing | ${m.self_healing.scenarios} mutations | ${m.self_healing.healed}/${m.self_healing.scenarios} healed | **${m.self_healing.hit_rate_pct}%** (avg ${m.self_healing.avg_score}) | >= 85% |`,
    `| Cross-Locale Ambiguous Sibling Guard | 1 ambiguous pair | ${m.self_healing.cross_locale_ambiguous_misclicks} mis-clicks (\`${m.self_healing.cross_locale_guard_reason}\`) | **${misclickPct}% mis-click** | = 0% |`,
    '',
    '## Measured Offline Token Savings Receipt',
    '_Note: Offline Happy-DOM run reports measured token reductions only (`Time Saved: 0.0s` since live network/LLM round-trip latency is not simulated)._',
    '```text',
    report.receipt,
    '```',
  ].join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = new Set(process.argv.slice(2));
  const report = runBenchmark();
  if (args.has('--json')) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else {
    process.stdout.write(formatBenchmarkMarkdown(report) + '\n');
  }
  if (args.has('--assert') && !report.passed) {
    process.exit(1);
  }
}
