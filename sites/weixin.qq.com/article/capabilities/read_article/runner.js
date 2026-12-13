/**
 * Pure browser-native runner for weixin.qq.com/article/read_article.
 */
(function initWeixinArticleRunner(globalScope) {
  function textOf(sel) {
    const el = document.querySelector(sel);
    return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  }

  function readArticle() {
    const title = textOf('#activity-name');
    const account = textOf('#js_name');
    const publishTime = textOf('#publish_time');
    const contentEl = document.querySelector('#js_content');
    const content = contentEl
      ? String(contentEl.textContent || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .join('\n')
      : '';

    if (!title || !content) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'exact',
        error: { code: 'EMPTY_RESULT', message: 'WeChat article #activity-name or #js_content not found' },
      };
    }

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'exact',
      data: {
        title,
        account,
        publish_time: publishTime,
        content,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['weixin.qq.com/article/read_article'] = { readArticle };
})(typeof window !== 'undefined' ? window : globalThis);
