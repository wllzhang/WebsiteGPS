/**
 * Pure browser-native read-only runner for google.com/flow/inspect_project.
 * Zero Node/Playwright dependencies; never mutates DOM or spends credits.
 */
(function initGoogleFlowInspectRunner(globalScope) {
  function cleanText(val) {
    return String(val || '').replace(/\s+/g, ' ').trim();
  }

  function parseRouteIds(pathname) {
    const p = String(pathname || '');
    const m = p.match(/\/project\/([^/?#]+)(?:\/edit\/([^/?#]+))?/);
    return {
      projectId: m ? decodeURIComponent(m[1]) : '',
      editId: m && m[2] ? decodeURIComponent(m[2]) : '',
    };
  }

  function parseCreditInteger(text) {
    const m = cleanText(text).match(/(\d+)\s*(?:credits?\b|个?点数|积分|クレジット|ポイント)/i);
    return m ? Number.parseInt(m[1], 10) : null;
  }

  function findEditHref(tileEl) {
    if (!tileEl) return null;
    const inner = tileEl.querySelector('a[href*="/edit/"]');
    if (inner && inner.getAttribute('href')) return inner.getAttribute('href');
    const outer = typeof tileEl.closest === 'function' ? tileEl.closest('a[href*="/edit/"]') : null;
    if (outer && outer.getAttribute('href')) return outer.getAttribute('href');
    return null;
  }

  function inspectProject(args = {}) {
    const includeAssets = args.include_assets !== false;
    const maxAssets = Number.isInteger(args.max_assets) && args.max_assets >= 0 ? args.max_assets : 50;

    const loc = globalScope.location || {};
    const host = String(loc.hostname || '').toLowerCase();
    const pathname = String(loc.pathname || '');

    if (host === 'accounts.google.com') {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'exact',
        error: {
          code: 'AUTH_REQUIRED',
          message: 'Redirected to accounts.google.com Sign-In.',
        },
      };
    }

    const bodyText = cleanText(document.body && document.body.textContent ? document.body.textContent : '');
    if (
      pathname.startsWith('/sorry') ||
      /\bunusual traffic\b|\bverify you are human\b/i.test(bodyText)
    ) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'exact',
        error: {
          code: 'SECURITY_BLOCK',
          message: 'Google unusual-activity or CAPTCHA verification wall detected.',
        },
      };
    }

    const { projectId, editId } = parseRouteIds(pathname);

    const videoCanvasEl = document.querySelector('flow-scene-editor-canvas video.video-canvas, flow-scene-builder video');
    const editorShellEl = document.querySelector('flow-scene-builder, flow-editor-dispatcher, flow-editor-header');
    const promptBoxEl = document.querySelector('flow-prompt-box');
    const projectPageEl = document.querySelector('flow-project-page, flow-image-tile, flow-video-tile');

    const isAssetEdit = Boolean(editId || videoCanvasEl || editorShellEl);
    const isProjectCanvas = !isAssetEdit && Boolean(promptBoxEl || projectPageEl);

    if (!isAssetEdit && !isProjectCanvas) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'exact',
        error: {
          code: 'EMPTY_RESULT',
          message: 'Google Flow project_canvas or asset_edit DOM markers not mounted.',
        },
      };
    }

    const settingsBtn = document.querySelector('flow-prompt-box button.settings-trigger-button');
    const settingsSummary = settingsBtn ? cleanText(settingsBtn.textContent) : '';

    const creditEl = document.querySelector('.cdk-overlay-pane span.credit-cost-label, span.credit-cost-label');
    const creditPreviewText = creditEl ? cleanText(creditEl.textContent) : '';
    const creditCost = creditPreviewText ? parseCreditInteger(creditPreviewText) : null;

    const imageTiles = Array.from(document.querySelectorAll('flow-image-tile'));
    const videoTiles = Array.from(document.querySelectorAll('flow-video-tile'));

    const assets = [];
    const seenEditHrefs = new Set();

    if (includeAssets && maxAssets > 0) {
      for (const tile of imageTiles) {
        if (assets.length >= maxAssets) break;
        const img = tile.querySelector('img.image, img');
        const editHref = findEditHref(tile);
        if (editHref) seenEditHrefs.add(editHref);
        assets.push({
          kind: 'image',
          media_id: (img && img.getAttribute('data-media-id')) || tile.getAttribute('data-media-id') || null,
          thumbnail_src: (img && (img.getAttribute('src') || img.src)) || '',
          alt: (img && img.getAttribute('alt')) || '',
          has_play_icon: false,
          edit_href: editHref,
        });
      }

      for (const tile of videoTiles) {
        if (assets.length >= maxAssets) break;
        const img = tile.querySelector('img.thumbnail, img');
        const icons = Array.from(tile.querySelectorAll('mat-icon'));
        const hasPlayIcon = icons.some((ic) => /play_circle|play_arrow/i.test(cleanText(ic.textContent)));
        const editHref = findEditHref(tile);
        if (editHref) seenEditHrefs.add(editHref);
        assets.push({
          kind: 'video',
          media_id: (img && img.getAttribute('data-media-id')) || tile.getAttribute('data-media-id') || null,
          thumbnail_src: (img && (img.getAttribute('src') || img.src)) || '',
          alt: (img && img.getAttribute('alt')) || '',
          has_play_icon: hasPlayIcon,
          edit_href: editHref,
        });
      }

      // Also collect any standalone /edit/ anchor links not already captured via tiles
      const extraEditLinks = Array.from(document.querySelectorAll('a[href*="/edit/"]'));
      for (const link of extraEditLinks) {
        if (assets.length >= maxAssets) break;
        const href = link.getAttribute('href') || '';
        if (!href || seenEditHrefs.has(href)) continue;
        seenEditHrefs.add(href);
        const img = link.querySelector('img');
        const alt = (img && img.getAttribute('alt')) || '';
        const isVideo = /video/i.test(alt) || Boolean(link.querySelector('mat-icon'));
        assets.push({
          kind: isVideo ? 'video' : 'image',
          media_id: (img && img.getAttribute('data-media-id')) || null,
          thumbnail_src: (img && (img.getAttribute('src') || img.src)) || '',
          alt,
          has_play_icon: Boolean(link.querySelector('mat-icon')),
          edit_href: href,
        });
      }
    }

    let activeVideo = null;
    if (isAssetEdit) {
      const durationEl = document.querySelector('flow-playback-control span.duration-timecode-label');
      const promptEl =
        document.querySelector('flow-expandable-prompt .prompt-text') ||
        document.querySelector('flow-expandable-prompt .expandable-prompt-container');
      const menuItems = Array.from(document.querySelectorAll('[role="menuitem"]'))
        .map((el) => cleanText(el.textContent))
        .filter((t) => /4K|1080p|720p|270p|Upscaled|高清重塑|GIF/i.test(t))
        .map((label) => ({
          label,
          credits: parseCreditInteger(label),
        }));

      activeVideo = {
        src: (videoCanvasEl && (videoCanvasEl.getAttribute('src') || videoCanvasEl.currentSrc)) || '',
        duration_label: durationEl ? cleanText(durationEl.textContent) : '',
        prompt_text: promptEl ? cleanText(promptEl.textContent) : '',
        upscale_options: menuItems,
      };
    }

    const totalImages = imageTiles.length;
    const totalVideos = videoTiles.length;

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'exact',
      data: {
        page_kind: isAssetEdit ? 'asset_edit' : 'project_canvas',
        project_id: projectId,
        edit_id: editId,
        settings_summary: settingsSummary,
        credit_preview_text: creditPreviewText,
        credit_cost: creditCost,
        asset_counts: {
          images: totalImages,
          videos: totalVideos,
          total: totalImages + totalVideos,
        },
        assets,
        active_video: activeVideo,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['google.com/flow/inspect_project'] = { inspectProject };
})(typeof window !== 'undefined' ? window : globalThis);
