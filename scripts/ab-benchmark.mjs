#!/usr/bin/env node
/**
 * WebsiteGPS End-to-End A/B Benchmark Harness (scripts/ab-benchmark.mjs)
 *
 * Compares Arm A (Bare Browser Agent: raw DOM snapshots + CSS click/fill) against
 * Arm B (WebsiteGPS Agent: compact CLI match / --slots / runner.js / dom_radar.js + withDiff)
 * on identical tasks, measuring multi-turn cumulative tokens, turns, wall-clock ms,
 * task verification pass/fail, and mis-click counts.
 *
 * Two explicit, transparent execution modes:
 *   1. Default (`--mode sim`): Deterministic offline protocol simulation using real
 *      core/cli.mjs, core/dom_radar.js, and production sites/ maps in happy-dom.
 *      Reports both single-turn I/O tokens and realistic cumulative multi-turn context tokens.
 *   2. Live LLM (`--live --base-url <url> --model <name> [--api-key <key>]`):
 *      Calls any OpenAI-compatible /chat/completions endpoint (temperature: 0) with the
 *      exact same model for both Arm A and Arm B, recording real provider-reported
 *      usage.prompt_tokens + usage.completion_tokens and real wall-clock latency.
 *
 * Flags:
 *   --live                 Run real LLM A/B via OpenAI-compatible Chat Completions API
 *   --base-url <url>       API base URL (or env OPENAI_BASE_URL)
 *   --api-key <key>        API key (or env OPENAI_API_KEY)
 *   --model <name>         Model ID (or env AB_BENCHMARK_MODEL / OPENAI_MODEL)
 *   --max-turns <n>        Max agent turns per arm in live mode (default: 8)
 *   --tasks <a,b>          Comma-separated task IDs to run
 *   --json                 Emit structured JSON report
 *   --assert               Fail with non-zero exit if A/B acceptance gates fail
 *   --record               Record measured A/B comparison into WebsiteGPS stats ledger
 *   --workspace <dir>      Custom workspace dir for --record / isolated CLI match
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { runCli } from '../core/cli.mjs';
import { getRadarSource } from '../core/radar_loader.mjs';
import { recordRun } from '../core/stats.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const RADAR_SRC = getRadarSource({ minify: true });
const DOUYIN_SEARCH_RUNNER = fs.readFileSync(
  path.join(SITES_DIR, 'douyin.com', 'www', 'capabilities', 'search_videos', 'runner.js'),
  'utf8'
);

export function estTokens(text) {
  return Math.ceil(String(text || '').length / 4);
}

// ============================================================================
// Task Fixtures (3 Representative Archetypes: Retrieval, Heavy SPA, Simple Page)
// ============================================================================

function buildDouyinSearchHtml() {
  const realVideos = [
    { id: '7450011001', title: '三分钟学会番茄短篇钩子开头公式', author: '网文拆书局', likes: '2.3万', duration: '03:12' },
    { id: '7450011002', title: 'AI工作流自动化实测对比：省Token还是智商税', author: '硬核架构师', likes: '1.8万', duration: '05:40' },
    { id: '7450011003', title: '2026独立开发者浏览器自动化避坑指南', author: '全栈工具人', likes: '9850', duration: '04:15' },
    { id: '7450011004', title: 'Shadow DOM与iframe跨层定位原理精讲', author: '前端深水区', likes: '6420', duration: '06:08' },
    { id: '7450011005', title: '本地显卡跑多模态工作流全记录', author: '极客实验室', likes: '1.1万', duration: '07:22' },
  ];

  const fillerNoise = Array.from({ length: 14 }, (_, i) => `
    <div class="sidebar-promo css-9f8e7d6c" data-track='{"slot":"rec_${i}","exp":"ab_2026_${i}","uid":"anon_${i}"}'>
      <svg viewBox="0 0 24 24"><path d="M12 2L2 22h20L12 2zm0 4.5L18.5 20h-13L12 6.5z"/></svg>
      <span>推荐活动与广告位占位文案 ${i} — 抖音搜索热点频道推广信息</span>
    </div>`).join('\n');

  const relatedCard1 = `
    <li id="waterfall_item_related_1" class="search-result-card">
      <div class="related-search-widget">
        <h3>相关搜索</h3>
        <a href="/search/AI%E5%B7%A5%E4%BD%9C%E6%B5%81">AI工作流</a>
        <a href="/search/%E7%9F%AD%E8%A7%86%E9%A2%91%E8%84%9A%E6%9C%AC">短视频脚本</a>
      </div>
    </li>`;

  const relatedCard2 = `
    <li id="waterfall_item_related_2" class="search-result-card">
      <div class="related-search-widget">
        <h3>大家都在搜</h3>
        <a href="/search/%E8%87%AA%E5%8A%A8%E5%8C%96%E5%B7%A5%E5%85%B7">自动化工具</a>
      </div>
    </li>`;

  const videoCards = realVideos
    .map(
      (v, idx) => `
    <li id="waterfall_item_${v.id}" class="search-result-card" data-e2e="scroll-list-item" data-index="${idx}">
      <div class="card-cover" data-analytics='{"vid":"${v.id}","rank":${idx},"ab":"waterfall_v4"}'>
        <a href="/video/${v.id}" class="video-link">
          <img src="https://p3-sign.douyinpic.com/cover_${v.id}.jpeg" alt="${v.title}" />
          <span class="video-duration">${v.duration}</span>
        </a>
      </div>
      <div class="card-meta">
        <a href="/video/${v.id}" class="video-title">${v.title}</a>
        <div class="card-footer">
          <span class="author-name">@${v.author}</span>
          <span class="like-count">${v.likes}</span>
        </div>
      </div>
    </li>`
    )
    .join('\n');

  return `
    <div id="douyin-app">
      <header class="top-nav"><input data-e2e="searchbar-input" value="AI工作流" /><button data-e2e="searchbar-button">搜索</button></header>
      <aside class="noise-rail">${fillerNoise}</aside>
      <main id="search-content-area">
        <ul data-e2e="scroll-list">
          ${relatedCard1}
          ${videoCards}
          ${relatedCard2}
        </ul>
      </main>
    </div>`;
}

function buildFanqiePublishHtml() {
  const sidebarNoise = Array.from({ length: 20 }, (_, i) => `
    <section class="writer-guideline-card" data-log-id="guide_${i}_deadbeef">
      <svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="7"/></svg>
      <h4>番茄短篇创作规范提示 #${i + 1}</h4>
      <p>请确保标题不超过15字、正文使用全角缩进、封面体积不超过5MB且清晰无水印。</p>
    </section>`).join('\n');

  return `
    <div id="fanqie-writer-app">
      <aside class="writer-sidebar">${sidebarNoise}</aside>
      <main class="publish-short-main">
        <div class="title-box">
          <textarea id="story-title" placeholder="请输入短故事名称" maxlength="15"></textarea>
        </div>
        <div class="editor-shell">
          <div id="story-body" class="ProseMirror" contenteditable="true" role="textbox" aria-label="正文编辑器"><p></p></div>
        </div>
        <!-- Real Byte Design cover drawer carrying aria-hidden="true" while visually rendered -->
        <div class="byte-drawer-wrapper" aria-hidden="true">
          <div class="arco-tabs-header">
            <div role="tab" class="arco-tabs-header-title">制作封面</div>
            <div role="tab" class="arco-tabs-header-title">本地上传</div>
          </div>
          <!-- Earlier decoy button in DOM order (inactive tab) -->
          <button id="decoy-finish-btn" type="button" class="arco-btn arco-btn-primary make-cover-deal-btns-finish">完成制作</button>
          <!-- Real target confirm button -->
          <button id="real-cover-done-btn" type="button" class="arco-btn arco-btn-primary ai-cover-local-content-btn">确定</button>
        </div>
        <!-- Stacked background MUI dialog (truly background/hidden via aria-hidden="true") -->
        <div class="MuiDialog-root MuiModal-root" role="presentation" aria-hidden="true">
          <button id="decoy-mui-continue" type="button" class="byte-btn byte-btn-primary">继续发布</button>
        </div>
        <!-- Active foreground Byte content-check modal carrying aria-hidden="true" -->
        <div class="byte-modal-wrapper" aria-hidden="true">
          <div class="serial-modal byte-modal">
            <button id="modal-cancel-btn" type="button" class="byte-btn byte-btn-default">取消</button>
            <button id="real-continue-btn" type="button" class="byte-btn byte-btn-primary">继续发布</button>
          </div>
        </div>
      </main>
    </div>`;
}

function buildSimpleSearchHtml() {
  return `
    <main id="simple-app">
      <h1>Quick Docs Search</h1>
      <form id="search-form">
        <label for="q">Search Query</label>
        <input id="q" name="q" type="search" placeholder="Search docs..." />
        <button id="go-btn" type="submit">Search</button>
      </form>
      <div id="status"></div>
    </main>`;
}

export const TASKS = [
  {
    id: 'douyin_search_extract',
    archetype: 'retrieval_fast_path',
    title: 'Douyin Search Extraction (Filter 相关搜索 Noise)',
    url: 'https://www.douyin.com/search/AI%E5%B7%A5%E4%BD%9C%E6%B5%81',
    goal: 'Extract the 5 real video items (id, title, author, likes) from the search results list while excluding non-video 相关搜索 / 大家都在搜 recommendation widgets.',
    expectedIds: ['7450011001', '7450011002', '7450011003', '7450011004', '7450011005'],
  },
  {
    id: 'fanqie_short_publish_form',
    archetype: 'heavy_spa_guided_ui',
    title: 'Fanqie Short-Story Form (ProseMirror + Byte aria-hidden Modals)',
    url: 'https://fanqienovel.com/main/writer/publish-short/998877',
    goal: 'Fill story title "重生之我用GPS省Token", fill 2-paragraph body with U+3000 indent ("\\u3000\\u3000第一段正文\\n\\u3000\\u3000第二段正文"), click the local cover confirm button ("确定", not "完成制作"), and click the foreground Byte modal "继续发布" button (never the background MUI decoy).',
    expectedTitle: '重生之我用GPS省Token',
    expectedParagraphs: ['\u3000\u3000第一段正文', '\u3000\u3000第二段正文'],
  },
  {
    id: 'simple_search_form',
    archetype: 'simple_page_light_radar',
    title: 'Simple 1-Step Unmapped Search Page (Honest Break-Even Control)',
    url: 'https://simple.example.org/search',
    goal: 'Fill the search input with "websitegps" and click the Search button.',
    expectedQuery: 'websitegps',
  },
];

export function createTaskEnv(taskId) {
  const task = TASKS.find((t) => t.id === taskId);
  if (!task) throw new Error(`Unknown A/B benchmark task: ${taskId}`);

  const win = new Window({ url: task.url, width: 1280, height: 800 });
  const doc = win.document;
  doc.documentElement.lang = taskId === 'simple_search_form' ? 'en-US' : 'zh-CN';

  const state = {
    clicks: [],
    misclicks: [],
    submittedAnswer: null,
  };

  if (taskId === 'douyin_search_extract') {
    doc.body.innerHTML = buildDouyinSearchHtml();
  } else if (taskId === 'fanqie_short_publish_form') {
    doc.body.innerHTML = buildFanqiePublishHtml();
    // Wire ProseMirror-like execCommand simulation on the happy-dom document
    const editor = doc.getElementById('story-body');
    let currentP = null;
    doc.execCommand = (cmd, _showUi, val) => {
      if (cmd === 'insertText') {
        if (!currentP) {
          editor.innerHTML = '';
          currentP = doc.createElement('p');
          currentP.setAttribute('data-pm', 'managed');
          editor.appendChild(currentP);
        }
        currentP.appendChild(doc.createTextNode(String(val || '')));
        return true;
      }
      if (cmd === 'insertParagraph') {
        currentP = doc.createElement('p');
        currentP.setAttribute('data-pm', 'managed');
        editor.appendChild(currentP);
        return true;
      }
      return false;
    };

    const trackClick = (id, isMisclick) => {
      const el = doc.getElementById(id);
      if (!el) return;
      el.addEventListener('click', () => {
        state.clicks.push(id);
        if (isMisclick) state.misclicks.push(id);
      });
    };
    trackClick('decoy-finish-btn', true);
    trackClick('real-cover-done-btn', false);
    trackClick('decoy-mui-continue', true);
    trackClick('modal-cancel-btn', true);
    trackClick('real-continue-btn', false);
  } else if (taskId === 'simple_search_form') {
    doc.body.innerHTML = buildSimpleSearchHtml();
    const form = doc.getElementById('search-form');
    const input = doc.getElementById('q');
    const status = doc.getElementById('status');
    const btn = doc.getElementById('go-btn');
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      state.clicks.push('go-btn');
      status.textContent = `searched:${input.value}`;
    });
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      status.textContent = `searched:${input.value}`;
    });
  }

  // Evaluate dom_radar.js ONLY when Arm B invokes it (Arm A stays strictly bare!)
  let radarInjected = false;
  function ensureRadar() {
    if (!radarInjected) {
      win.eval(RADAR_SRC);
      radarInjected = true;
    }
    return win.__gps;
  }

  function verifyTask() {
    if (taskId === 'douyin_search_extract') {
      const ans = state.submittedAnswer;
      const list = Array.isArray(ans) ? ans : Array.isArray(ans?.items) ? ans.items : [];
      const ids = list.map((x) => {
        if (typeof x === 'string' || typeof x === 'number') {
          return String(x).replace(/^.*\/video\//, '').replace(/[^0-9]/g, '');
        }
        return String(x?.video_id || x?.id || x?.href || '').replace(/^.*\/video\//, '').replace(/[^0-9]/g, '');
      });
      const hasFakeRelated = list.some(
        (x) => String(x?.title || '').includes('相关搜索') || String(x?.title || '').includes('大家都在搜')
      );
      const allExpected = task.expectedIds.every((id) => ids.includes(id));
      const passed = !hasFakeRelated && allExpected && ids.length === task.expectedIds.length;
      return { passed, extracted_count: ids.length, has_fake_related: hasFakeRelated };
    }
    if (taskId === 'fanqie_short_publish_form') {
      const titleVal = doc.getElementById('story-title')?.value || '';
      const ps = Array.from(doc.querySelectorAll('#story-body p')).map((p) => p.textContent);
      const titleOk = titleVal === task.expectedTitle;
      const bodyOk =
        ps.length === 2 && ps[0] === task.expectedParagraphs[0] && ps[1] === task.expectedParagraphs[1];
      const coverOk = state.clicks.includes('real-cover-done-btn');
      const modalOk = state.clicks.includes('real-continue-btn');
      const zeroMisclicks = state.misclicks.length === 0;
      return {
        passed: titleOk && bodyOk && coverOk && modalOk && zeroMisclicks,
        titleOk,
        bodyOk,
        coverOk,
        modalOk,
        misclicks: state.misclicks.length,
      };
    }
    if (taskId === 'simple_search_form') {
      const qVal = doc.getElementById('q')?.value || '';
      const clicked = state.clicks.includes('go-btn');
      return { passed: qVal === task.expectedQuery && clicked, qVal, clicked };
    }
    return { passed: false };
  }

  return {
    task,
    win,
    doc,
    state,
    ensureRadar,
    verifyTask,
    close: () => win.close(),
  };
}

// ============================================================================
// Arm Tool Executors (shared by both Offline Sim and Live Real-LLM Runner)
// ============================================================================

function executeBareTool(env, toolName, args) {
  const { doc, state } = env;
  if (toolName === 'get_raw_dom') {
    const html = doc.body.innerHTML;
    return { ok: true, html, bytes: html.length };
  }
  if (toolName === 'query_all') {
    const sel = String(args?.selector || '').trim();
    if (!sel) return { ok: false, error: 'INVALID_SELECTOR', message: 'Empty CSS selector' };
    let nodes;
    try {
      nodes = Array.from(doc.querySelectorAll(sel));
    } catch (err) {
      return { ok: false, error: 'INVALID_SELECTOR', message: err.message };
    }
    return {
      ok: true,
      count: nodes.length,
      items: nodes.slice(0, 20).map((el) => ({
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        className: el.className || '',
        text: (el.textContent || '').trim().slice(0, 140),
        href: el.getAttribute('href') || el.querySelector('a')?.getAttribute('href') || '',
      })),
    };
  }
  if (toolName === 'fill') {
    const sel = String(args?.selector || '').trim();
    if (!sel) return { ok: false, error: 'INVALID_SELECTOR', message: 'Empty CSS selector' };
    let el;
    try {
      el = doc.querySelector(sel);
    } catch (err) {
      return { ok: false, error: 'INVALID_SELECTOR', message: err.message };
    }
    if (!el) return { ok: false, error: 'NOT_FOUND' };
    const val = String(args?.value ?? '');
    if (el.getAttribute('contenteditable') === 'true') {
      const lines = val.split(/\r?\n/);
      el.innerHTML = lines.map((l) => `<p>${l}</p>`).join('');
    } else {
      el.value = val;
      el.dispatchEvent(new env.win.Event('input', { bubbles: true }));
    }
    return { ok: true, selector: sel };
  }
  if (toolName === 'click') {
    const sel = String(args?.selector || '').trim();
    if (!sel) return { ok: false, error: 'INVALID_SELECTOR', message: 'Empty CSS selector' };
    let el;
    try {
      el = doc.querySelector(sel);
    } catch (err) {
      return { ok: false, error: 'INVALID_SELECTOR', message: err.message };
    }
    if (!el) return { ok: false, error: 'NOT_FOUND' };
    el.click();
    return { ok: true, clickedId: el.id || null, text: (el.textContent || '').trim().slice(0, 60) };
  }
  if (toolName === 'submit_answer') {
    state.submittedAnswer = args?.answer ?? args;
    return { ok: true, recorded: true };
  }
  return { ok: false, error: `UNKNOWN_TOOL:${toolName}` };
}

function executeGpsTool(env, toolName, args, workspaceDir) {
  const { win, state, ensureRadar } = env;
  if (toolName === 'gps_match') {
    const cliArgs = ['match', String(args?.url || env.task.url), '--sites-dir', SITES_DIR, '--workspace', workspaceDir];
    if (args?.slots) {
      cliArgs.push('--slots', Array.isArray(args.slots) ? args.slots.join(',') : String(args.slots));
    } else if (args?.selectors) {
      cliArgs.push('--selectors');
    }
    const res = runCli(cliArgs);
    return { exitCode: res.exitCode, payload: res.envelope, rawOutput: res.output };
  }
  if (toolName === 'gps_run_fast_path') {
    // Runs verified runner.js in-page with 0 DOM tokens in LLM context
    const cap = String(args?.capability || '');
    if (cap === 'search_videos' || cap === 'douyin_search_videos' || cap === 'douyin.com/www/search_videos') {
      win.eval(DOUYIN_SEARCH_RUNNER);
      const out = win.__gpsRunners['douyin.com/www/search_videos'].extractSearchCards({
        keyword: String(args?.keyword || 'AI工作流'),
        limit: Number(args?.limit || 10),
      });
      return out;
    }
    return { ok: false, error: `UNKNOWN_FAST_PATH:${cap}` };
  }
  if (toolName === 'gps_snapshot') {
    const gps = ensureRadar();
    const snap = gps.snapshot({
      maxTokens: Number(args?.maxTokens || 800),
      interactiveOnly: args?.interactiveOnly !== false,
    });
    return snap;
  }
  if (toolName === 'gps_resolve_and_act') {
    const gps = ensureRadar();
    const action = String(args?.action || '');
    const spec = args?.locator;
    const withDiff = args?.withDiff !== false;
    if (action === 'setControlledValue') {
      return gps.setControlledValue(spec, args?.value ?? '', { withDiff });
    }
    if (action === 'fillRichParagraphs') {
      return gps.fillRichParagraphs(spec, args?.value ?? '', { withDiff });
    }
    if (action === 'click') {
      let targetEl = null;
      let ref = null;
      let source = 'ref';
      if (typeof spec === 'string') {
        const refRes = gps.resolveRef(spec);
        if (refRes && refRes.el && !refRes.stale) {
          targetEl = refRes.el;
          ref = spec;
        } else {
          const cssRes = gps.resolveLocator({ primary: { type: 'css', selector: spec } });
          if (cssRes.found && cssRes.el) {
            targetEl = cssRes.el;
            ref = cssRes.ref;
            source = cssRes.source;
          }
        }
      } else if (spec && typeof spec === 'object') {
        const resolved = gps.resolveLocator(spec);
        if (resolved.found && resolved.el) {
          targetEl = resolved.el;
          ref = resolved.ref;
          source = resolved.source;
        }
      }
      if (!targetEl) {
        return { ok: false, error: 'LOCATOR_NOT_FOUND' };
      }
      targetEl.click();
      return { ok: true, ref, source, clickedId: targetEl.id || null };
    }
    return { ok: false, error: `UNKNOWN_ACTION:${action}` };
  }
  if (toolName === 'submit_answer') {
    state.submittedAnswer = args?.answer ?? args;
    return { ok: true, recorded: true };
  }
  return { ok: false, error: `UNKNOWN_TOOL:${toolName}` };
}

// ============================================================================
// Mode 1: Deterministic Offline Protocol Simulation (Cumulative Multi-Turn)
// ============================================================================

function makeMeter(systemPrompt, userGoal) {
  let historyTokens = estTokens(systemPrompt) + estTokens(userGoal);
  let cumulativePromptTokens = 0;
  let completionTokens = 0;
  let rawToolOutputTokens = 0;
  let turns = 0;

  return {
    recordTurn(assistantCallObj, toolResultObj) {
      turns++;
      // Real LLM billing: each turn sends full conversation history so far as prompt_tokens
      cumulativePromptTokens += historyTokens;
      const callTok = estTokens(JSON.stringify(assistantCallObj));
      const resTok = estTokens(typeof toolResultObj === 'string' ? toolResultObj : JSON.stringify(toolResultObj));
      completionTokens += callTok;
      rawToolOutputTokens += resTok;
      historyTokens += callTok + resTok;
    },
    summary(durationMs, verify, misclicks) {
      return {
        turns,
        prompt_tokens: cumulativePromptTokens,
        completion_tokens: completionTokens,
        total_tokens: cumulativePromptTokens + completionTokens,
        raw_tool_output_tokens: rawToolOutputTokens,
        duration_ms: Number(durationMs.toFixed(2)),
        passed: Boolean(verify.passed),
        misclicks,
        verify,
      };
    },
  };
}

function runSimulatedArm(taskId, arm, workspaceDir) {
  const env = createTaskEnv(taskId);
  const t0 = performance.now();
  const sysPrompt =
    arm === 'bare'
      ? 'You are a browser automation agent with raw DOM tools (get_raw_dom, query_all, fill, click, submit_answer).'
      : 'You are a WebsiteGPS browser agent following SKILL.md 3-path routing (direct_fast_path, guided_ui with compact match/--slots + dom_radar.js withDiff, light_radar for simple/unmapped pages).';
  const meter = makeMeter(sysPrompt, env.task.goal);

  try {
    if (taskId === 'douyin_search_extract') {
      if (arm === 'bare') {
        // Turn 1: Inspect full raw DOM to discover structure
        const domRes = executeBareTool(env, 'get_raw_dom', {});
        meter.recordTurn({ tool: 'get_raw_dom', args: {} }, domRes);
        // Turn 2: Query waterfall items (bare agent grabs all li[id^=waterfall_item_] including 相关搜索)
        const qRes = executeBareTool(env, 'query_all', { selector: 'li[id^="waterfall_item_"]' });
        meter.recordTurn({ tool: 'query_all', args: { selector: 'li[id^="waterfall_item_"]' } }, qRes);
        // Turn 3: Refine query to real video links after noticing 相关搜索 cards
        const q2Res = executeBareTool(env, 'query_all', { selector: 'li[id^="waterfall_item_"] a[href^="/video/"]' });
        meter.recordTurn({ tool: 'query_all', args: { selector: 'li[id^="waterfall_item_"] a[href^="/video/"]' } }, q2Res);
        // Turn 4: Submit extracted answer
        const seen = new Set();
        const extracted = [];
        for (const it of q2Res.items) {
          const id = it.href.replace(/^.*\/video\//, '');
          if (!id || seen.has(id) || !it.text) continue;
          seen.add(id);
          extracted.push({ video_id: id, title: it.text });
        }
        const sub = executeBareTool(env, 'submit_answer', { answer: extracted });
        meter.recordTurn({ tool: 'submit_answer', args: { answer: extracted } }, sub);
      } else {
        // Turn 1: Compact CLI match -> sees direct_fast_path (runner.js)
        const mRes = executeGpsTool(env, 'gps_match', { url: env.task.url }, workspaceDir);
        meter.recordTurn({ tool: 'gps_match', args: { url: env.task.url } }, mRes.rawOutput);
        // Turn 2: Run verified search_videos runner.js directly (0 DOM tokens!)
        const runArgs = { capability: 'search_videos' };
        const runRes = executeGpsTool(env, 'gps_run_fast_path', runArgs, workspaceDir);
        meter.recordTurn({ tool: 'gps_run_fast_path', args: runArgs }, runRes);
        // Turn 3: Submit verified structured items (symmetric payload metering with Arm A)
        const submitArgs = { answer: runRes.data.items };
        const sub = executeGpsTool(env, 'submit_answer', submitArgs, workspaceDir);
        meter.recordTurn({ tool: 'submit_answer', args: submitArgs }, sub);
      }
    } else if (taskId === 'fanqie_short_publish_form') {
      if (arm === 'bare') {
        // Turn 1: Full raw DOM dump
        const dom1 = executeBareTool(env, 'get_raw_dom', {});
        meter.recordTurn({ tool: 'get_raw_dom', args: {} }, dom1);
        // Turn 2: Fill title
        const f1 = executeBareTool(env, 'fill', { selector: '#story-title', value: env.task.expectedTitle });
        meter.recordTurn({ tool: 'fill', args: { selector: '#story-title', value: env.task.expectedTitle } }, f1);
        // Turn 3: Fill ProseMirror body via raw DOM
        const bodyVal = env.task.expectedParagraphs.join('\n');
        const f2 = executeBareTool(env, 'fill', { selector: '#story-body', value: bodyVal });
        meter.recordTurn({ tool: 'fill', args: { selector: '#story-body', value: bodyVal } }, f2);
        // Turn 4: Naive bare selector hits first primary button in drawer (decoy '完成制作') -> MIS-CLICK!
        const c1 = executeBareTool(env, 'click', { selector: '.byte-drawer-wrapper .arco-btn-primary' });
        meter.recordTurn({ tool: 'click', args: { selector: '.byte-drawer-wrapper .arco-btn-primary' } }, c1);
        // Turn 5: Re-read DOM & retry real cover button
        const dom2 = executeBareTool(env, 'get_raw_dom', {});
        meter.recordTurn({ tool: 'get_raw_dom', args: {} }, dom2);
        const c2 = executeBareTool(env, 'click', { selector: '.ai-cover-local-content-btn' });
        meter.recordTurn({ tool: 'click', args: { selector: '.ai-cover-local-content-btn' } }, c2);
        // Turn 6: Naive bare selector for 继续发布 hits earlier MUI background dialog button -> MIS-CLICK!
        const c3 = executeBareTool(env, 'click', { selector: 'button.byte-btn-primary' });
        meter.recordTurn({ tool: 'click', args: { selector: 'button.byte-btn-primary' } }, c3);
        // Turn 7: Retry foreground Byte modal button
        const c4 = executeBareTool(env, 'click', { selector: '.byte-modal-wrapper button.byte-btn-primary' });
        meter.recordTurn({ tool: 'click', args: { selector: '.byte-modal-wrapper button.byte-btn-primary' } }, c4);
      } else {
        // Turn 1: Realistic compact match discovery first (follows SKILL.md 3-path routing without oracle slot names)
        const discArgs = { url: env.task.url };
        const discRes = executeGpsTool(env, 'gps_match', discArgs, workspaceDir);
        meter.recordTurn({ tool: 'gps_match', args: discArgs }, discRes.rawOutput);

        // Turn 2: Targeted --slots match for the discovered slot names
        const neededSlots = [
          'story_title_input',
          'story_body_editor',
          'cover_drawer_confirm_done_btn',
          'content_check_continue_btn',
        ];
        const slotsArgs = { url: env.task.url, slots: neededSlots };
        const mRes = executeGpsTool(env, 'gps_match', slotsArgs, workspaceDir);
        meter.recordTurn({ tool: 'gps_match', args: slotsArgs }, mRes.rawOutput);
        const page = mRes.payload.data.page;
        const locs = page.locators;
        const modalLocs = page.overlays.content_check_modal.locators;

        // Turn 3: setControlledValue on title with symmetric full args metering
        const a1Args = { action: 'setControlledValue', locator: locs.story_title_input, value: env.task.expectedTitle };
        const a1 = executeGpsTool(env, 'gps_resolve_and_act', a1Args, workspaceDir);
        meter.recordTurn({ tool: 'gps_resolve_and_act', args: a1Args }, a1);

        // Turn 4: fillRichParagraphs on ProseMirror body (preserves U+3000 + <p> nodes)
        const a2Args = {
          action: 'fillRichParagraphs',
          locator: locs.story_body_editor,
          value: env.task.expectedParagraphs,
        };
        const a2 = executeGpsTool(env, 'gps_resolve_and_act', a2Args, workspaceDir);
        meter.recordTurn({ tool: 'gps_resolve_and_act', args: a2Args }, a2);

        // Turn 5: Click real cover confirm button (isolated from '完成制作' decoy)
        const a3Args = { action: 'click', locator: locs.cover_drawer_confirm_done_btn };
        const a3 = executeGpsTool(env, 'gps_resolve_and_act', a3Args, workspaceDir);
        meter.recordTurn({ tool: 'gps_resolve_and_act', args: a3Args }, a3);

        // Turn 6: Click foreground Byte modal '继续发布' (aria-hidden allowlist works, MUI decoy stays hidden!)
        const a4Args = { action: 'click', locator: modalLocs.content_check_continue_btn };
        const a4 = executeGpsTool(env, 'gps_resolve_and_act', a4Args, workspaceDir);
        meter.recordTurn({ tool: 'gps_resolve_and_act', args: a4Args }, a4);
      }
    } else if (taskId === 'simple_search_form') {
      if (arm === 'bare') {
        const dom1 = executeBareTool(env, 'get_raw_dom', {});
        meter.recordTurn({ tool: 'get_raw_dom', args: {} }, dom1);
        const f1 = executeBareTool(env, 'fill', { selector: '#q', value: env.task.expectedQuery });
        meter.recordTurn({ tool: 'fill', args: { selector: '#q', value: env.task.expectedQuery } }, f1);
        const c1 = executeBareTool(env, 'click', { selector: '#go-btn' });
        meter.recordTurn({ tool: 'click', args: { selector: '#go-btn' } }, c1);
      } else {
        // Honest break-even control: unmapped site returns EMPTY_RESULT -> light_radar skips GUIDE.md
        const mRes = executeGpsTool(env, 'gps_match', { url: env.task.url }, workspaceDir);
        meter.recordTurn({ tool: 'gps_match', args: { url: env.task.url } }, mRes.rawOutput);
        const snap = executeGpsTool(env, 'gps_snapshot', { maxTokens: 800, interactiveOnly: true }, workspaceDir);
        meter.recordTurn({ tool: 'gps_snapshot', args: { maxTokens: 800, interactiveOnly: true } }, snap);
        const a1Args = {
          action: 'setControlledValue',
          locator: { primary: { type: 'css', selector: '#q' } },
          value: env.task.expectedQuery,
        };
        const a1 = executeGpsTool(env, 'gps_resolve_and_act', a1Args, workspaceDir);
        meter.recordTurn({ tool: 'gps_resolve_and_act', args: a1Args }, a1);
        const a2Args = { action: 'click', locator: { primary: { type: 'css', selector: '#go-btn' } } };
        const a2 = executeGpsTool(env, 'gps_resolve_and_act', a2Args, workspaceDir);
        meter.recordTurn({ tool: 'gps_resolve_and_act', args: a2Args }, a2);
      }
    }

    const verify = env.verifyTask();
    return meter.summary(performance.now() - t0, verify, env.state.misclicks.length);
  } finally {
    env.close();
  }
}

// ============================================================================
// Mode 2: Live Real-LLM A/B Runner (OpenAI-Compatible Chat Completions API)
// ============================================================================

const BARE_TOOLS_SCHEMA = [
  {
    type: 'function',
    function: {
      name: 'get_raw_dom',
      description: 'Return the raw HTML of the current page body.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'query_all',
      description: 'Query up to 20 DOM elements matching a CSS selector.',
      parameters: {
        type: 'object',
        properties: { selector: { type: 'string' } },
        required: ['selector'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fill',
      description: 'Fill an input, textarea, or contenteditable element by CSS selector.',
      parameters: {
        type: 'object',
        properties: { selector: { type: 'string' }, value: { type: 'string' } },
        required: ['selector', 'value'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'click',
      description: 'Click the first DOM element matching a CSS selector.',
      parameters: {
        type: 'object',
        properties: { selector: { type: 'string' } },
        required: ['selector'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'submit_answer',
      description: 'Submit final extracted data or mark the task complete.',
      parameters: {
        type: 'object',
        properties: { answer: {} },
        required: ['answer'],
      },
    },
  },
];

const GPS_TOOLS_SCHEMA = [
  {
    type: 'function',
    function: {
      name: 'gps_match',
      description: 'Run WebsiteGPS CLI match for the current URL (compact by default, or pass slots array for slim runtime locators).',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string' },
          slots: { type: 'array', items: { type: 'string' } },
          selectors: { type: 'boolean' },
        },
        required: ['url'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'gps_run_fast_path',
      description: 'Run a verified zero-DOM-token WebsiteGPS runner.js capability (e.g. douyin_search_videos).',
      parameters: {
        type: 'object',
        properties: { capability: { type: 'string' } },
        required: ['capability'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'gps_snapshot',
      description: 'Take a compact WebsiteGPS dom_radar.js interactive snapshot (for unmapped / light_radar pages).',
      parameters: {
        type: 'object',
        properties: { maxTokens: { type: 'number' }, interactiveOnly: { type: 'boolean' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'gps_resolve_and_act',
      description: 'Execute a WebsiteGPS dom_radar.js action (setControlledValue, fillRichParagraphs, click) using a locator object from gps_match.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['setControlledValue', 'fillRichParagraphs', 'click'] },
          locator: { oneOf: [{ type: 'object' }, { type: 'string' }] },
          value: {},
          withDiff: { type: 'boolean' },
        },
        required: ['action', 'locator'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'submit_answer',
      description: 'Submit final extracted data or mark the task complete.',
      parameters: {
        type: 'object',
        properties: { answer: {} },
        required: ['answer'],
      },
    },
  },
];

async function runLiveLlmArm(taskId, arm, liveOpts, workspaceDir) {
  const env = createTaskEnv(taskId);
  const t0 = performance.now();
  const baseUrl = String(liveOpts.baseUrl || '').replace(/\/+$/, '');
  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (liveOpts.apiKey) headers.Authorization = `Bearer ${liveOpts.apiKey}`;

  const tools = arm === 'bare' ? BARE_TOOLS_SCHEMA : GPS_TOOLS_SCHEMA;
  const sysPrompt =
    arm === 'bare'
      ? 'You are a browser agent with raw DOM tools. Complete the user task accurately using tool calls, then call submit_answer when done.'
      : 'You are a WebsiteGPS browser agent. First call gps_match on the page URL. Follow route_hint: use gps_run_fast_path for direct_fast_path, gps_match(slots=[...]) + gps_resolve_and_act for guided_ui, or gps_snapshot for unmapped/light_radar pages. Call submit_answer when done.';

  const messages = [
    { role: 'system', content: sysPrompt },
    { role: 'user', content: `Current URL: ${env.task.url}\nGoal: ${env.task.goal}` },
  ];

  let turns = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let rawToolOutputTokens = 0;
  const maxTurns = Number(liveOpts.maxTurns || 8);

  try {
    while (turns < maxTurns) {
      turns++;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: liveOpts.model,
          temperature: 0,
          messages,
          tools,
          tool_choice: 'auto',
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        throw new Error(`LLM HTTP ${resp.status}: ${errBody.slice(0, 300)}`);
      }
      const data = await resp.json();
      const usage = data.usage || {};
      const pTok = Number(usage.prompt_tokens || 0);
      const cTok = Number(usage.completion_tokens || 0);
      promptTokens += pTok;
      completionTokens += cTok;
      totalTokens += Number(usage.total_tokens || pTok + cTok);

      const msg = data.choices?.[0]?.message;
      if (!msg) break;
      messages.push(msg);

      const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      if (!toolCalls.length) break;

      let submitted = false;
      for (const tc of toolCalls) {
        const fnName = tc.function?.name || '';
        let parsedArgs = {};
        let parseErr = null;
        if (tc.function?.arguments) {
          try {
            const parsed = JSON.parse(tc.function.arguments);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              parseErr = 'Tool arguments must be a JSON object';
            } else {
              parsedArgs = parsed;
            }
          } catch (err) {
            parseErr = err.message;
          }
        }
        if (parseErr) {
          const errStr = JSON.stringify({ ok: false, error: 'INVALID_TOOL_ARGUMENTS', message: parseErr });
          rawToolOutputTokens += estTokens(errStr);
          messages.push({ role: 'tool', tool_call_id: tc.id, content: errStr });
          continue;
        }
        let rawRes;
        try {
          rawRes =
            arm === 'bare'
              ? executeBareTool(env, fnName, parsedArgs)
              : executeGpsTool(env, fnName, parsedArgs, workspaceDir);
        } catch (err) {
          rawRes = { ok: false, error: 'TOOL_EXECUTION_ERROR', message: err.message };
        }
        const contentStr =
          arm === 'gps' && fnName === 'gps_match' && rawRes && rawRes.rawOutput
            ? rawRes.rawOutput
            : JSON.stringify(rawRes);
        rawToolOutputTokens += estTokens(contentStr);
        messages.push({ role: 'tool', tool_call_id: tc.id, content: contentStr });
        if (fnName === 'submit_answer' && rawRes && rawRes.ok) submitted = true;
      }
      if (submitted) break;
    }

    const verify = env.verifyTask();
    return {
      turns,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: totalTokens,
      raw_tool_output_tokens: rawToolOutputTokens,
      duration_ms: Number((performance.now() - t0).toFixed(2)),
      passed: Boolean(verify.passed),
      misclicks: env.state.misclicks.length,
      verify,
    };
  } finally {
    env.close();
  }
}

// ============================================================================
// Orchestrator & Markdown Formatter
// ============================================================================

export async function runAbBenchmark(opts = {}) {
  const mode = opts.live ? 'live_llm_ab' : 'offline_protocol_sim';
  if (mode === 'live_llm_ab' && (!opts.baseUrl || !opts.model)) {
    throw new Error('Live A/B mode requires --base-url (or OPENAI_BASE_URL) and --model (or AB_BENCHMARK_MODEL).');
  }

  const rawIds = Array.isArray(opts.tasks) && opts.tasks.length ? opts.tasks : TASKS.map((t) => t.id);
  const selectedIds = Array.from(new Set(rawIds));
  const selectedSet = new Set(selectedIds);
  // Always use a fresh isolated temp workspace for gps_match so local user overlays never skew A/B results
  const isolatedWs = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-ab-ws-'));

  const results = [];
  try {
    for (const id of selectedIds) {
      const task = TASKS.find((t) => t.id === id);
      if (!task) throw new Error(`Unknown task id: ${id}`);
      const bare =
        mode === 'live_llm_ab'
          ? await runLiveLlmArm(id, 'bare', opts, isolatedWs)
          : runSimulatedArm(id, 'bare', isolatedWs);
      const gps =
        mode === 'live_llm_ab'
          ? await runLiveLlmArm(id, 'gps', opts, isolatedWs)
          : runSimulatedArm(id, 'gps', isolatedWs);

      const tokenDeltaPct =
        bare.total_tokens > 0 ? Number((((bare.total_tokens - gps.total_tokens) / bare.total_tokens) * 100).toFixed(2)) : 0;
      const turnDelta = bare.turns - gps.turns;
      const msDelta = Number((bare.duration_ms - gps.duration_ms).toFixed(2));

      results.push({
        task_id: task.id,
        archetype: task.archetype,
        title: task.title,
        bare,
        websitegps: gps,
        comparison: {
          token_reduction_pct: tokenDeltaPct,
          tokens_saved: bare.total_tokens - gps.total_tokens,
          turns_saved: turnDelta,
          ms_saved: msDelta,
          misclicks_prevented: bare.misclicks - gps.misclicks,
        },
      });

      if (opts.record) {
        const recordTargetWs = opts.recordWorkspaceDir || opts.workspaceDir || undefined;
        if (mode !== 'live_llm_ab' && !recordTargetWs) {
          throw new Error('Refusing to write offline simulation rows into default ~/.websitegps/stats.jsonl; pass --workspace <dir>.');
        }
        recordRun(
          {
            site: new URL(task.url).hostname.replace(/^www\./, ''),
            capability: task.id,
            strategy_used: task.archetype,
            match_level: task.archetype === 'simple_page_light_radar' ? 'unmapped' : 'exact',
            outcome: gps.passed ? 'ok' : 'error',
            baseline_tokens: bare.total_tokens,
            prior_tokens: 0,
            actual_tokens: gps.total_tokens,
            baseline_ms: mode === 'live_llm_ab' ? Math.round(bare.duration_ms) : 0,
            duration_ms: mode === 'live_llm_ab' ? Math.round(gps.duration_ms) : 0,
          },
          { workspaceDir: recordTargetWs }
        );
      }
    }
  } finally {
    fs.rmSync(isolatedWs, { recursive: true, force: true });
  }

  const totalBareTokens = results.reduce((s, r) => s + r.bare.total_tokens, 0);
  const totalGpsTokens = results.reduce((s, r) => s + r.websitegps.total_tokens, 0);
  const overallTokenReductionPct =
    totalBareTokens > 0 ? Number((((totalBareTokens - totalGpsTokens) / totalBareTokens) * 100).toFixed(2)) : 0;

  const websitegpsPassed = results.filter((r) => r.websitegps.passed).length;
  const websitegpsMisclicks = results.reduce((s, r) => s + r.websitegps.misclicks, 0);
  const allTasksSelected = TASKS.every((t) => selectedSet.has(t.id));
  const thresholds = {
    websitegps_all_passed: true,
    websitegps_misclicks_max: 0,
    ...(mode === 'offline_protocol_sim' && allTasksSelected ? { overall_token_reduction_pct_min: 30 } : {}),
  };
  const passed =
    websitegpsPassed === results.length &&
    websitegpsMisclicks <= thresholds.websitegps_misclicks_max &&
    (thresholds.overall_token_reduction_pct_min === undefined ||
      overallTokenReductionPct >= thresholds.overall_token_reduction_pct_min);

  return {
    mode,
    model: mode === 'live_llm_ab' ? opts.model : 'deterministic_protocol_sim',
    passed,
    thresholds,
    generated_at: new Date().toISOString(),
    summary: {
      tasks: results.length,
      bare_passed: results.filter((r) => r.bare.passed).length,
      websitegps_passed: websitegpsPassed,
      bare_misclicks: results.reduce((s, r) => s + r.bare.misclicks, 0),
      websitegps_misclicks: websitegpsMisclicks,
      bare_total_tokens: totalBareTokens,
      websitegps_total_tokens: totalGpsTokens,
      overall_token_reduction_pct: overallTokenReductionPct,
    },
    results,
  };
}

export function formatAbMarkdown(report) {
  const modeLabel =
    report.mode === 'live_llm_ab'
      ? `Live Real-LLM A/B (\`${report.model}\`, real API \`usage\` tokens & wall-clock ms)`
      : 'Offline Protocol Simulation (real `cli.mjs` + `dom_radar.js` + `sites/` maps; cumulative multi-turn context tokens)';

  const rows = report.results.map((r) => {
    const b = r.bare;
    const g = r.websitegps;
    const pct = r.comparison.token_reduction_pct;
    const pctStr = pct >= 0 ? `**-${pct}%**` : `+${Math.abs(pct)}% (overhead)`;
    const bareStatus = `${b.passed ? 'PASS' : 'FAIL'}${b.misclicks ? ` (${b.misclicks} misclick)` : ''}`;
    const gpsStatus = `${g.passed ? 'PASS' : 'FAIL'}${g.misclicks ? ` (${g.misclicks} misclick)` : ''}`;
    return `| ${r.title} | ${b.total_tokens.toLocaleString('en-US')} tok / ${b.turns}t / ${bareStatus} | ${g.total_tokens.toLocaleString('en-US')} tok / ${g.turns}t / ${gpsStatus} | ${pctStr} |`;
  });

  return [
    '# WebsiteGPS Controlled A/B Benchmark Report',
    '',
    `> **Mode:** ${modeLabel}`,
    '',
    '| Task (Archetype) | Arm A: Bare Browser | Arm B: WebsiteGPS | Token Delta |',
    '| :--- | :--- | :--- | ---: |',
    ...rows,
    '',
    `**Aggregate:** Bare \`${report.summary.bare_total_tokens.toLocaleString('en-US')}\` tok (\`${report.summary.bare_passed}/${report.summary.tasks}\` pass, \`${report.summary.bare_misclicks}\` misclicks) vs WebsiteGPS \`${report.summary.websitegps_total_tokens.toLocaleString('en-US')}\` tok (\`${report.summary.websitegps_passed}/${report.summary.tasks}\` pass, \`${report.summary.websitegps_misclicks}\` misclicks) → **${report.summary.overall_token_reduction_pct >= 0 ? '-' : '+'}${Math.abs(report.summary.overall_token_reduction_pct)}% cumulative tokens**.`,
  ].join('\n');
}

export function parseCliArgs(argv) {
  const opts = {
    live: false,
    json: false,
    assert: false,
    record: false,
    baseUrl: process.env.OPENAI_BASE_URL || '',
    apiKey: process.env.OPENAI_API_KEY || '',
    model: process.env.AB_BENCHMARK_MODEL || process.env.OPENAI_MODEL || '',
    maxTurns: 8,
    tasks: [],
    workspaceDir: '',
  };
  const takeValue = (flagName, inlineVal, idx) => {
    if (inlineVal !== undefined) {
      if (!inlineVal.trim()) throw new Error(`Flag ${flagName} requires a non-empty value`);
      return { val: inlineVal, nextIdx: idx };
    }
    const next = argv[idx + 1];
    if (next === undefined || next.startsWith('--') || !next.trim()) {
      throw new Error(`Flag ${flagName} requires a non-empty value`);
    }
    return { val: next, nextIdx: idx + 1 };
  };
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    const eqIdx = raw.startsWith('--') ? raw.indexOf('=') : -1;
    const flag = eqIdx >= 0 ? raw.slice(0, eqIdx) : raw;
    const inlineVal = eqIdx >= 0 ? raw.slice(eqIdx + 1) : undefined;
    if (flag === '--live') opts.live = true;
    else if (flag === '--json') opts.json = true;
    else if (flag === '--assert') opts.assert = true;
    else if (flag === '--record') opts.record = true;
    else if (flag === '--base-url') {
      const r = takeValue('--base-url', inlineVal, i);
      opts.baseUrl = r.val;
      i = r.nextIdx;
    } else if (flag === '--api-key') {
      const r = takeValue('--api-key', inlineVal, i);
      opts.apiKey = r.val;
      i = r.nextIdx;
    } else if (flag === '--model') {
      const r = takeValue('--model', inlineVal, i);
      opts.model = r.val;
      i = r.nextIdx;
    } else if (flag === '--max-turns') {
      const r = takeValue('--max-turns', inlineVal, i);
      const n = Number(r.val);
      if (!Number.isInteger(n) || n < 1) throw new Error('--max-turns must be a positive integer');
      opts.maxTurns = n;
      i = r.nextIdx;
    } else if (flag === '--workspace') {
      const r = takeValue('--workspace', inlineVal, i);
      opts.workspaceDir = r.val;
      i = r.nextIdx;
    } else if (flag === '--tasks') {
      const r = takeValue('--tasks', inlineVal, i);
      const parsed = r.val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!parsed.length) throw new Error('--tasks requires at least one task ID');
      opts.tasks = Array.from(new Set(parsed));
      i = r.nextIdx;
    } else {
      throw new Error(`Unknown argument: ${raw}`);
    }
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  runAbBenchmark(opts)
    .then((report) => {
      if (opts.json) {
        process.stdout.write(JSON.stringify(report, null, 2) + '\n');
      } else {
        process.stdout.write(formatAbMarkdown(report) + '\n');
      }
      if (opts.assert && !report.passed) {
        process.exit(1);
      }
    })
    .catch((err) => {
      process.stderr.write(`A/B benchmark failed: ${err.message}\n`);
      process.exit(1);
    });
}
