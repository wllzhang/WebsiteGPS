/**
 * Pure browser-native runner for fanqienovel.com/reader/read_book_meta.
 * Zero external dependencies; safe to evaluate in any browser tab.
 */
(function initFanqieReaderRunner(globalScope) {
  function textOf(sel) {
    const el = document.querySelector(sel);
    return el ? String(el.textContent || '').trim() : '';
  }

  function readBookMeta(args = {}) {
    const state = globalScope.__INITIAL_STATE__;
    const page = state && state.page ? state.page : null;
    const info = (page && (page.bookInfo || page.detail)) || null;
    if (info && (info.bookName || info.title)) {
      return {
        ok: true,
        strategy_used: 'page_state',
        fell_back_from: [],
        data: {
          book_id: String(info.bookId || args.book_id || ''),
          title: String(info.bookName || info.title || '').trim(),
          author: String(info.author || info.authorName || '').trim(),
          abstract: String(info.abstract || info.description || '').trim(),
          word_count: Number(info.wordNumber || info.wordCount || 0),
        },
      };
    }
    const domRes = readBookMetaFromDom(args);
    if (domRes.ok) {
      domRes.fell_back_from = ['page_state'];
    }
    return domRes;
  }

  function readBookMetaFromDom(args = {}) {
    const title = textOf('.info-name h1, main h1, h1');
    const author = textOf('.author-name-text, [data-testid="author-name"]');
    const abstract = textOf('.page-abstract-content, [data-testid="book-abstract"]');
    if (!title) {
      return {
        ok: false,
        error: {
          code: 'EMPTY_RESULT',
          message: 'Book title not found in hydration state or DOM',
        },
      };
    }
    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      data: {
        book_id: String(args.book_id || ''),
        title,
        author,
        abstract,
        word_count: 0,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['fanqienovel.com/reader/read_book_meta'] = {
    readBookMeta,
    readBookMetaFromDom,
  };
})(typeof window !== 'undefined' ? window : globalThis);
