/**
 * Pure browser-native runner for weixin.qq.com/article/read_article.
 */
(function initWeixinArticleRunner(globalScope) {
  function textOf(sel) {
    const el = document.querySelector(sel);
    return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  }

  function extractStructuredParagraphs(rootEl) {
    if (!rootEl) return '';
    const blocks = Array.from(rootEl.querySelectorAll('p, section, h1, h2, h3, h4, li, blockquote, pre'));
    const leafBlocks = blocks.filter(
      (b) => !blocks.some((other) => other !== b && b.contains(other))
    );
    if (leafBlocks.length > 0) {
      const lines = leafBlocks
        .map((b) => String(b.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (lines.length > 0) return lines.join('\n');
    }
    return String(rootEl.textContent || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n');
  }

  function readArticle() {
    const bodyText = String((document.body && document.body.textContent) || '');
    const hasVerifyWall =
      Boolean(document.querySelector('#js_verify, .verify_container, .weui-msg__title')) &&
      /环境异常|验证|访问过于频繁|captcha/i.test(bodyText);
    if (hasVerifyWall || (!document.querySelector('#activity-name') && /环境异常/.test(bodyText))) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'exact',
        error: {
          code: 'SECURITY_BLOCK',
          message: 'WeChat article verification wall (环境异常) detected; halting without bypass',
        },
      };
    }

    const title = textOf('#activity-name');
    const account = textOf('#js_name');
    const publishTime = textOf('#publish_time');
    const contentEl = document.querySelector('#js_content');
    const content = extractStructuredParagraphs(contentEl);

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
