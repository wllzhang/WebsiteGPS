/**
 * Pure browser-native runner for douyin.com/www/search_videos.
 */
(function initDouyinSearchRunner(globalScope) {
  function extractSearchCards(args = {}) {
    const limit = Math.max(1, Number(args.limit) || 10);
    const cards = Array.from(document.querySelectorAll("[data-e2e='scroll-list'] li, [data-testid='search-video-card']"));
    const items = [];
    for (const card of cards) {
      if (items.length >= limit) break;
      const link = card.querySelector('a[href*="/video/"], a[href]');
      const titleEl = card.querySelector('p, [data-e2e="video-desc"], h2, h3');
      const authorEl = card.querySelector('[data-e2e="video-author-name"], .author-name');
      const title = titleEl ? String(titleEl.textContent || '').trim() : String(card.textContent || '').trim().slice(0, 120);
      if (!title && !link) continue;
      items.push({
        title,
        author: authorEl ? String(authorEl.textContent || '').trim() : '',
        href: link ? link.getAttribute('href') || '' : '',
      });
    }
    if (!items.length) {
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
