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

  function parseDurationSeconds(text) {
    const cleaned = cleanText(text);
    const secMatch = cleaned.match(/(\d+)\s*(?:sec(?:onds?)?\b|s\b|秒)/i);
    if (secMatch) return Number.parseInt(secMatch[1], 10);
    const tcMatch = cleaned.match(/\b(\d{2}):(\d{2})(?::(\d{2}))?\b/);
    if (tcMatch) {
      const a = Number.parseInt(tcMatch[1], 10);
      const b = Number.parseInt(tcMatch[2], 10);
      // Flow timecode on asset_edit uses MM:SS:FF (e.g. '00:06:00' for 6 seconds)
      return a * 60 + b;
    }
    return null;
  }

  function extractTileMeta(tileEl) {
    if (!tileEl) return { title: '', isGenerated: false, progressPct: null };
    const raw = cleanText(tileEl.textContent || '');
    const icons = Array.from(tileEl.querySelectorAll('mat-icon')).map((ic) => cleanText(ic.textContent));
    const hasRedo = icons.some((t) => /^redo$/i.test(t)) || /\bredo\b/i.test(raw);
    const pctMatch = raw.match(/(\d{1,3})%/);
    const progressPct = pctMatch ? Number.parseInt(pctMatch[1], 10) : null;
    // Collect non-icon text so Material icon ligatures (favorite, redo, more_vert, image, play_circle)
    // concatenated without spaces do not pollute the tile title.
    const parts = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const t = cleanText(node.data || '');
        if (t) parts.push(t);
        return;
      }
      if (node.nodeType === 1) {
        const tag = String(node.tagName || '').toLowerCase();
        if (tag === 'mat-icon') return;
        const kids = node.childNodes || [];
        for (let i = 0; i < kids.length; i++) walk(kids[i]);
      }
    };
    walk(tileEl);
    const stripped = cleanText(parts.join(' '))
      .replace(/\b\d{1,3}%\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    return { title: stripped, isGenerated: hasRedo, progressPct };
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

    const { projectId, editId } = parseRouteIds(pathname);

    const videoCanvasEl = document.querySelector('flow-scene-editor-canvas video.video-canvas, flow-scene-builder video');
    const editorShellEl = document.querySelector('flow-scene-builder, flow-editor-dispatcher, flow-editor-header');
    const promptBoxEl = document.querySelector('flow-prompt-box');
    const agentPanelEl = document.querySelector('flow-agent-panel');
    const projectPageEl = document.querySelector('flow-project-page, flow-image-tile, flow-video-tile');

    const isAssetEdit = Boolean(editId || videoCanvasEl || editorShellEl);
    const isProjectCanvas = !isAssetEdit && Boolean(promptBoxEl || agentPanelEl || projectPageEl);

    const SECURITY_WALL_RE = /\bunusual (?:traffic|activity)\b|\bverify you are human\b|异常活动|异常流量/i;
    let securityBlocked = pathname.startsWith('/sorry');
    if (!securityBlocked) {
      if (isAssetEdit || isProjectCanvas) {
        const alertSurfaces = Array.from(
          document.querySelectorAll(
            '[role="alert"], [role="alertdialog"], [role="dialog"], .cdk-overlay-pane, mat-snack-bar-container, simple-snack-bar'
          )
        );
        securityBlocked = alertSurfaces.some((el) => SECURITY_WALL_RE.test(cleanText(el.textContent || '')));
      } else {
        const bodyText = cleanText(document.body && document.body.textContent ? document.body.textContent : '');
        securityBlocked = SECURITY_WALL_RE.test(bodyText);
      }
    }
    if (securityBlocked) {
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
    const agentSwitchEl = document.querySelector(
      'flow-prompt-box flow-agent-mode-switch button, flow-prompt-box button.switch'
    );
    const flowAgentOpen = Boolean(agentPanelEl);
    const flowAgentEnabled = Boolean(
      flowAgentOpen ||
        (agentSwitchEl &&
          (agentSwitchEl.classList.contains('checked') ||
            agentSwitchEl.getAttribute('aria-checked') === 'true' ||
            agentSwitchEl.getAttribute('aria-pressed') === 'true'))
    );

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
        const meta = extractTileMeta(tile);
        assets.push({
          kind: 'image',
          media_id: (img && img.getAttribute('data-media-id')) || tile.getAttribute('data-media-id') || null,
          thumbnail_src: (img && (img.getAttribute('src') || img.src)) || '',
          alt: (img && img.getAttribute('alt')) || '',
          title: meta.title,
          is_generated: meta.isGenerated,
          progress_pct: meta.progressPct,
          natural_width: (img && Number(img.naturalWidth)) || 0,
          natural_height: (img && Number(img.naturalHeight)) || 0,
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
        const meta = extractTileMeta(tile);
        assets.push({
          kind: 'video',
          media_id: (img && img.getAttribute('data-media-id')) || tile.getAttribute('data-media-id') || null,
          thumbnail_src: (img && (img.getAttribute('src') || img.src)) || '',
          alt: (img && img.getAttribute('alt')) || '',
          title: meta.title,
          is_generated: meta.isGenerated || hasPlayIcon,
          progress_pct: meta.progressPct,
          natural_width: (img && Number(img.naturalWidth)) || 0,
          natural_height: (img && Number(img.naturalHeight)) || 0,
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
      const isHeaderControlVisible = (el) => {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (cur.hidden || cur.getAttribute('aria-hidden') === 'true') return false;
          if (cur.style && (cur.style.display === 'none' || cur.style.visibility === 'hidden' || cur.style.visibility === 'collapse')) {
            return false;
          }
          if (typeof globalScope.getComputedStyle === 'function') {
            try {
              const cs = globalScope.getComputedStyle(cur);
              if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse')) {
                return false;
              }
            } catch (_) {}
          }
          if (String(cur.tagName || '').toLowerCase() === 'flow-editor-header') break;
          cur = cur.parentElement;
        }
        return true;
      };
      const headerButtons = Array.from(document.querySelectorAll('flow-editor-header button')).filter(isHeaderControlVisible);
      const hasToolbarDownload = headerButtons.some((btn) => {
        const label = cleanText(btn.getAttribute('aria-label') || '');
        const txt = cleanText(btn.textContent || '');
        if (/download media|下载媒体|メディアをダウンロード|^下载$/i.test(label)) return true;
        return btn.getAttribute('aria-haspopup') === 'menu' && /\b(?:download|file_download)\b/i.test(txt);
      });
      const hasOverflowMenu = headerButtons.some((btn) => {
        const label = cleanText(btn.getAttribute('aria-label') || '');
        const txt = cleanText(btn.textContent || '');
        if (/more options|更多选项|その他のオプション/i.test(label)) return true;
        return btn.getAttribute('aria-haspopup') === 'menu' && /\bmore_vert\b/i.test(txt);
      });
      const downloadEntry = hasToolbarDownload ? 'toolbar' : hasOverflowMenu ? 'overflow' : 'none';
      const menuItems = Array.from(document.querySelectorAll('[role="menuitem"]'))
        .map((el) => cleanText(el.textContent))
        .filter((t) => /4K|1080p|720p|270p|Upscaled|高清重塑|GIF/i.test(t))
        .map((label) => ({
          label,
          credits: parseCreditInteger(label),
        }));

      const videoSrc = (videoCanvasEl && (videoCanvasEl.getAttribute('src') || videoCanvasEl.currentSrc)) || '';
      const durationLabel = durationEl ? cleanText(durationEl.textContent) : '';
      activeVideo = {
        src: videoSrc,
        video_ready: Boolean(videoSrc),
        download_entry: downloadEntry,
        duration_label: durationLabel,
        duration_seconds: parseDurationSeconds(durationLabel),
        prompt_text: promptEl ? cleanText(promptEl.textContent) : '',
        upscale_options: menuItems,
      };
    }

    const totalImages = imageTiles.length;
    const totalVideos = videoTiles.length;
    const durationSeconds = isAssetEdit
      ? activeVideo?.duration_seconds ?? null
      : parseDurationSeconds(settingsSummary);

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'exact',
      data: {
        page_kind: isAssetEdit ? 'asset_edit' : 'project_canvas',
        project_id: projectId,
        edit_id: editId,
        flow_agent_open: flowAgentOpen,
        flow_agent_enabled: flowAgentEnabled,
        settings_summary: settingsSummary,
        duration_seconds: durationSeconds,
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
