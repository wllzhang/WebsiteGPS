/**
 * Pure browser-native read-only runner for xiaohongshu.com/creator/read_creator_analytics.
 *
 * Live-verified HTTP 406 signing boundary:
 *  - Unsigned same-origin GET /api/galaxy/user/info and
 *    GET /api/galaxy/creator/home/personal_info succeed (HTTP 200).
 *  - Unsigned same-origin GET /api/galaxy/v2/creator/datacenter/account/base and
 *    GET /api/galaxy/creator/datacenter/note/analyze/list return HTTP 406
 *    ({"code":-1,"success":false}) because Xiaohongshu requires x-s/x-t signatures.
 *
 * Therefore this runner NEVER fires raw unsigned fetches at the 406 datacenter
 * endpoints. It reads identity via the two verified HTTP 200 endpoints and extracts
 * KPI overview cards (/new/home), the per-note analytics table (/statistics/data-analysis),
 * inspiration topics (/new/inspiration), and official events (/new/events) directly
 * from the rendered DOM.
 */
(function initXhsCreatorAnalyticsRunner(globalScope) {
  const SIGNED_406_ENDPOINTS = Object.freeze([
    '/api/galaxy/v2/creator/datacenter/account/base',
    '/api/galaxy/creator/datacenter/note/analyze/list',
  ]);

  const UNSIGNED_IDENTITY_ENDPOINTS = Object.freeze({
    userInfo: '/api/galaxy/user/info',
    personalInfo: '/api/galaxy/creator/home/personal_info',
  });

  function normText(value) {
    return String(value || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getPathname() {
    return typeof location !== 'undefined' && location && typeof location.pathname === 'string'
      ? location.pathname
      : '';
  }

  function isLoginPage() {
    const p = getPathname();
    return p === '/login' || p.startsWith('/login/') || p === '/creator/login' || p.startsWith('/creator/login/');
  }

  async function fetchUnsignedJson(endpoint) {
    if (typeof fetch !== 'function') {
      return { ok: false, status: 0, signing_required: false, error: 'fetch_unavailable' };
    }
    try {
      const resp = await fetch(endpoint, {
        method: 'GET',
        credentials: 'include',
        headers: { accept: 'application/json, text/plain, */*' },
      });
      let body = null;
      const text = await resp.text();
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      if (resp.status === 406 || (body && body.success === false && body.code === -1 && !resp.ok)) {
        return {
          ok: false,
          status: resp.status || 406,
          signing_required: true,
          fallback: 'dom_extract',
          body_head: normText(text).slice(0, 160),
        };
      }
      if (!resp.ok) {
        return {
          ok: false,
          status: resp.status,
          signing_required: false,
          body_head: normText(text).slice(0, 160),
        };
      }
      return { ok: true, status: resp.status, data: body };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        signing_required: false,
        error: err && err.message ? String(err.message) : String(err),
      };
    }
  }

  function extractHomeOverview() {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc) return { mounted: false, metrics: [], raw_cards: [] };

    const profileEl = doc.querySelector('.user-info');
    const wrappers = Array.from(doc.querySelectorAll('.home-card-wrapper'));
    const metrics = [];
    const rawCards = [];

    for (const wrapper of wrappers) {
      const text = normText(wrapper.textContent);
      if (!text) continue;
      rawCards.push(text.slice(0, 240));

      const cardNodes = Array.from(wrapper.querySelectorAll('[class*="card"], [class*="item"], li, .d-grid > div'));
      const seen = new Set();
      for (const node of cardNodes) {
        let lines = [];
        const children = Array.from(node.children || []);
        if (children.length >= 2 && children.length <= 4) {
          lines = children.map((child) => normText(child.textContent)).filter(Boolean);
        }
        if (lines.length < 2) {
          lines = String(node.innerText || '')
            .split(/\r?\n/)
            .map((line) => normText(line))
            .filter(Boolean);
        }
        if (lines.length < 2) {
          lines = String(node.textContent || '')
            .split(/\r?\n/)
            .map((line) => normText(line))
            .filter(Boolean);
        }
        if (lines.length < 2 || lines.length > 4) continue;
        const label = lines[0];
        const value = lines[1];
        if (!label || !value || label.length > 32 || value.length > 32) continue;
        if (!/[\d.%万亿kKmM-]/.test(value)) continue;
        const key = `${label}::${value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        metrics.push({
          label,
          value,
          delta: lines[2] || null,
        });
      }
    }

    return {
      mounted: Boolean(profileEl || wrappers.length > 0),
      profile_text: profileEl ? normText(profileEl.textContent) : '',
      card_count: wrappers.length,
      metrics,
      raw_cards: rawCards,
    };
  }

  function extractDataAnalysisTable(opts = {}) {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc) return { mounted: false, headers: [], rows: [], total_rows: 0 };

    const table =
      doc.querySelector('table.d-new-table.d-table-fixed') ||
      doc.querySelector('table.d-new-table') ||
      doc.querySelector('table');

    if (!table) {
      return { mounted: false, headers: [], rows: [], total_rows: 0 };
    }

    const headers = Array.from(table.querySelectorAll('thead th, thead td'))
      .map((cell) => normText(cell.textContent))
      .filter(Boolean);

    const limit = Number.isInteger(opts.page_size) && opts.page_size > 0 ? Math.min(opts.page_size, 200) : 50;
    const trNodes = Array.from(table.querySelectorAll('tbody tr'));
    const rows = [];

    for (let i = 0; i < trNodes.length && rows.length < limit; i++) {
      const cells = Array.from(trNodes[i].querySelectorAll('td')).map((td) => normText(td.textContent));
      if (cells.length === 0 || cells.every((c) => !c)) continue;
      const record = {};
      for (let ci = 0; ci < cells.length; ci++) {
        const key = headers[ci] || `col_${ci}`;
        record[key] = cells[ci];
      }
      rows.push({
        index: rows.length,
        title: cells[0] || '',
        cells,
        metrics: record,
      });
    }

    return {
      mounted: true,
      headers,
      rows,
      total_rows: trNodes.length,
    };
  }

  function extractInspirationTopics() {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc) return [];
    const container = doc.querySelector('.classic-topics-container');
    if (!container) return [];
    const directChildren = Array.from(container.children || []);
    const matched = Array.from(container.querySelectorAll('[class*="topic"], [class*="item"], li'));
    const items = matched.length > 0 ? matched : directChildren;
    const out = [];
    const seen = new Set();
    for (const el of items) {
      const text = normText(el.textContent);
      if (!text || text.length < 2 || seen.has(text)) continue;
      seen.add(text);
      out.push({ text: text.slice(0, 160) });
      if (out.length >= 50) break;
    }
    return out;
  }

  function extractEvents() {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc) return [];
    const cards = Array.from(doc.querySelectorAll('.card-box'));
    const out = [];
    for (const card of cards) {
      const text = normText(card.textContent);
      if (!text) continue;
      const link = card.querySelector('a[href]');
      out.push({
        text: text.slice(0, 200),
        href: link ? String(link.getAttribute('href') || '') : '',
      });
      if (out.length >= 50) break;
    }
    return out;
  }

  async function readIdentity() {
    if (isLoginPage()) {
      return {
        ok: false,
        strategy_used: 'page_fetch',
        fell_back_from: [],
        match_level: 'exact',
        error: {
          code: 'AUTH_REQUIRED',
          message: 'Xiaohongshu creator session redirected to login page',
        },
      };
    }

    const [userInfo, personalInfo] = await Promise.all([
      fetchUnsignedJson(UNSIGNED_IDENTITY_ENDPOINTS.userInfo),
      fetchUnsignedJson(UNSIGNED_IDENTITY_ENDPOINTS.personalInfo),
    ]);

    const identity = {
      user_info: userInfo.ok ? userInfo.data : null,
      personal_info: personalInfo.ok ? personalInfo.data : null,
      endpoints: {
        user_info: { ok: userInfo.ok, status: userInfo.status },
        personal_info: { ok: personalInfo.ok, status: personalInfo.status },
      },
    };

    return {
      ok: Boolean(userInfo.ok || personalInfo.ok),
      strategy_used: 'page_fetch',
      fell_back_from: [],
      match_level: 'exact',
      data: identity,
    };
  }

  async function readCreatorAnalytics(args = {}) {
    if (isLoginPage()) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'exact',
        error: {
          code: 'AUTH_REQUIRED',
          message: 'Xiaohongshu creator session redirected to login page',
        },
      };
    }

    const opts = args && typeof args === 'object' ? args : {};
    const domOnly = opts.domOnly === true;
    const includeNotes = opts.include_notes !== false;
    const includeInspiration = opts.include_inspiration !== false;
    const includeEvents = opts.include_events !== false;

    const identity = domOnly
      ? { user_info: null, personal_info: null, skipped: true }
      : (await readIdentity()).data;

    const overview = extractHomeOverview();
    const notesTable = includeNotes ? extractDataAnalysisTable({ page_size: opts.page_size }) : { mounted: false, headers: [], rows: [], total_rows: 0 };
    const inspirationTopics = includeInspiration ? extractInspirationTopics() : [];
    const events = includeEvents ? extractEvents() : [];

    const hasIdentity = Boolean(identity && (identity.user_info || identity.personal_info));
    const hasDomData = Boolean(overview.mounted || notesTable.mounted || inspirationTopics.length > 0 || events.length > 0);

    if (!hasIdentity && !hasDomData) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: domOnly ? [] : ['page_fetch'],
        match_level: 'stable',
        error: {
          code: 'EMPTY_RESULT',
          message: 'No Xiaohongshu creator analytics DOM or identity payload mounted on current page',
        },
      };
    }

    return {
      ok: true,
      strategy_used: hasDomData ? 'dom_extract' : 'page_fetch',
      fell_back_from: [],
      match_level: 'stable',
      data: {
        collected_at: new Date().toISOString(),
        pathname: getPathname(),
        identity,
        overview,
        notes: notesTable.rows,
        notes_table: notesTable,
        inspiration_topics: inspirationTopics,
        events,
        skipped_signed_endpoints: SIGNED_406_ENDPOINTS.slice(),
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['xiaohongshu.com/creator/read_creator_analytics'] = {
    SIGNED_406_ENDPOINTS,
    UNSIGNED_IDENTITY_ENDPOINTS,
    fetchUnsignedJson,
    readIdentity,
    extractHomeOverview,
    extractDataAnalysisTable,
    extractInspirationTopics,
    extractEvents,
    readCreatorAnalytics,
  };
})(typeof window !== 'undefined' ? window : globalThis);
