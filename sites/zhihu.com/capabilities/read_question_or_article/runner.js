/**
 * Pure browser-native runner for zhihu.com/read_question_or_article.
 */
(function initZhihuRunner(globalScope) {
  function blockText(el) {
    if (!el) return '';
    const blocks = Array.from(el.querySelectorAll('p, li, h2, h3, h4, blockquote, pre'));
    const leaf = blocks.filter((n) => !blocks.some((o) => o !== n && n.contains(o)));
    if (leaf.length) {
      const lines = leaf
        .map((n) => String(n.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (lines.length) return lines.join('\n');
    }
    return String(el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function readZhihuContent(args = {}) {
    const limit = Math.max(1, Number(args.limit) || 5);
    const postTitle = document.querySelector('h1.Post-Title');
    if (postTitle) {
      const title = String(postTitle.textContent || '').trim();
      const body = blockText(document.querySelector('.Post-RichTextContainer, .RichText'));
      if (title && body) {
        return {
          ok: true,
          strategy_used: 'dom_extract',
          fell_back_from: [],
          match_level: 'exact',
          data: { kind: 'article', title, items: [body] },
        };
      }
    }

    const qTitle = document.querySelector('h1.QuestionHeader-title');
    if (qTitle) {
      const title = String(qTitle.textContent || '').trim();
      const scopedNodes = Array.from(
        document.querySelectorAll('.AnswerItem .RichContent-inner, .List-item .RichContent-inner')
      );
      const answerNodes = scopedNodes.length
        ? scopedNodes
        : Array.from(document.querySelectorAll('.RichContent-inner')).filter(
            (n) => !n.closest('.QuestionHeader-detail')
          );
      const answers = answerNodes
        .map((el) => blockText(el))
        .filter(Boolean)
        .slice(0, limit);
      if (title && answers.length) {
        return {
          ok: true,
          strategy_used: 'dom_extract',
          fell_back_from: [],
          match_level: 'exact',
          data: { kind: 'question', title, items: answers },
        };
      }
    }

    return {
      ok: false,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'exact',
      error: { code: 'EMPTY_RESULT', message: 'Zhihu question/article content not found in DOM' },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['zhihu.com/read_question_or_article'] = { readZhihuContent };
})(typeof window !== 'undefined' ? window : globalThis);
