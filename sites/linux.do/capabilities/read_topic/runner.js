/**
 * Pure browser-native runner for linux.do/read_topic.
 */
(function initLinuxDoTopicRunner(globalScope) {
  function extractTopicIdFromLocation() {
    try {
      const path = String((globalScope.location && globalScope.location.pathname) || '');
      const match = path.match(/\/t\/(?:[^/]+\/)?(\d+)(?:\/\d+)?/);
      return match ? match[1] : '';
    } catch {
      return '';
    }
  }

  function readTopicFromDom(args = {}) {
    const limit = Math.max(1, Number(args.limit) || 10);
    const fellBackFrom = Array.isArray(args.fell_back_from) ? args.fell_back_from.slice() : [];
    const titleEl = document.querySelector('#topic-title h1 a.fancy-title, #topic-title .fancy-title');
    const title = titleEl ? String(titleEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
    if (!title) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: fellBackFrom,
        match_level: 'stable',
        error: { code: 'EMPTY_RESULT', message: 'LINUX DO topic title not found in DOM' },
      };
    }

    const categoryEl = document.querySelector('#topic-title .badge-category__name');
    const category = categoryEl ? String(categoryEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
    const tags = Array.from(document.querySelectorAll('#topic-title .discourse-tag'))
      .map((el) => String(el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const postBodies = Array.from(document.querySelectorAll('.topic-post article[data-post-id] .cooked'))
      .map((el) => String(el.innerText || el.textContent || '').trim())
      .filter(Boolean);

    const body = postBodies[0] || '';
    const replies = postBodies.slice(1, 1 + limit);

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: fellBackFrom,
      match_level: 'stable',
      data: {
        topic_id: String(args.topic_id || extractTopicIdFromLocation() || '').trim(),
        title,
        category,
        tags,
        body,
        replies,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['linux.do/read_topic'] = { readTopicFromDom };
})(typeof window !== 'undefined' ? window : globalThis);
