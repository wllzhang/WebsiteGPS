/**
 * Pure browser-native runner for bilibili.com/www/read_video.
 */
(function initBilibiliReadVideoRunner(globalScope) {
  function toFiniteNum(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function readVideo(args = {}) {
    const state = globalScope.__INITIAL_STATE__;
    const vd = state && state.videoData ? state.videoData : null;
    const reqBv = String(args.bvid || '').trim();
    const stateBv = vd ? String(vd.bvid || '').trim() : '';
    const bvMatches = !reqBv || !stateBv || stateBv.toLowerCase() === reqBv.toLowerCase();

    if (vd && bvMatches && vd.title) {
      return {
        ok: true,
        strategy_used: 'page_state',
        fell_back_from: [],
        match_level: 'exact',
        data: {
          bvid: stateBv || reqBv,
          title: String(vd.title).trim(),
          author: String((vd.owner && vd.owner.name) || '').trim(),
          desc: String(vd.desc || '').trim(),
          views: toFiniteNum(vd.stat && vd.stat.view),
          likes: toFiniteNum(vd.stat && vd.stat.like),
        },
      };
    }

    const domRes = readVideoFromDom(args);
    domRes.fell_back_from = ['page_state'];
    return domRes;
  }

  function readVideoFromDom(args = {}) {
    const titleEl = document.querySelector('h1.video-title, [data-testid="video-title"], h1');
    const upEl = document.querySelector('.up-name, [data-testid="up-name"]');
    const descEl = document.querySelector('.basic-desc-info, .video-desc-container');
    const title = titleEl ? String(titleEl.textContent || '').trim() : '';
    if (!title) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
        error: { code: 'EMPTY_RESULT', message: 'Bilibili video title not found in hydration state or DOM' },
      };
    }
    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'stable',
      data: {
        bvid: String(args.bvid || ''),
        title,
        author: upEl ? String(upEl.textContent || '').trim() : '',
        desc: descEl ? String(descEl.textContent || '').trim() : '',
        views: 0,
        likes: 0,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['bilibili.com/www/read_video'] = { readVideo, readVideoFromDom };
})(typeof window !== 'undefined' ? window : globalThis);
