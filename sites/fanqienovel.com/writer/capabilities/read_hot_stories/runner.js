/**
 * Pure browser-native runner for fanqienovel.com/writer/read_hot_stories.
 * Zero external dependencies; strictly read-only; safe to evaluate in any writer tab.
 */
(function initFanqieHotStoriesRunner(globalScope) {
  const SOURCE_URL = 'https://fanqienovel.com/main/writer/inspiration?type=3';
  const DEFAULT_TABS = ['全部', '番茄高热', '渠道高热'];
  const MODULE_LABELS = {
    1: '番茄高热',
    2: '渠道高热',
  };

  function parseWordCount(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val) : 0;
    const raw = String(val || '').replace(/,/g, '').trim();
    if (!raw) return 0;
    const wan = raw.match(/([\d.]+)\s*万/);
    if (wan) {
      const n = parseFloat(wan[1]) * 10000;
      return Number.isFinite(n) ? Math.round(n) : 0;
    }
    const m = raw.match(/\d+(?:\.\d+)?/);
    return m ? Math.round(Number(m[0])) : 0;
  }

  function formatWordLabel(count) {
    if (!count || count <= 0) return '';
    if (count >= 10000) return `${(count / 10000).toFixed(1)} 万字`;
    return `${count} 字`;
  }

  function extractCategoryTags(rawCategory) {
    if (Array.isArray(rawCategory)) {
      return rawCategory
        .map((c) => (typeof c === 'string' ? c.trim() : String(c?.name || c?.label || '').trim()))
        .filter(Boolean);
    }
    const s = String(rawCategory || '').trim();
    if (!s) return [];
    return s.split(/[·・/|｜、]+/).map((t) => t.trim()).filter(Boolean);
  }

  function normalizeApiItem(item, index) {
    const tags = extractCategoryTags(item?.category);
    const wordCount = parseWordCount(item?.word_number ?? item?.word_count ?? 0);
    const mod = Number(item?.module || 0);
    const labels = [];
    if (MODULE_LABELS[mod]) labels.push(MODULE_LABELS[mod]);
    return {
      rank: index + 1,
      book_id: String(item?.book_id || '').trim(),
      title: String(item?.book_name || item?.title || '').trim(),
      author: String(item?.author || '').trim(),
      intro: String(item?.content || item?.abstract || '').trim(),
      category: tags.join('·'),
      tags,
      word_count: wordCount,
      words: formatWordLabel(wordCount),
      module: mod,
      labels,
      heat: labels.join('/') || '热门',
      thumb_url: String(item?.thumb_url || '').trim(),
    };
  }

  async function readHotStories(args = {}) {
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

    const filterType = Number.isInteger(args.type) ? args.type : 0;
    const maxItems = Number.isInteger(args.max_items) && args.max_items > 0 ? args.max_items : 0;
    const endpoint = `/api/author/short_article/douyin_hot_list/v0/?aid=2503&app_name=muye_novel&type=${encodeURIComponent(String(filterType))}`;

    try {
      const res = await fetch(endpoint, { credentials: 'include' });
      const text = await res.text();
      if (!res.ok) {
        const fallback = readHotStoriesFromDom(args);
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
            code: res.status === 401 || res.status === 403 ? 'AUTH_REQUIRED' : 'EVAL_ERROR',
            message: `douyin_hot_list returned HTTP ${res.status}`,
            body_head: text.slice(0, 240),
          },
        };
      }

      let payload;
      try {
        payload = JSON.parse(text);
      } catch (parseErr) {
        return {
          ok: false,
          strategy_used: 'page_fetch',
          fell_back_from: [],
          match_level: 'exact',
          error: {
            code: 'EVAL_ERROR',
            message: `Invalid JSON from douyin_hot_list: ${parseErr.message}`,
            body_head: text.slice(0, 240),
          },
        };
      }

      const rawList = Array.isArray(payload?.data?.item_list) ? payload.data.item_list : [];
      if (payload?.code !== 0 || rawList.length === 0) {
        const fallback = readHotStoriesFromDom(args);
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
            code: payload?.code === 401 || payload?.code === 403 ? 'AUTH_REQUIRED' : 'EMPTY_RESULT',
            message: `douyin_hot_list returned code=${payload?.code} with ${rawList.length} items`,
            body_head: text.slice(0, 240),
          },
        };
      }

      const normalized = rawList
        .map((item, idx) => normalizeApiItem(item, idx))
        .filter((s) => s.title.length > 0);
      const stories = maxItems > 0 ? normalized.slice(0, maxItems) : normalized;

      return {
        ok: true,
        strategy_used: 'page_fetch',
        fell_back_from: [],
        match_level: 'exact',
        data: {
          source_url: SOURCE_URL,
          filter_type: filterType,
          total_count: Number(payload?.data?.total_count || normalized.length),
          count: stories.length,
          tabs: DEFAULT_TABS.slice(),
          stories,
        },
      };
    } catch (err) {
      const fallback = readHotStoriesFromDom(args);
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
          message: `page_fetch failed for douyin_hot_list: ${err?.message || err}`,
          body_head: String(err?.stack || err || '').slice(0, 240),
        },
      };
    }
  }

  function readHotStoriesFromDom(args = {}) {
    const filterType = Number.isInteger(args.type) ? args.type : 0;
    const maxItems = Number.isInteger(args.max_items) && args.max_items > 0 ? args.max_items : 0;
    const doc = globalScope.document;
    if (!doc) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
        error: {
          code: 'EVAL_ERROR',
          message: 'Document is unavailable for DOM extraction',
        },
      };
    }

    const tabEls = Array.from(doc.querySelectorAll('.hot-story__category__item'));
    const tabs = tabEls.map((el) => String(el.textContent || '').trim()).filter(Boolean);
    const activeTabEl = tabEls.find((el) => /active|selected/i.test(String(el.className || '')));
    const activeTab = activeTabEl ? String(activeTabEl.textContent || '').trim() : tabs[0] || '全部';

    const cards = Array.from(doc.querySelectorAll('.hot-story-card'));
    const parsed = cards
      .map((card, idx) => {
        const q = (sel) => {
          const el = card.querySelector(sel);
          return el ? String(el.textContent || '').trim() : '';
        };
        const title = q('.hot-story-card__content__title');
        const category = q('.hot-story-card__content__extra__category');
        const words = q('.hot-story-card__content__extra__word-number');
        const labels = activeTab && activeTab !== '全部' ? [activeTab] : [];
        return {
          rank: idx + 1,
          book_id: '',
          title,
          author: q('.hot-story-card__content__author'),
          intro: q('.hot-story-card__content__brief'),
          category,
          tags: extractCategoryTags(category),
          word_count: parseWordCount(words),
          words,
          module: activeTab === '番茄高热' ? 1 : activeTab === '渠道高热' ? 2 : 0,
          labels,
          heat: labels.join('/') || '热门',
          thumb_url: '',
        };
      })
      .filter((s) => s.title.length > 0);

    if (parsed.length === 0) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
        error: {
          code: 'EMPTY_RESULT',
          message: 'No .hot-story-card items found in DOM',
        },
      };
    }

    const stories = maxItems > 0 ? parsed.slice(0, maxItems) : parsed;
    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'stable',
      data: {
        source_url: SOURCE_URL,
        filter_type: filterType,
        active_tab: activeTab,
        total_count: parsed.length,
        count: stories.length,
        tabs: tabs.length ? tabs : DEFAULT_TABS.slice(),
        stories,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['fanqienovel.com/writer/read_hot_stories'] = {
    readHotStories,
    readHotStoriesFromDom,
  };
})(typeof window !== 'undefined' ? window : globalThis);
