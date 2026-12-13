/**
 * Pure browser-native runner for reddit.com/read_thread.
 */
(function initRedditThreadRunner(globalScope) {
  function readThreadFromDom(args = {}) {
    const limit = Math.max(1, Number(args.limit) || 10);
    const postEl = document.querySelector('shreddit-post');
    const titleEl = document.querySelector('shreddit-post h1, [slot="title"], a.title');
    const title =
      (postEl && postEl.getAttribute('post-title')) ||
      (titleEl ? String(titleEl.textContent || '').trim() : '');
    if (!title) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
        error: { code: 'EMPTY_RESULT', message: 'Reddit post title not found in DOM' },
      };
    }
    const bodyEl = document.querySelector('shreddit-post [slot="text-body"], .expando .md');
    const commentEls = Array.from(document.querySelectorAll('shreddit-comment [slot="comment"], .comment .md')).slice(0, limit);
    const comments = commentEls
      .map((el) => String(el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'stable',
      data: {
        title: String(title).trim(),
        subreddit: String(args.subreddit || (postEl && postEl.getAttribute('subreddit-name')) || '').trim(),
        body: bodyEl ? String(bodyEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
        comments,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['reddit.com/read_thread'] = { readThreadFromDom };
})(typeof window !== 'undefined' ? window : globalThis);
