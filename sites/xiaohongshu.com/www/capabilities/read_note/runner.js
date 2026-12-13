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
      const targetId = String(args.note_id || '');
      const entry = (targetId && rawMap[targetId]) || Object.values(rawMap)[0];
      const note = entry && (entry.note || entry);
      if (note && (note.title || note.desc)) {
        return {
          ok: true,
          strategy_used: 'page_state',
          fell_back_from: [],
          data: {
            note_id: String(note.noteId || targetId || ''),
            title: String(note.title || '').trim(),
            desc: String(note.desc || '').trim(),
            author: String((note.user && note.user.nickname) || '').trim(),
            tags: Array.isArray(note.tagList)
              ? note.tagList.map((t) => String((t && t.name) || t || '').trim()).filter(Boolean)
              : [],
          },
        };
      }
    }
    const domRes = readNoteFromDom(args);
    if (domRes.ok) {
      domRes.fell_back_from = ['page_state'];
    }
    return domRes;
  }

  function readNoteFromDom(args = {}) {
    const titleEl = document.querySelector('#detail-title, .note-detail-title, main h1');
    const descEl = document.querySelector('#detail-desc, .desc');
    const authorEl = document.querySelector('.author-wrapper .username, .author-wrapper a, [data-testid="note-author"]');
    const title = titleEl ? String(titleEl.textContent || '').trim() : '';
    const desc = descEl ? String(descEl.textContent || '').trim() : '';
    if (!title && !desc) {
      return {
        ok: false,
        error: { code: 'EMPTY_RESULT', message: 'Note title and description not found in DOM' },
      };
    }
    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      data: {
        note_id: String(args.note_id || ''),
        title: title || desc.slice(0, 60),
        desc,
        author: authorEl ? String(authorEl.textContent || '').trim() : '',
        tags: [],
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['xiaohongshu.com/www/read_note'] = { readNote, readNoteFromDom };
})(typeof window !== 'undefined' ? window : globalThis);
