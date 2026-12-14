/**
 * Pure browser-native runner for xiaohongshu.com/www/read_note.
 */
(function initXhsReadNoteRunner(globalScope) {
  function unwrap(v) {
    if (v && typeof v === 'object') {
      if ('_rawValue' in v) return v._rawValue;
      if ('value' in v && Object.keys(v).length <= 3) return v.value;
    }
    return v;
  }

  function readNote(args = {}) {
    const state = globalScope.__INITIAL_STATE__;
    const noteStore = state && state.note ? state.note : null;
    const rawMap = noteStore ? unwrap(noteStore.noteDetailMap) : null;
    if (rawMap && typeof rawMap === 'object') {
      const targetId = String(args.note_id || '').trim();
      const rawEntry = targetId ? rawMap[targetId] : Object.values(rawMap)[0];
      const entry = unwrap(rawEntry);
      const note = unwrap(entry && (entry.note || entry));
      if (note && (note.title || note.desc)) {
        const desc = String(note.desc || '').trim();
        const title = String(note.title || '').trim() || desc.slice(0, 60);
        return {
          ok: true,
          strategy_used: 'page_state',
          fell_back_from: [],
          match_level: 'exact',
          data: {
            note_id: String(note.noteId || targetId || ''),
            title,
            desc,
            author: String((note.user && note.user.nickname) || '').trim(),
            tags: Array.isArray(note.tagList)
              ? note.tagList.map((t) => String((t && t.name) || t || '').trim()).filter(Boolean)
              : [],
          },
        };
      }
    }
    const domRes = readNoteFromDom(args);
    domRes.fell_back_from = ['page_state'];
    return domRes;
  }

  function readNoteFromDom(args = {}) {
    const scope = document.querySelector('#noteContainer') || document;
    const titleEl =
      scope.querySelector('#detail-title, .note-detail-title') ||
      document.querySelector('#detail-title, .note-detail-title, main h1');
    const descEl = scope.querySelector('#detail-desc, .desc') || document.querySelector('#detail-desc, .desc');
    const authorEl =
      scope.querySelector('.author-wrapper .username, .author-wrapper a.name, .author-wrapper .info a') ||
      document.querySelector('.author-wrapper .username, .author-wrapper a, [data-testid="note-author"]');
    const title = titleEl ? String(titleEl.textContent || '').trim() : '';
    const desc = descEl ? String(descEl.textContent || '').trim() : '';
    const rawTagEls = scope.querySelectorAll('a#hash-tag, a.tag');
    const tagEls = rawTagEls.length ? rawTagEls : document.querySelectorAll('a#hash-tag, a.tag');
    const tags = Array.from(tagEls)
      .map((el) => String(el.textContent || '').replace(/^#/, '').trim())
      .filter(Boolean);
    if (!title && !desc) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
        error: { code: 'EMPTY_RESULT', message: 'Note title and description not found in DOM' },
      };
    }
    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'stable',
      data: {
        note_id: String(args.note_id || ''),
        title: title || desc.slice(0, 60),
        desc,
        author: authorEl ? String(authorEl.textContent || '').trim() : '',
        tags: Array.from(new Set(tags)),
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['xiaohongshu.com/www/read_note'] = { readNote, readNoteFromDom };
})(typeof window !== 'undefined' ? window : globalThis);
