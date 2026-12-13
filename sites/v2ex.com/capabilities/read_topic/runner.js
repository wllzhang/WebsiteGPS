/**
 * Pure browser-native runner for v2ex.com/read_topic.
 */
(function initV2exTopicRunner(globalScope) {
  function extractTopicIdFromLocation() {
    try {
      const m = String((globalScope.location && globalScope.location.pathname) || '').match(/\/t\/(\d+)/);
      return m ? m[1] : '';
    } catch {
      return '';
    }
  }

  function readTopic(args = {}) {
    const limit = Math.max(1, Number(args.limit) || 20);
    const titleEl = document.querySelector('.header h1');
    const title = titleEl ? String(titleEl.textContent || '').trim() : '';
    if (!title) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'exact',
        error: { code: 'EMPTY_RESULT', message: 'V2EX topic .header h1 not found' },
      };
    }
    const bodyEl = document.querySelector('.topic_content');
    const replies = Array.from(document.querySelectorAll('.reply_content'))
      .map((el) => String(el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, limit);

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'exact',
      data: {
        topic_id: String(args.topic_id || extractTopicIdFromLocation() || ''),
        title,
        body: bodyEl ? String(bodyEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
        replies,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['v2ex.com/read_topic'] = { readTopic };
})(typeof window !== 'undefined' ? window : globalThis);
