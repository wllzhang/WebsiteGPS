/**
 * Pure browser-native runner for douyin.com/www/search_videos.
 *
 * Strategy (verified against OpenCLI douyin/search.js):
 *   Direct synthesis of `/aweme/v1/web/general/search/single/` fails without SPA-computed
 *   `a_bogus` / `msToken` signatures, whereas `<ul data-e2e="scroll-list"> li` already holds
 *   rendered result cards. Pin only stable hooks (`[data-e2e="scroll-list"] li`,
 *   `a[href*="/video/"]`) and classify leaf text nodes by shape (duration, count, @author, desc).
 */
(function initDouyinSearchRunner(globalScope) {
  function parseCount(text) {
    const raw = String(text || '').replace(/\s/g, '');
    const m = raw.match(/^(\d+(?:\.\d+)?)([万亿])?$/);
    if (!m) return null;
    const n = Number(m[1]);
    if (!Number.isFinite(n)) return null;
    if (m[2] === '万') return Math.round(n * 10000);
    if (m[2] === '亿') return Math.round(n * 100000000);
    return Math.round(n);
  }

  function isMetaToken(text) {
    if (!text) return true;
    if (text === '@' || text === '·') return true;
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(text)) return true;
    if (/^\d+(?:\.\d+)?[万亿]?$/.test(text)) return true;
    if (/^(合集|视频|作者|刚刚|今天|昨天|前天)$/.test(text)) return true;
    if (/^·?\s*\d+\s*(秒|分钟|小时|天|周|个月|月|年)前$/.test(text)) return true;
    if (/^·?\s*\d{4}[-/.年]\d{1,2}(?:[-/.月]\d{1,2}日?)?$/.test(text)) return true;
    return false;
  }

  function normalizeHref(rawHref, cardEl) {
    let href = String(rawHref || '').trim();
    if (!href && cardEl && typeof cardEl.id === 'string') {
      const m = cardEl.id.match(/^waterfall_item_(\d{6,})$/);
      if (m) href = `/video/${m[1]}`;
    }
    if (href.startsWith('//')) href = `https:${href}`;
    return href;
  }

  function isNonVideoRecommendationCard(cardEl, title, author, duration, explicitVideoHref) {
    if (explicitVideoHref) return false;
    const normalizedTitle = String(title || '').replace(/\s+/g, ' ').trim();
    const hasMedia = Boolean(cardEl.querySelector('img, video'));
    if (/^(相关搜索|大家都在搜|猜你想搜)(?:\s|$)/.test(normalizedTitle) && !duration && !author) {
      return true;
    }
    if (!hasMedia && !duration && !author) {
      return true;
    }
    return false;
  }

  function extractSearchCards(args = {}) {
    const limit = Math.max(1, Math.min(30, Number(args.limit) || 10));
    // Support both Douyin 2026 General tab masonry (`[id^='waterfall_item_']`)
    // and Video tab list (`[data-e2e='scroll-list'] li`), plus fixture fallback.
    let cards = Array.from(document.querySelectorAll("[id^='waterfall_item_']"));
    if (!cards.length) {
      cards = Array.from(document.querySelectorAll("[data-e2e='scroll-list'] li, [data-testid='search-video-card']"));
    }
    const items = [];

    for (const card of cards) {
      if (items.length >= limit) break;
      const explicitVideoLink = card.querySelector('a[href*="/video/"]');
      const link = explicitVideoLink || card.querySelector('a[href]');
      const explicitVideoHref = explicitVideoLink ? String(explicitVideoLink.getAttribute('href') || '').trim() : '';
      const href = normalizeHref(link ? link.getAttribute('href') : '', card);

      const titleEl = card.querySelector('[data-e2e="video-desc"], p, h2, h3');
      const authorEl = card.querySelector('[data-e2e="video-author-name"], .author-name');

      // Shape-based leaf extraction resilient to obfuscated Douyin CSS class churn
      const leaves = Array.from(card.querySelectorAll('span, div, p, a'))
        .filter((el) => el.childElementCount === 0)
        .map((el) => String(el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);

      let duration = '';
      let likes = 0;
      let author = authorEl ? String(authorEl.textContent || '').replace(/^@/, '').trim() : '';
      let descCandidate = '';

      for (let i = 0; i < leaves.length; i++) {
        const txt = leaves[i];
        if (!duration && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(txt)) {
          duration = txt;
          continue;
        }
        const cnt = parseCount(txt);
        if (cnt !== null && likes === 0) {
          likes = cnt;
          continue;
        }
        if (!author && txt === '@' && i + 1 < leaves.length && !isMetaToken(leaves[i + 1])) {
          author = leaves[i + 1].replace(/^@/, '').trim();
          i++;
          continue;
        }
        if (!author && txt.startsWith('@') && txt.length > 1) {
          author = txt.slice(1).trim();
          continue;
        }
        if (!isMetaToken(txt) && txt !== author && txt !== '@' + author && txt.length > descCandidate.length) {
          descCandidate = txt;
        }
      }

      const title =
        (titleEl ? String(titleEl.textContent || '').trim() : '') ||
        descCandidate ||
        String(card.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120);

      if (isNonVideoRecommendationCard(card, title, author, duration, explicitVideoHref)) {
        continue;
      }

      if (!title && !href) continue;
      items.push({
        title,
        author,
        likes,
        duration,
        href,
      });
    }

    if (!items.length) {
      const hasVerifyWall = Boolean(document.querySelector("#captcha_container, iframe[src*='verify']"));
      if (hasVerifyWall) {
        return {
          ok: false,
          strategy_used: 'dom_extract',
          fell_back_from: [],
          match_level: 'stable',
          error: { code: 'SECURITY_BLOCK', message: 'Douyin interactive verification wall detected; halting without bypass' },
        };
      }
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
        error: { code: 'EMPTY_RESULT', message: 'No Douyin search cards rendered in DOM' },
      };
    }

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'stable',
      data: { keyword: String(args.keyword || ''), items },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['douyin.com/www/search_videos'] = { extractSearchCards };
})(typeof window !== 'undefined' ? window : globalThis);
