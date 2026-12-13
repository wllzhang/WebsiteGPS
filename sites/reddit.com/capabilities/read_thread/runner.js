/**
 * Pure browser-native runner for reddit.com/read_thread.
 */
(function initRedditThreadRunner(globalScope) {
  function extractSubredditFromLocation() {
    try {
      const m = String((globalScope.location && globalScope.location.pathname) || '').match(/^\/r\/([^/]+)/i);
      return m ? m[1] : '';
    } catch {
      return '';
    }
  }

  function readThreadFromDom(args = {}) {
    const limit = Math.max(1, Number(args.limit) || 10);
    const fellBackFrom = Array.isArray(args.fell_back_from) ? args.fell_back_from.slice() : [];
    const postEl = document.querySelector('shreddit-post');
    const attrTitle = postEl ? String(postEl.getAttribute('post-title') || '').trim() : '';
    const titleEl = document.querySelector('shreddit-post h1, shreddit-post [slot="title"], a.title');
    const title = attrTitle || (titleEl ? String(titleEl.textContent || '').trim() : '');
    if (!title) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: fellBackFrom,
        match_level: 'stable',
        error: { code: 'EMPTY_RESULT', message: 'Reddit post title not found in DOM' },
      };
    }
    const bodyEl = document.querySelector('shreddit-post [slot="text-body"], .expando .md');
    const topLevelShreddit = Array.from(document.querySelectorAll('shreddit-comment[depth="0"] [slot="comment"]'));
    const topLevelOld = Array.from(document.querySelectorAll('.nestedlisting > .comment > .entry .md'));
    const commentEls = topLevelShreddit.length
      ? topLevelShreddit
      : topLevelOld.length
        ? topLevelOld
        : Array.from(document.querySelectorAll('shreddit-comment [slot="comment"], .comment .md'));

    const comments = commentEls
      .map((el) => String(el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, limit);

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: fellBackFrom,
      match_level: 'stable',
      data: {
        title,
        subreddit: String(
          args.subreddit ||
            (postEl && postEl.getAttribute('subreddit-name')) ||
            extractSubredditFromLocation() ||
            ''
        ).trim(),
        body: bodyEl ? String(bodyEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
        comments,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['reddit.com/read_thread'] = { readThreadFromDom };
})(typeof window !== 'undefined' ? window : globalThis);
