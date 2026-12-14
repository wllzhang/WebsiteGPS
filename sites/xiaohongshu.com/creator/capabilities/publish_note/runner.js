/**
 * Pure browser-native page_bridge runner for xiaohongshu.com/creator/publish_note.
 *
 * Verified against live Xiaohongshu creator pages (2026-12 Wave 2A):
 *  - Pre-upload landing (/publish/publish) has 0/8 form locators mounted and returns EMPTY_RESULT
 *    until media upload triggers the lazy-mounted editor (?from=tab_switch).
 *  - Live creator pages currently expose `has_pinia: false` (`store_ids: []`), so this bridge
 *    degrades cleanly to DOM-only `match_level: "stable"` while still honoring Pinia auth state
 *    when present.
 *  - Probes live `<xhs-publish-btn>` closed-shadowRoot host presence and clickable
 *    `.tiptap.ProseMirror a.tiptap-topic` tags so callers can verify editor readiness before
 *    triggering `role:button[name="暂存离开"]` via native browser accessibility click.
 */
(function initXhsCreatorBridgeRunner(globalScope) {
  function getPiniaStores() {
    const appEl = document.querySelector('#app');
    const pinia =
      appEl &&
      appEl.__vue_app__ &&
      appEl.__vue_app__.config &&
      appEl.__vue_app__.config.globalProperties &&
      appEl.__vue_app__.config.globalProperties.$pinia;
    return pinia && pinia._s && typeof pinia._s.get === 'function' ? pinia._s : null;
  }

  function safeClone(value) {
    try {
      return JSON.parse(JSON.stringify(value === undefined ? null : value));
    } catch {
      return null;
    }
  }

  function probeCreatorBridge() {
    const stores = getPiniaStores();
    const userStore = stores ? stores.get('user') : null;
    const loggedIn = userStore ? safeClone(userStore.loggedIn) : null;
    const onLoginPage = typeof location !== 'undefined' && String(location.pathname || '').startsWith('/login');
    if (loggedIn === false || onLoginPage) {
      return {
        ok: false,
        strategy_used: 'page_bridge',
        fell_back_from: [],
        match_level: 'exact',
        error: {
          code: 'AUTH_REQUIRED',
          message: 'Xiaohongshu creator session is not logged in',
        },
      };
    }

    const host = document.querySelector('xhs-publish-btn');
    const titleInput = document.querySelector('input.d-text[placeholder*="填写标题"], input[placeholder*="填写标题"]');
    const editor = document.querySelector('div.tiptap.ProseMirror');
    const topicNodes = editor ? Array.from(editor.querySelectorAll('a.tiptap-topic')) : [];
    const topics = topicNodes.map((a) => String(a.textContent || '').trim()).filter(Boolean);

    if (!host && !titleInput && !editor && !stores) {
      return {
        ok: false,
        strategy_used: 'page_bridge',
        fell_back_from: [],
        match_level: 'stable',
        error: {
          code: 'EMPTY_RESULT',
          message: 'Xiaohongshu creator publish editor surface is not mounted yet',
        },
      };
    }

    return {
      ok: true,
      strategy_used: 'page_bridge',
      fell_back_from: [],
      match_level: stores ? 'exact' : 'stable',
      data: {
        has_pinia: Boolean(stores),
        store_ids: stores ? Array.from(stores.keys()) : [],
        has_closed_publish_host: Boolean(host),
        has_title_input: Boolean(titleInput),
        has_tiptap_editor: Boolean(editor),
        tiptap_topic_count: topics.length,
        tiptap_topics: topics,
        recommended_draft_locator: { type: 'role_name', role: 'button', name: '暂存离开' },
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['xiaohongshu.com/creator/publish_note'] = {
    probeCreatorBridge,
  };
})(typeof window !== 'undefined' ? window : globalThis);
