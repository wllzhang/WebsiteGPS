/**
 * Pure browser-native runner for fanqienovel.com/writer/read_writer_analytics.
 * Zero external dependencies; strictly read-only; safe to evaluate in any writer tab.
 */
(function initFanqieWriterAnalyticsRunner(globalScope) {
  function parseNum(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    const s = String(val ?? '')
      .trim()
      .replace(/[,，%]/g, '');
    if (!s || s === '-' || s === '--' || s === '—') return 0;
    const wan = s.match(/(-?\d+(?:\.\d+)?)\s*万/);
    if (wan) return parseFloat(wan[1]) * 10000;
    const m = s.match(/-?\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : 0;
  }

  function roundTo(n, digits = 2) {
    const f = Math.pow(10, digits);
    return Math.round(n * f) / f;
  }

  function utc8MidnightEpoch(year, monthIndex, day) {
    return Math.floor(Date.UTC(year, monthIndex, day) / 1000) - 8 * 3600;
  }

  function computeUtc8Dates() {
    const nowUtc8 = new Date(Date.now() + 8 * 3600 * 1000);
    const y = nowUtc8.getUTCFullYear();
    const m = nowUtc8.getUTCMonth();
    const d = nowUtc8.getUTCDate();
    const yesterday = utc8MidnightEpoch(y, m, d - 1);
    const monthStart = utc8MidnightEpoch(y, m, 1);
    const rolling12mStart = utc8MidnightEpoch(y, m - 11, 1);
    return { yesterday, monthStart, rolling12mStart };
  }

  async function fetchJson(url) {
    const res = await fetch(url, { credentials: 'include' });
    const text = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: res.status === 401 || res.status === 403 ? 'AUTH_REQUIRED' : 'EVAL_ERROR',
        body_head: text.slice(0, 240),
      };
    }
    try {
      const json = JSON.parse(text);
      return { ok: true, status: res.status, json, body_head: text.slice(0, 240) };
    } catch (err) {
      return {
        ok: false,
        status: res.status,
        code: 'EVAL_ERROR',
        message: err.message,
        body_head: text.slice(0, 240),
      };
    }
  }

  function parseOverview(commonData) {
    if (!commonData || typeof commonData !== 'object') return null;
    const rawCtr = parseNum(commonData.click_rate);
    const clickRatePct = rawCtr > 0 && rawCtr <= 1 ? roundTo(rawCtr * 100, 2) : roundTo(rawCtr, 2);
    return {
      show_count: Math.round(parseNum(commonData.show_count)),
      read_count: Math.round(parseNum(commonData.read_count)),
      click_rate: rawCtr,
      click_rate_pct: clickRatePct,
      douyin_read_popularity_score: parseNum(commonData.douyin_read_popularity_score),
      comment_count: Math.round(parseNum(commonData.comment_count)),
      digg_count: Math.round(parseNum(commonData.digg_count)),
      shelf_count: Math.round(parseNum(commonData.shelf_count)),
      show_count_increase: parseNum(commonData.show_count_increase),
      read_count_increase: parseNum(commonData.read_count_increase),
    };
  }

  function parseFunnel(byDateData) {
    if (!byDateData || typeof byDateData !== 'object') return {};
    const sumReads = parseNum(byDateData.yesterday_sum_read_count);
    const sum15s = parseNum(byDateData.yesterday_sum_read_count_15s);
    const sum30s = parseNum(byDateData.yesterday_sum_read_count_30s);
    const sum60s = parseNum(byDateData.yesterday_sum_read_count_60s);
    const sum100 = parseNum(byDateData.yesterday_sum_read_100_percent_count);

    const yReads = parseNum(byDateData.read_count);
    const y15s = parseNum(byDateData.read_count_15s);
    const y100 = parseNum(byDateData.read_100_percent_count);

    return {
      cumulative_reads: Math.round(sumReads),
      bounce_15s_rate_pct: sumReads > 0 ? roundTo(Math.max(0, ((sumReads - sum15s) * 100) / sumReads), 1) : null,
      retention_30s_pct: sumReads > 0 ? roundTo((sum30s * 100) / sumReads, 1) : null,
      retention_60s_pct: sumReads > 0 ? roundTo((sum60s * 100) / sumReads, 1) : null,
      completion_rate_pct: sumReads > 0 ? roundTo((sum100 * 100) / sumReads, 1) : null,
      yesterday_reads: Math.round(yReads),
      yesterday_bounce_15s_rate_pct:
        yReads > 0 ? roundTo(Math.max(0, ((yReads - y15s) * 100) / yReads), 1) : null,
      yesterday_completions: Math.round(y100),
    };
  }

  function normalizeWorkItem(it) {
    const multiTitle = Array.isArray(it?.multi_title) ? it.multi_title : [];
    const title = String(multiTitle[0] || it?.book_name || it?.title || '').trim();
    const categories = (Array.isArray(it?.category) ? it.category : [])
      .map((c) => (typeof c === 'string' ? c.trim() : String(c?.name || '').trim()))
      .filter(Boolean);
    return {
      book_id: String(it?.book_id || '').trim(),
      item_id: String(it?.item_id || '').trim(),
      title,
      categories,
      primary_category: categories[0] || '',
      read_count: Math.round(parseNum(it?.read_count)),
      word_count: Math.round(parseNum(it?.word_number)),
      sign_status: Number.isFinite(Number(it?.sign_status)) ? Number(it.sign_status) : null,
      sign_status_text: String(it?.sign_status_text || '').trim(),
      display_status: Number.isFinite(Number(it?.display_status)) ? Number(it.display_status) : null,
      create_time: it?.create_time ?? null,
      modify_time: it?.modify_time ?? null,
    };
  }

  function normalizeRejectionNotice(item) {
    const contentObj =
      item && typeof item.Content === 'object' && item.Content !== null
        ? item.Content
        : { title: '', content: String(item?.Content || '') };
    const title = String(contentObj.title || '').trim();
    const body = String(contentObj.content || '').replace(/\s+/g, ' ').trim();
    const combined = `${title} ${body}`.trim();
    if (!combined.includes('未通过')) return null;

    const bookMatch = combined.match(/《([^》]+)》/);
    const reasonMatch =
      combined.match(/(?:原因|理由|涉嫌|涉及)[：:\s]*([^。；\n]+)/) ||
      combined.match(/因[「“"]([^」”"]+)[」”"]/);
    return {
      msg_id: String(item?.MsgId || '').trim(),
      create_time: item?.CreateTime ?? null,
      title,
      book_title: bookMatch ? bookMatch[1].trim() : '',
      reason: reasonMatch ? reasonMatch[1].trim() : '',
      summary: combined.slice(0, 160),
    };
  }

  async function readWriterAnalytics(args = {}) {
    const loc = globalScope.location || {};
    if (loc.hostname && /(?:sso\.toutiao\.com|passport\.fanqienovel\.com)/i.test(loc.hostname)) {
      return {
        ok: false,
        strategy_used: 'page_fetch',
        fell_back_from: [],
        match_level: 'exact',
        error: {
          code: 'AUTH_REQUIRED',
          message: `Writer session redirected to auth host: ${loc.hostname}`,
        },
      };
    }

    const includeWorks = args.include_works !== false;
    const includeIncome = args.include_income !== false;
    const includeAudit = args.include_audit_notices !== false;
    const maxWorkPages =
      Number.isInteger(args.max_work_pages) && args.max_work_pages > 0 ? Math.min(args.max_work_pages, 50) : 15;
    const noticeLimit =
      Number.isInteger(args.notice_limit) && args.notice_limit > 0 ? Math.min(args.notice_limit, 50) : 20;

    const { yesterday, monthStart, rolling12mStart } = computeUtc8Dates();

    try {
      const [commonRes, byDateRes] = await Promise.all([
        fetchJson('/api/author/sa_stats/common/v0/?aid=2503&app_name=muye_novel'),
        fetchJson(
          `/api/author/sa_stats/by_date/v0/?aid=2503&app_name=muye_novel&start_date=${yesterday}&end_date=${yesterday}`
        ),
      ]);

      if (!commonRes.ok && commonRes.code === 'AUTH_REQUIRED') {
        return {
          ok: false,
          strategy_used: 'page_fetch',
          fell_back_from: [],
          match_level: 'exact',
          error: {
            code: 'AUTH_REQUIRED',
            message: 'Fanqie writer analytics endpoint returned unauthorized status',
            body_head: commonRes.body_head,
          },
        };
      }

      const commonData = commonRes.ok && commonRes.json?.code === 0 ? commonRes.json.data : null;
      const byDateData = byDateRes.ok && byDateRes.json?.code === 0 ? byDateRes.json.data : null;
      const overview = parseOverview(commonData);

      if (!overview) {
        const fallback = readWriterAnalyticsFromDom(args);
        if (fallback.ok) {
          fallback.fell_back_from = ['page_fetch'];
          return fallback;
        }
        return {
          ok: false,
          strategy_used: 'page_fetch',
          fell_back_from: [],
          match_level: 'exact',
          error: {
            code: 'EMPTY_RESULT',
            message: `sa_stats/common/v0 returned code=${commonRes.json?.code ?? 'error'}`,
            body_head: commonRes.body_head || '',
          },
        };
      }

      const funnel = parseFunnel(byDateData);

      // Optional works catalog pagination (page_count=20 is accepted without a_bogus)
      const works = { total_count: 0, fetched_count: 0, pages_fetched: 0, items: [] };
      if (includeWorks) {
        const seen = new Set();
        const pageSize = 20;
        for (let pageIdx = 0; pageIdx < maxWorkPages; pageIdx++) {
          const r = await fetchJson(`/api/author/short_article/list/v0/?page_index=${pageIdx}&page_count=${pageSize}`);
          if (!r.ok || r.json?.code !== 0 || !Array.isArray(r.json?.data?.item_list)) break;
          const total = Number(r.json.data.total_count || 0);
          if (total > works.total_count) works.total_count = total;
          works.pages_fetched += 1;
          const list = r.json.data.item_list;
          let added = 0;
          for (const rawItem of list) {
            const norm = normalizeWorkItem(rawItem);
            const key = norm.book_id || norm.item_id || norm.title;
            if (key && !seen.has(key)) {
              seen.add(key);
              works.items.push(norm);
              added += 1;
            }
          }
          if (list.length < pageSize || added === 0) break;
          if (works.total_count > 0 && works.items.length >= works.total_count) break;
        }
        works.fetched_count = works.items.length;
      }

      // Optional income metrics (current month + rolling 12-month window + signed count)
      const income = {
        month_income: null,
        rolling_12m_income: null,
        signed_works_count: null,
        monthly_series: [],
      };
      if (includeIncome) {
        const [curMonthRes, rollingRes, bookListRes] = await Promise.all([
          fetchJson(
            `/api/author/sa_income/book_monthly/v0/?aid=2503&app_name=muye_novel&book_id=0&start_date=${monthStart}&end_date=${monthStart}&pack_type=1`
          ),
          fetchJson(
            `/api/author/sa_income/book_monthly/v0/?aid=2503&app_name=muye_novel&book_id=0&start_date=${rolling12mStart}&end_date=${monthStart}&pack_type=1`
          ),
          fetchJson('/api/author/sa_income/book_list/v0/?aid=2503&app_name=muye_novel&page_count=1&page_index=0'),
        ]);
        if (curMonthRes.ok && curMonthRes.json?.code === 0 && curMonthRes.json.data) {
          income.month_income = roundTo(parseNum(curMonthRes.json.data.total), 2);
        }
        if (rollingRes.ok && rollingRes.json?.code === 0 && rollingRes.json.data) {
          income.rolling_12m_income = roundTo(parseNum(rollingRes.json.data.total), 2);
          const series = Array.isArray(rollingRes.json.data.income_monthly_list)
            ? rollingRes.json.data.income_monthly_list
            : [];
          income.monthly_series = series.map((entry) => ({
            month: String(entry?.month || ''),
            total: roundTo(parseNum(entry?.total), 2),
          }));
        }
        if (bookListRes.ok && bookListRes.json?.code === 0 && bookListRes.json.data) {
          income.signed_works_count = Math.round(parseNum(bookListRes.json.data.total_count));
        }
      }

      // Optional audit notices (source_type_list=5 -> 审核提醒)
      const audit_notices = { total_fetched: 0, rejected_count: 0, rejected: [] };
      if (includeAudit) {
        const nRes = await fetchJson(
          `/reading/msgapi/getnotification/v0/?aid=2503&app_name=muye_novel&offset=0&count=${noticeLimit}&max_msg_id=null&direction=0&source_type_list=5`
        );
        if (nRes.ok && nRes.json?.code === 0 && Array.isArray(nRes.json?.data?.data)) {
          const list = nRes.json.data.data;
          audit_notices.total_fetched = list.length;
          for (const item of list) {
            const rej = normalizeRejectionNotice(item);
            if (rej) audit_notices.rejected.push(rej);
          }
          audit_notices.rejected_count = audit_notices.rejected.length;
        }
      }

      return {
        ok: true,
        strategy_used: 'page_fetch',
        fell_back_from: [],
        match_level: 'exact',
        data: {
          collected_at: new Date().toISOString(),
          overview,
          funnel,
          income,
          works,
          audit_notices,
        },
      };
    } catch (err) {
      const fallback = readWriterAnalyticsFromDom(args);
      if (fallback.ok) {
        fallback.fell_back_from = ['page_fetch'];
        return fallback;
      }
      return {
        ok: false,
        strategy_used: 'page_fetch',
        fell_back_from: [],
        match_level: 'exact',
        error: {
          code: 'EVAL_ERROR',
          message: `readWriterAnalytics failed: ${err?.message || err}`,
          body_head: String(err?.stack || err || '').slice(0, 240),
        },
      };
    }
  }

  function readWriterAnalyticsFromDom() {
    const doc = globalScope.document;
    if (!doc) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
        error: {
          code: 'EVAL_ERROR',
          message: 'Document unavailable for DOM extraction',
        },
      };
    }

    const rawOverview = {};
    const kpiCards = Array.from(doc.querySelectorAll('.story-core-data-list-item'));
    for (const card of kpiCards) {
      const label = String(card.querySelector('.overview-card-title')?.textContent || '').trim();
      const val = String(card.querySelector('.overview-card-data')?.textContent || '').trim();
      if (label && val) rawOverview[label] = val;
    }

    const income = { month_income: null, rolling_12m_income: null, signed_works_count: null, monthly_series: [] };
    const summaryItems = Array.from(doc.querySelectorAll('.short-income-sign-summary .summary-item'));
    for (const item of summaryItems) {
      const title = String(item.querySelector('.summary-item-title')?.textContent || '').trim();
      const lines = String(item.textContent || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const valLine = lines.find((ln) => ln !== title && /\d/.test(ln)) || '';
      if (title.includes('本月稿费') && valLine) income.month_income = roundTo(parseNum(valLine), 2);
      if (title.includes('累计稿费') && valLine) income.rolling_12m_income = roundTo(parseNum(valLine), 2);
    }

    const hasOverview = Object.keys(rawOverview).length > 0;
    const hasIncome = income.month_income !== null || income.rolling_12m_income !== null;
    if (!hasOverview && !hasIncome) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
        error: {
          code: 'EMPTY_RESULT',
          message: 'No short-data KPI cards or short-income summary blocks found in DOM',
        },
      };
    }

    const overview = {
      show_count: Math.round(parseNum(rawOverview['总展现量'])),
      read_count: Math.round(parseNum(rawOverview['总阅读量'])),
      click_rate_pct: roundTo(parseNum(rawOverview['点击率']), 2),
      douyin_read_popularity_score: parseNum(rawOverview['集团渠道热度']),
      comment_count: Math.round(parseNum(rawOverview['评论数'])),
      digg_count: Math.round(parseNum(rawOverview['点赞数'])),
      shelf_count: Math.round(parseNum(rawOverview['总加入书架量'])),
      raw_labels: rawOverview,
    };

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'stable',
      data: {
        collected_at: new Date().toISOString(),
        overview,
        funnel: {},
        income,
        works: { total_count: 0, fetched_count: 0, pages_fetched: 0, items: [] },
        audit_notices: { total_fetched: 0, rejected_count: 0, rejected: [] },
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['fanqienovel.com/writer/read_writer_analytics'] = {
    readWriterAnalytics,
    readWriterAnalyticsFromDom,
  };
})(typeof window !== 'undefined' ? window : globalThis);
