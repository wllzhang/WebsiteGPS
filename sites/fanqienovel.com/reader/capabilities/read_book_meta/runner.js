/**
 * Pure browser-native runner for fanqienovel.com/reader/read_book_meta.
 * Zero external dependencies; safe to evaluate in any browser tab.
 */
(function initFanqieReaderRunner(globalScope) {
  function textOf(sel) {
    const el = document.querySelector(sel);
    return el ? String(el.textContent || '').trim() : '';
  }

  function parseNumeric(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    const raw = String(val || '').replace(/,/g, '').trim();
    if (!raw) return 0;
    const wan = raw.match(/^([\d.]+)\s*万$/);
    if (wan) {
      const n = parseFloat(wan[1]) * 10000;
      return Number.isFinite(n) ? Math.round(n) : 0;
    }
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  }

  function readBookMeta(args = {}) {
    const state = globalScope.__INITIAL_STATE__;
    const page = state && state.page ? state.page : null;
    const info = (page && (page.bookInfo || page.detail)) || null;
    const targetBookId = String(args.book_id || '').trim();
    const stateBookId = info ? String(info.bookId || info.book_id || '').trim() : '';
    const idMatches = !targetBookId || !stateBookId || stateBookId === targetBookId;

    if (info && idMatches && (info.bookName || info.title)) {
      return {
        ok: true,
        strategy_used: 'page_state',
        fell_back_from: [],
        match_level: 'exact',
        data: {
          book_id: stateBookId || targetBookId,
          title: String(info.bookName || info.title || '').trim(),
          author: String(info.author || info.authorName || '').trim(),
          abstract: String(info.abstract || info.description || '').trim(),
          status: String(info.creationStatus || info.status || '').trim(),
          word_count: parseNumeric(info.wordNumber ?? info.wordCount ?? 0),
          chapter_count: parseNumeric(info.chapterTotal ?? info.chapterCount ?? 0),
        },
      };
    }
    const domRes = readBookMetaFromDom(args);
    domRes.fell_back_from = ['page_state'];
    return domRes;
  }

  function readBookMetaFromDom(args = {}) {
    const title = textOf('.info-name h1, main h1, h1');
    const author = textOf('.author-name-text, [data-testid="author-name"]');
    const abstract = textOf('.page-abstract-content, [data-testid="book-abstract"]');
    const status = textOf('.info-label-yellow, [data-testid="book-status"]');
    if (!title) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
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
      match_level: 'stable',
      data: {
        book_id: String(args.book_id || ''),
        title,
        author,
        abstract,
        status,
        word_count: 0,
        chapter_count: 0,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['fanqienovel.com/reader/read_book_meta'] = {
    readBookMeta,
    readBookMetaFromDom,
  };
})(typeof window !== 'undefined' ? window : globalThis);
