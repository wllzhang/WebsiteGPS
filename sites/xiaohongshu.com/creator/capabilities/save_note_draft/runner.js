/**
 * Pure browser-native page_bridge runner for xiaohongshu.com/creator/save_note_draft.
 * Handles closed-shadowRoot <xhs-publish-btn> host methods and Vue Pinia store fallback.
 */
(function initXhsCreatorBridgeRunner(globalScope) {
  async function triggerSaveDraftBridge() {
    const host = document.querySelector('xhs-publish-btn');
    if (host && typeof host._onSaveDraft === 'function') {
      try {
        const res = await host._onSaveDraft();
        return {
          ok: true,
          strategy_used: 'page_bridge',
          fell_back_from: [],
          match_level: 'exact',
          data: { bridge: 'closed_shadow_host', result: res ?? 'invoked' },
        };
      } catch (err) {
        return {
          ok: false,
          outcome: 'unknown',
          strategy_used: 'page_bridge',
          fell_back_from: [],
          match_level: 'exact',
          error: {
            code: 'EVAL_ERROR',
            message: `xhs-publish-btn._onSaveDraft failed after dispatch: ${err && err.message ? err.message : String(err)}`,
            body_head: String(err && err.message ? err.message : err).slice(0, 240),
          },
        };
      }
    }

    // Secondary bridge: Vue 3 Pinia store action (#app.__vue_app__.config.globalProperties.$pinia._s)
    const appEl = document.querySelector('#app');
    const pinia =
      appEl &&
      appEl.__vue_app__ &&
      appEl.__vue_app__.config &&
      appEl.__vue_app__.config.globalProperties &&
      appEl.__vue_app__.config.globalProperties.$pinia;
    if (pinia && pinia._s && typeof pinia._s.values === 'function') {
      for (const store of pinia._s.values()) {
        if (store && typeof store.saveDraft === 'function') {
          try {
            const res = await store.saveDraft();
            return {
              ok: true,
              strategy_used: 'page_bridge',
              fell_back_from: [],
              match_level: 'stable',
              data: { bridge: 'vue_pinia', result: res ?? 'invoked' },
            };
          } catch (err) {
            return {
              ok: false,
              outcome: 'unknown',
              strategy_used: 'page_bridge',
              fell_back_from: [],
              match_level: 'stable',
              error: {
                code: 'EVAL_ERROR',
                message: `Pinia saveDraft failed after dispatch: ${err && err.message ? err.message : String(err)}`,
                body_head: String(err && err.message ? err.message : err).slice(0, 240),
              },
            };
          }
        }
      }
    }

    return {
      ok: false,
      strategy_used: 'page_bridge',
      fell_back_from: [],
      match_level: 'stable',
      error: {
        code: 'EMPTY_RESULT',
        message: 'Neither <xhs-publish-btn>._onSaveDraft nor Vue Pinia saveDraft store action is available',
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['xiaohongshu.com/creator/save_note_draft'] = { triggerSaveDraftBridge };
})(typeof window !== 'undefined' ? window : globalThis);
