/**
 * Pure browser-native runner for youtube.com/www/read_video_meta.
 */
(function initYouTubeWatchRunner(globalScope) {
  function toNum(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function extractIdFromUrl() {
    try {
      const u = new URL(String((globalScope.location && globalScope.location.href) || ''));
      return String(u.searchParams.get('v') || '').trim();
    } catch {
      return '';
    }
  }

  function readVideoMeta(args = {}) {
    const reqId = String(args.video_id || extractIdFromUrl() || '').trim();
    const resp = globalScope.ytInitialPlayerResponse;
    const vd = resp && resp.videoDetails ? resp.videoDetails : null;
    const stateId = vd ? String(vd.videoId || '').trim() : '';
    const matches = !reqId || (Boolean(stateId) && stateId === reqId);

    if (vd && matches && vd.title) {
      return {
        ok: true,
        strategy_used: 'page_state',
        fell_back_from: [],
        match_level: 'exact',
        data: {
          video_id: stateId || reqId,
          title: String(vd.title).trim(),
          channel: String(vd.author || '').trim(),
          description: String(vd.shortDescription || '').trim(),
          duration_seconds: toNum(vd.lengthSeconds),
          views: toNum(vd.viewCount),
        },
      };
    }

    const domRes = readVideoMetaFromDom({ ...args, video_id: reqId });
    domRes.fell_back_from = ['page_state'];
    return domRes;
  }

  function readVideoMetaFromDom(args = {}) {
    const titleEl = document.querySelector('ytd-watch-metadata h1 yt-formatted-string, h1.ytd-watch-metadata');
    const channelEl = document.querySelector('ytd-channel-name a, #channel-name a');
    const title = titleEl ? String(titleEl.textContent || '').trim() : '';
    if (!title) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
        error: { code: 'EMPTY_RESULT', message: 'YouTube video title not found in state or DOM' },
      };
    }
    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'stable',
      data: {
        video_id: String(args.video_id || ''),
        title,
        channel: channelEl ? String(channelEl.textContent || '').trim() : '',
        description: '',
        duration_seconds: 0,
        views: 0,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['youtube.com/www/read_video_meta'] = { readVideoMeta, readVideoMetaFromDom };
})(typeof window !== 'undefined' ? window : globalThis);
