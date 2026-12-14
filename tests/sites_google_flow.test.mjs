import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { matchUrl } from '../core/matcher.mjs';
import { runCli } from '../core/cli.mjs';
import { ERROR_CODES, EXIT_CODES } from '../core/errors.mjs';
import {
  extractClassTokensFromCss,
  isLikelyHashClass,
  scanContentSecurity,
  validateSites,
} from '../core/validator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITES_DIR = path.join(REPO_ROOT, 'sites');
const FLOW_DIR = path.join(SITES_DIR, 'google.com', 'flow');
const RADAR_SRC = fs.readFileSync(path.join(REPO_ROOT, 'core', 'dom_radar.js'), 'utf8');
const INSPECT_RUNNER_SRC = fs.readFileSync(
  path.join(FLOW_DIR, 'capabilities', 'inspect_project', 'runner.js'),
  'utf8'
);

function readFlowJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(FLOW_DIR, rel), 'utf8'));
}

function mockRect(el, { left, top, width, height }) {
  if (!el) return;
  const rect = {
    left,
    top,
    x: left,
    y: top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
  el.getBoundingClientRect = () => rect;
}

test('Google Flow (google.com/flow) Multi-Page Maps, 4 Capabilities, Self-Healing & Read-Only Runner', async (t) => {
  await t.test('validates schema, registry presence, GPS neutrality, 41 real live fingerprints, and 0 security/hash warnings', () => {
    const val = validateSites({ repoRoot: REPO_ROOT, sitesDir: SITES_DIR });
    assert.equal(val.ok, true, JSON.stringify(val.errors, null, 2));
    assert.equal(val.warnings.length, 0, JSON.stringify(val.warnings, null, 2));
    assert.equal(val.securityViolations.length, 0);

    const registry = JSON.parse(fs.readFileSync(path.join(SITES_DIR, 'registry.json'), 'utf8'));
    const subapp = registry.tiers.subapps.find((s) => s.id === 'google.com/flow');
    assert.ok(subapp, 'google.com/flow must exist in sites/registry.json');
    assert.equal(subapp.page_count, 2);
    assert.deepEqual(
      [...subapp.capability_ids].sort(),
      ['generate_image', 'generate_video', 'inspect_project', 'upscale_video']
    );

    const site = readFlowJson('site.json');
    const projectCanvas = readFlowJson('pages/parameterized/project_canvas.json');
    const assetEdit = readFlowJson('pages/parameterized/asset_edit.json');

    assert.equal(site.pages.length, 2);
    assert.deepEqual(site.pages.map((p) => p.id), ['project_canvas', 'asset_edit']);
    assert.equal(projectCanvas.wait_ready.locator, 'prompt_input');
    assert.equal(assetEdit.wait_ready.locator, 'video_player');

    // Verify all verified live-captured fingerprints are sanitized and free of hash classes / volatile CDK counters,
    // while draft locators strictly omit fabricated fingerprints
    const pcLocs = Object.entries(projectCanvas.locators);
    const aeLocs = Object.entries(assetEdit.locators);
    assert.equal(pcLocs.length, 31);
    assert.equal(aeLocs.length, 13);
    const aeVerified = aeLocs.filter(([, spec]) => spec.status === 'verified');
    const aeDraft = aeLocs.filter(([, spec]) => spec.status === 'draft');
    assert.equal(aeVerified.length, 11);
    assert.deepEqual(
      aeDraft.map(([k]) => k).sort(),
      ['more_options_btn', 'more_options_download_item']
    );

    for (const [pageName, entries] of [
      ['project_canvas', pcLocs],
      ['asset_edit', aeLocs],
    ]) {
      for (const [locName, spec] of entries) {
        if (spec.status === 'draft') {
          assert.equal(spec.verify_count, 0, `Draft locator ${pageName}.${locName} must have verify_count: 0`);
          assert.equal(spec.fingerprint, undefined, `Draft locator ${pageName}.${locName} must not fabricate a fingerprint`);
        } else {
          assert.ok(spec.fingerprint && typeof spec.fingerprint === 'object', `Missing fingerprint on ${pageName}.${locName}`);
          assert.notEqual(spec.fingerprint.bboxNorm, null, `Null bboxNorm on ${pageName}.${locName}`);
          const stableAttrs = spec.fingerprint.stableAttrs || {};
          assert.equal(stableAttrs['aria-describedby'], undefined, `Volatile aria-describedby left on ${pageName}.${locName}`);
          assert.equal(stableAttrs['cdk-describedby-host'], undefined, `Volatile cdk-describedby-host left on ${pageName}.${locName}`);
        }
        if (spec.primary?.type === 'css') {
          for (const cls of extractClassTokensFromCss(spec.primary.selector)) {
            assert.equal(isLikelyHashClass(cls), false, `Hash class .${cls} in ${pageName}.${locName} primary`);
          }
        }
        for (const cls of spec.fingerprint?.semanticClasses || []) {
          assert.equal(isLikelyHashClass(cls), false, `Hash class ${cls} in ${pageName}.${locName} fingerprint`);
        }
      }
    }

    // Verify all 4 capabilities obey GPS neutrality, aligned schemas, and accurate annotations/retry_policy
    const capSpecs = {
      generate_image: { readOnly: false, consequential: true, retry: 'never', terminal: ['generate_btn'] },
      generate_video: { readOnly: false, consequential: true, retry: 'never', terminal: ['generate_btn'] },
      upscale_video: {
        readOnly: false,
        consequential: true,
        retry: 'never',
        terminal: ['upscale_1080p_menu_item', 'upscale_4k_menu_item'],
      },
      inspect_project: { readOnly: true, consequential: false, retry: 'check_first', terminal: [] },
    };

    for (const [capId, expected] of Object.entries(capSpecs)) {
      const cap = readFlowJson(`capabilities/${capId}/capability.json`);
      const regCap = registry.tiers.capabilities.find((c) => c.site_id === 'google.com/flow' && c.id === capId);
      assert.ok(regCap, `Missing registry entry for google.com/flow/${capId}`);
      assert.equal(cap.default_mode, undefined, `${capId} must omit default_mode`);
      assert.equal(regCap.default_mode, null);
      assert.equal(cap.annotations.readOnlyHint, expected.readOnly, `${capId} readOnlyHint mismatch`);
      assert.equal(cap.annotations.consequentialHint, expected.consequential, `${capId} consequentialHint mismatch`);
      assert.equal(cap.retry_policy, expected.retry, `${capId} retry_policy mismatch`);

      if (expected.terminal.length) {
        const slotStrat = cap.strategies.find((s) => s.type === 'slot_workflow');
        assert.ok(slotStrat, `${capId} expected slot_workflow`);
        for (const tSlot of expected.terminal) {
          assert.equal(slotStrat.slots.required.includes(tSlot), false, `${capId} must NOT require ${tSlot}`);
          assert.equal(slotStrat.slots.optional.includes(tSlot), true, `${capId} MUST keep ${tSlot} in slots.optional`);
        }
        const cpIds = (cap.checkpoints || []).map((c) => c.id);
        assert.ok(cpIds.includes('credit_budget_guard'), `${capId} missing credit_budget_guard checkpoint`);
        assert.ok(cpIds.includes('unusual_activity_gate'), `${capId} missing unusual_activity_gate checkpoint`);
      }
    }

    // Security scan across every file under sites/google.com/flow/
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else {
          const raw = fs.readFileSync(full, 'utf8');
          assert.deepEqual(scanContentSecurity(raw, full), [], `Security violation in ${full}`);
        }
      }
    };
    walk(FLOW_DIR);
  });

  await t.test('matchUrl() and CLI route project_canvas vs asset_edit without ambiguity and detect accounts.google.com as AUTH_REQUIRED', () => {
    const routingCases = [
      [
        'https://flow.google.com/project/11111111-2222-3333-4444-555555555555',
        'project_canvas',
        { project_id: '11111111-2222-3333-4444-555555555555' },
      ],
      [
        'https://flow.google.com/project/11111111-2222-3333-4444-555555555555/edit/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
        'asset_edit',
        {
          project_id: '11111111-2222-3333-4444-555555555555',
          edit_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
        },
      ],
      [
        'https://labs.google/fx/zh-CN/tools/flow/project/proj-cn-01',
        'project_canvas',
        { locale: 'zh-CN', project_id: 'proj-cn-01' },
      ],
      [
        'https://labs.google/fx/zh-CN/tools/flow/project/proj-cn-01/edit/edit-cn-99',
        'asset_edit',
        { locale: 'zh-CN', project_id: 'proj-cn-01', edit_id: 'edit-cn-99' },
      ],
      [
        'https://labs.google/fx/tools/flow/project/proj-en-02',
        'project_canvas',
        { project_id: 'proj-en-02' },
      ],
    ];

    for (const [url, expectedPage, expectedParams] of routingCases) {
      const m = matchUrl(url, { sitesDir: SITES_DIR });
      assert.equal(m.matched, true, `Failed to match ${url}`);
      assert.equal(m.authRedirect, false, `Unexpected authRedirect for ${url}`);
      assert.equal(m.site.id, 'google.com/flow', `Wrong site for ${url}`);
      assert.equal(m.page?.id, expectedPage, `Wrong page for ${url}`);
      assert.deepEqual(m.page.params, expectedParams, `Wrong params for ${url}`);

      const cli = runCli(['match', '--compact', url, '--sites-dir', SITES_DIR]);
      assert.equal(cli.exitCode, EXIT_CODES.SUCCESS, `CLI failed for ${url}: ${cli.output}`);
      assert.equal(cli.envelope.data.page.id, expectedPage);
    }

    // accounts.google.com -> AUTH_REQUIRED (exit 77)
    const authUrl = 'https://accounts.google.com/v3/signin/identifier?continue=https%3A%2F%2Fflow.google.com%2F';
    const authMatch = matchUrl(authUrl, { sitesDir: SITES_DIR });
    assert.equal(authMatch.matched, true);
    assert.equal(authMatch.authRedirect, true);
    assert.equal(authMatch.redirectHost, 'accounts.google.com');
    assert.ok(authMatch.affectedSites.includes('google.com/flow'));

    const authCli = runCli(['match', '--compact', authUrl, '--sites-dir', SITES_DIR]);
    assert.equal(authCli.exitCode, EXIT_CODES.AUTH_REQUIRED);
    assert.equal(authCli.envelope.ok, false);
    assert.equal(authCli.envelope.error.code, ERROR_CODES.AUTH_REQUIRED);
  });

  await t.test('dom_radar.js audits project_canvas & asset_edit locators and performs 0-token fingerprint self-healing for confirmed drifts', () => {
    const projectCanvas = readFlowJson('pages/parameterized/project_canvas.json');
    const assetEdit = readFlowJson('pages/parameterized/asset_edit.json');

    // (A) Project canvas DOM fixture matching live Flow structure:
    //     - Upload media button has NO aria-label (text button button.sidebar-upload-btn)
    //     - Video grid card renders <img class="thumbnail" alt="Generated video thumbnail"> + play_circle (NO <video> tag)
    const wCanvas = new Window({
      url: 'https://flow.google.com/project/demo-project-01',
      width: 1423,
      height: 698,
    });
    wCanvas.document.documentElement.lang = 'en';
    wCanvas.document.body.className = 'dark-theme';
    wCanvas.document.body.innerHTML = `
      <aisandbox-root>
        <main id="main-content" class="aisandbox-content">
          <flow-project-shell>
            <flow-project-page>
              <div class="page-layout">
                <flow-project-sidenav-container>
                  <flow-tile-view-header>
                    <header class="header-base header-desktop">
                      <div class="header-desktop-main-row">
                        <div class="header-right-container">
                          <div class="tools-container">
                            <div class="tools-button-group">
                              <button id="hdr-add" class="mdc-icon-button mat-mdc-icon-button mat-mdc-button-base mat-mdc-menu-trigger" aria-label="Add media menu" aria-haspopup="menu">add</button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </header>
                  </flow-tile-view-header>
                  <mat-sidenav-content class="mat-drawer-content mat-sidenav-content">
                    <div class="sidenav-content-body">
                      <div class="grid-area-wrapper">
                        <div class="cdk-virtual-scrollable page-container">
                          <div class="mat-context-menu-trigger content-container">
                            <cdk-virtual-scroll-viewport class="cdk-virtual-scroll-viewport tiles-container cdk-virtual-scroll-orientation-vertical">
                              <div class="cdk-virtual-scroll-content-wrapper">
                                <div class="virtual-scroll-container">
                                  <div class="tile-row virtual-item-container">
                                    <flow-grid-tile-container role="group" class="mat-context-menu-trigger">
                                      <flow-tile-container>
                                        <div class="container">
                                          <flow-image-tile>
                                            <div class="container">
                                              <img id="img-tile-1" class="image" alt="Tile displaying a user's image" draggable="false" data-media-id="img_demo_01" src="https://flow-content.google/image/img_demo_01" />
                                            </div>
                                          </flow-image-tile>
                                        </div>
                                      </flow-tile-container>
                                    </flow-grid-tile-container>
                                    <flow-grid-tile-container role="group" class="mat-context-menu-trigger">
                                      <flow-tile-container>
                                        <div class="container">
                                          <flow-video-tile>
                                            <div class="container">
                                              <img id="vid-thumb-1" class="thumbnail" alt="Generated video thumbnail" draggable="false" data-media-id="vid_demo_01" src="https://flow-content.google/thumb/vid_demo_01.jpg" />
                                            </div>
                                            <div class="play-overlay">
                                              <mat-icon id="vid-play-1" role="img" aria-hidden="true" data-mat-icon-type="font">play_circle</mat-icon>
                                            </div>
                                          </flow-video-tile>
                                        </div>
                                      </flow-tile-container>
                                    </flow-grid-tile-container>
                                  </div>
                                </div>
                              </div>
                            </cdk-virtual-scroll-viewport>
                          </div>
                        </div>
                        <flow-prompt-box class="prompt-box-container compact">
                          <flow-prompt-box-instruction-card-wrapper>
                            <div class="wrapper-container">
                              <div class="prompt-box-content">
                                <flow-base-prompt-box>
                                  <div class="base-prompt-box compact single-row">
                                    <div class="prompt-box-body single-row">
                                      <flow-rich-text-editor class="prompt-input">
                                        <div class="prosemirror-editor">
                                          <div id="pm-input" class="ProseMirror" role="textbox" aria-multiline="true" aria-label="What do you want to create?" contenteditable="true" translate="no"></div>
                                        </div>
                                      </flow-rich-text-editor>
                                      <div class="bottom-controls single-row">
                                        <flow-add-menu>
                                          <div class="add-menu-container">
                                            <button id="add-ing-btn" type="button" aria-haspopup="true" aria-label="Add ingredients to the prompt box" class="mdc-icon-button mat-mdc-icon-button add-menu-trigger">add</button>
                                          </div>
                                        </flow-add-menu>
                                        <button id="start-frame" type="button">Start</button>
                                        <button id="swap-frames" type="button" aria-label="Swap first and last frames">swap_horiz</button>
                                        <button id="end-frame" type="button">End</button>
                                        <button id="settings-trigger" type="button" class="settings-trigger-button" aria-label="Settings trigger">Video 720p 16:9 x1</button>
                                        <button id="gen-submit" type="submit" class="generate-icon-button" aria-label="Start generation">arrow_forward</button>
                                      </div>
                                    </div>
                                  </div>
                                </flow-base-prompt-box>
                              </div>
                            </div>
                          </flow-prompt-box-instruction-card-wrapper>
                        </flow-prompt-box>
                      </div>
                    </div>
                  </mat-sidenav-content>
                </flow-project-sidenav-container>
              </div>
            </flow-project-page>
          </flow-project-shell>
        </main>
      </aisandbox-root>
      <div class="cdk-overlay-container">
        <div class="cdk-overlay-popover cdk-overlay-connected-position-bounding-box">
          <div class="cdk-overlay-pane">
            <flow-add-menu-popover-content>
              <div class="add-menu-popover-container flow-menu-panel">
                <div class="panels-layout">
                  <flow-add-menu-side-nav>
                    <div class="sidebar-footer">
                      <button id="upload-media-live" type="button" mat-ripple-loader-class-name="mat-mdc-button-ripple" class="mdc-button mat-mdc-button-base mat-mdc-tooltip-trigger sidebar-upload-btn mat-mdc-button mat-unthemed flow-button-transparent flow-button-medium flow-button-no-touch-target mat-mdc-tooltip-disabled">
                        <mat-icon>upload</mat-icon>
                        <span class="sidebar-footer-btn-text">Upload media</span>
                      </button>
                    </div>
                  </flow-add-menu-side-nav>
                  <div class="right-panel">
                    <div class="content-area">
                      <input id="asset-search" type="text" class="search-input" aria-label="Search assets" placeholder="Search" />
                      <cdk-virtual-scroll-viewport id="asset-list" class="asset-list-viewport" role="listbox" aria-label="Asset list" aria-multiselectable="false"></cdk-virtual-scroll-viewport>
                      <flow-add-menu-detail-pane>
                        <div class="bottom-actions">
                          <button id="add-to-prompt" type="button" class="detail-add-to-prompt-btn">Add to prompt</button>
                        </div>
                      </flow-add-menu-detail-pane>
                    </div>
                  </div>
                </div>
              </div>
            </flow-add-menu-popover-content>
            <div class="settings-panel">
              <button id="mode-img" type="button" role="radio" aria-checked="false">image Image</button>
              <button id="mode-vid" type="button" role="radio" aria-checked="true">videocam Video</button>
              <button id="sub-frames" type="button" role="radio" aria-checked="true">crop_free Frames</button>
              <button id="sub-ing" type="button" role="radio" aria-checked="false">chrome_extension Ingredients</button>
              <button id="ratio-16-9" type="button" role="radio" aria-checked="true">crop_16_9 16:9</button>
              <button id="ratio-9-16" type="button" role="radio" aria-checked="false">crop_9_16 9:16</button>
              <button id="img-aspect-btn" type="button" class="aspect-ratio-menu-trigger" aria-label="Aspect ratio: 9:16">9:16 arrow_drop_down</button>
              <span id="credit-lbl" class="credit-cost-label">Generating will use 18 credits</span>
            </div>
          </div>
        </div>
      </div>
    `;

    // Assign realistic bounding boxes for visibility & bboxNorm scoring
    mockRect(wCanvas.document.getElementById('pm-input'), { left: 391, top: 582, width: 627, height: 20 });
    mockRect(wCanvas.document.getElementById('add-ing-btn'), { left: 383, top: 622, width: 32, height: 32 });
    mockRect(wCanvas.document.getElementById('hdr-add'), { left: 1145, top: 18, width: 40, height: 40 });
    mockRect(wCanvas.document.getElementById('upload-media-live'), { left: 326, top: 557, width: 120, height: 34 });
    mockRect(wCanvas.document.getElementById('add-to-prompt'), { left: 706, top: 549, width: 368, height: 34 });
    mockRect(wCanvas.document.getElementById('asset-list'), { left: 460, top: 200, width: 220, height: 320 });
    mockRect(wCanvas.document.getElementById('asset-search'), { left: 460, top: 160, width: 220, height: 32 });
    mockRect(wCanvas.document.getElementById('start-frame'), { left: 420, top: 622, width: 64, height: 32 });
    mockRect(wCanvas.document.getElementById('swap-frames'), { left: 490, top: 622, width: 32, height: 32 });
    mockRect(wCanvas.document.getElementById('end-frame'), { left: 528, top: 622, width: 64, height: 32 });
    mockRect(wCanvas.document.getElementById('settings-trigger'), { left: 760, top: 622, width: 180, height: 32 });
    mockRect(wCanvas.document.getElementById('gen-submit'), { left: 990, top: 622, width: 36, height: 36 });
    mockRect(wCanvas.document.getElementById('img-tile-1'), { left: 120, top: 120, width: 240, height: 180 });
    mockRect(wCanvas.document.getElementById('vid-thumb-1'), { left: 400, top: 120, width: 240, height: 180 });
    mockRect(wCanvas.document.getElementById('vid-play-1'), { left: 500, top: 190, width: 40, height: 40 });
    for (const id of ['mode-img', 'mode-vid', 'sub-frames', 'sub-ing', 'ratio-16-9', 'ratio-9-16', 'img-aspect-btn', 'credit-lbl']) {
      mockRect(wCanvas.document.getElementById(id), { left: 760, top: 320, width: 140, height: 32 });
    }

    wCanvas.eval(RADAR_SRC);

    // 1. Zero-recovery strict audit on core project_canvas locators
    const strictAudit = wCanvas.__gps.audit(
      {
        prompt_input: projectCanvas.locators.prompt_input,
        add_media_btn: projectCanvas.locators.add_media_btn,
        header_add_media_menu_btn: projectCanvas.locators.header_add_media_menu_btn,
        upload_media_btn: projectCanvas.locators.upload_media_btn,
        add_to_prompt_btn: projectCanvas.locators.add_to_prompt_btn,
        asset_picker_listbox: projectCanvas.locators.asset_picker_listbox,
        asset_picker_search_input: projectCanvas.locators.asset_picker_search_input,
        settings_btn: projectCanvas.locators.settings_btn,
        settings_mode_video_toggle: projectCanvas.locators.settings_mode_video_toggle,
        settings_image_aspect_dropdown_btn: projectCanvas.locators.settings_image_aspect_dropdown_btn,
        credit_preview: projectCanvas.locators.credit_preview,
        start_frame_slot: projectCanvas.locators.start_frame_slot,
        swap_frames_btn: projectCanvas.locators.swap_frames_btn,
        end_frame_slot: projectCanvas.locators.end_frame_slot,
        generate_btn: projectCanvas.locators.generate_btn,
        generated_image_card: projectCanvas.locators.generated_image_card,
        generated_video_thumbnail: projectCanvas.locators.generated_video_thumbnail,
        generated_video_play_icon: projectCanvas.locators.generated_video_play_icon,
      },
      { selfHeal: false }
    );
    for (const [k, res] of Object.entries(strictAudit.results)) {
      assert.equal(res.status, 'ok', `Expected strict audit ok for project_canvas.${k}, got ${JSON.stringify(res)}`);
    }

    // Verify grid has zero <video> elements — video card is strictly <img> thumbnail + play_circle icon
    assert.equal(wCanvas.document.querySelectorAll('video').length, 0);
    assert.equal(wCanvas.__gps.resolveLocator(projectCanvas.locators.generated_video_thumbnail).el.id, 'vid-thumb-1');
    assert.equal(wCanvas.__gps.resolveLocator(projectCanvas.locators.generated_video_play_icon).el.id, 'vid-play-1');

    // 2. Self-healing regression (a): Upload media button loses aria-label="Upload media" and becomes a text button
    //    Simulate legacy broken selector `button[aria-label='Upload media']` with NO fallbacks, carrying ONLY the real live fingerprint!
    const brokenUploadSpec = {
      description: 'Legacy Upload media locator assuming aria-label="Upload media"',
      primary: { type: 'css', selector: "button[aria-label='Upload media']" },
      fingerprint: projectCanvas.locators.upload_media_btn.fingerprint,
    };
    const noHealUpload = wCanvas.__gps.audit({ upload_media_btn: brokenUploadSpec }, { selfHeal: false });
    assert.equal(noHealUpload.results.upload_media_btn.status, 'broken');

    const healedUpload = wCanvas.__gps.audit({ upload_media_btn: brokenUploadSpec }, { selfHeal: true });
    assert.equal(healedUpload.results.upload_media_btn.status, 'healed', JSON.stringify(healedUpload.results.upload_media_btn));
    assert.ok(healedUpload.results.upload_media_btn.score >= 0.72);
    assert.equal(healedUpload.results.upload_media_btn.verified_unique, true);
    const healedUploadResolved = wCanvas.__gps.resolvePrimitive(healedUpload.results.upload_media_btn.candidate_locator);
    assert.ok(healedUploadResolved.some((el) => el.id === 'upload-media-live'), 'Self-healed locator must resolve to #upload-media-live');

    // 3. Self-healing regression (b): Video thumbnail class mutates from .thumbnail to .video-preview-img
    //    while keeping <img alt="Generated video thumbnail"> inside flow-video-tile (still 0 <video> tags on canvas!)
    const vidThumbEl = wCanvas.document.getElementById('vid-thumb-1');
    vidThumbEl.className = 'video-preview-img';
    const brokenVideoCardSpec = {
      description: 'Video tile thumbnail whose .thumbnail class was refactored',
      primary: { type: 'css', selector: 'flow-video-tile img.thumbnail' },
      fingerprint: projectCanvas.locators.generated_video_thumbnail.fingerprint,
    };
    const healedVideoThumb = wCanvas.__gps.audit({ generated_video_thumbnail: brokenVideoCardSpec }, { selfHeal: true });
    assert.equal(
      healedVideoThumb.results.generated_video_thumbnail.status,
      'healed',
      JSON.stringify(healedVideoThumb.results.generated_video_thumbnail)
    );
    assert.equal(healedVideoThumb.results.generated_video_thumbnail.verified_unique, true);
    const healedVidResolved = wCanvas.__gps.resolvePrimitive(
      healedVideoThumb.results.generated_video_thumbnail.candidate_locator
    );
    assert.ok(healedVidResolved.some((el) => el.id === 'vid-thumb-1'), 'Self-healed video thumbnail must resolve to #vid-thumb-1');

    wCanvas.__gps.dispose();
    wCanvas.close();

    // (B) Asset edit (/edit/) DOM fixture with <video class="video-canvas"> and Download/Upscale menu
    const wEdit = new Window({
      url: 'https://flow.google.com/project/demo-project-01/edit/demo-edit-01',
      width: 1423,
      height: 698,
    });
    wEdit.document.documentElement.lang = 'en';
    wEdit.document.body.innerHTML = `
      <aisandbox-root>
        <main id="main-content" class="aisandbox-content editor-page">
          <flow-project-shell>
            <flow-editor-dispatcher>
              <flow-scene-builder>
                <flow-editor-header>
                  <button id="back-btn" class="back-button" aria-label="Back button to go to previous page">arrow_back</button>
                  <button id="dl-btn" aria-label="Download media" aria-haspopup="menu">download</button>
                </flow-editor-header>
                <flow-scene-editor-canvas>
                  <video id="video-el" class="video-canvas video-element" preload="auto" crossorigin="anonymous" src="https://flow-content.google/video/demo-edit-01"></video>
                </flow-scene-editor-canvas>
                <flow-playback-control>
                  <span id="dur-lbl" class="duration-timecode-label">Total duration: 00:06:00</span>
                </flow-playback-control>
                <flow-expandable-prompt>
                  <div id="prompt-disp" class="expandable-prompt-container">
                    <div class="prompt-text">Cinematic aerial shot over emerald coastline at dawn</div>
                  </div>
                  <button id="expand-btn" class="expand-button" aria-label="Expand prompt">keyboard_arrow_down</button>
                </flow-expandable-prompt>
                <flow-edit-video-prompt-box>
                  <div id="edit-pm" class="ProseMirror" role="textbox" aria-multiline="true" aria-label="Describe how to edit this video…" contenteditable="true" translate="no"></div>
                </flow-edit-video-prompt-box>
              </flow-scene-builder>
            </flow-editor-dispatcher>
          </flow-project-shell>
        </main>
      </aisandbox-root>
      <div class="cdk-overlay-container">
        <div role="menu" class="mat-mdc-menu-panel">
          <button id="dl-gif" role="menuitem">270p Animated GIF</button>
          <button id="dl-720" role="menuitem">720p Original size</button>
          <button id="up-1080" role="menuitem">1080p Upscaled</button>
          <button id="up-4k" role="menuitem">4K Upscaled · 50 credits</button>
        </div>
      </div>
    `;
    for (const id of ['back-btn', 'dl-btn', 'video-el', 'dur-lbl', 'prompt-disp', 'expand-btn', 'edit-pm', 'dl-gif', 'dl-720', 'up-1080', 'up-4k']) {
      mockRect(wEdit.document.getElementById(id), { left: 100, top: 100, width: 200, height: 40 });
    }
    wEdit.eval(RADAR_SRC);

    const wideVerifiedLocs = Object.fromEntries(
      Object.entries(assetEdit.locators).filter(([, spec]) => spec.status === 'verified')
    );
    const editAudit = wEdit.__gps.audit(wideVerifiedLocs, { selfHeal: false });
    for (const [k, res] of Object.entries(editAudit.results)) {
      assert.equal(res.status, 'ok', `Expected strict audit ok for asset_edit.${k}, got ${JSON.stringify(res)}`);
    }
    assert.equal(wEdit.__gps.resolveLocator(assetEdit.locators.video_player).el.tagName, 'VIDEO');
    assert.equal(wEdit.__gps.resolveLocator(assetEdit.locators.upscale_4k_menu_item).el.id, 'up-4k');

    wEdit.__gps.dispose();
    wEdit.close();

    // (C) Narrow-viewport asset_edit regression (realistic Angular Material DOM: no synthetic button IDs + .mdc-icon-button__ripple):
    //     Download media collapses into More options (more_vert).
    //     download_btn MUST NOT silently mis-match More options (neither via fallback nor via selfHeal),
    //     more_options_btn MUST stay scoped to flow-editor-header (ignoring outside "More options" buttons),
    //     and more_options_btn -> more_options_download_item -> 720p/1080p/4K resolve cleanly.
    for (const localeCase of [
      { lang: 'en', moreLabel: 'More options', dlText: 'download Download media', item720: '720p Original size', item1080: '1080p Upscaled' },
      { lang: 'zh-CN', moreLabel: '更多选项', dlText: 'download 下载媒体内容', item720: '720p 原始尺寸', item1080: '1080p 已高清重塑' },
    ]) {
      const wNarrow = new Window({
        url: 'https://flow.google.com/project/demo-project-01/edit/demo-edit-narrow',
        width: 600,
        height: 700,
      });
      wNarrow.document.documentElement.lang = localeCase.lang;
      wNarrow.document.body.className = 'dark-theme';
      wNarrow.document.body.innerHTML = `
        <aisandbox-root>
          <main id="main-content" class="aisandbox-content editor-page">
            <flow-project-shell>
              <flow-editor-dispatcher>
                <flow-scene-builder>
                  <flow-editor-header>
                    <header class="header-base">
                      <div class="header-right-container">
                        <div class="cta-buttons">
                          <button class="mdc-icon-button mat-mdc-icon-button mat-mdc-button-base flow-icon-button-transparent flow-button-small" aria-label="Show asset info"><span class="mat-mdc-button-ripple mdc-icon-button__ripple"></span>info</button>
                          <button class="mdc-icon-button mat-mdc-icon-button mat-mdc-button-base mat-mdc-menu-trigger mat-mdc-tooltip-trigger mat-unthemed flow-icon-button-transparent flow-button-small flow-icon-button-no-touch-target" mat-ripple-loader-class-name="mat-mdc-button-ripple" aria-label="${localeCase.moreLabel}" aria-haspopup="menu" aria-expanded="false"><span class="mat-mdc-button-ripple mdc-icon-button__ripple"></span>more_vert</button>
                          <button class="mdc-icon-button mat-mdc-icon-button mat-mdc-button-base flow-icon-button-transparent flow-button-small" aria-label="Show/hide history"><span class="mat-mdc-button-ripple mdc-icon-button__ripple"></span>history</button>
                          <button class="mdc-icon-button mat-mdc-icon-button mat-mdc-button-base flow-icon-button-transparent flow-button-small" aria-label="Done editing"><span class="mat-mdc-button-ripple mdc-icon-button__ripple"></span>check</button>
                        </div>
                      </div>
                    </header>
                  </flow-editor-header>
                  <flow-scene-editor-canvas>
                    <video id="video-el" class="video-canvas video-element" src="https://flow.google.com/asb/demo-clip"></video>
                  </flow-scene-editor-canvas>
                  <flow-editor-history-panel>
                    <button id="decoy-more-btn" type="button" aria-label="${localeCase.moreLabel}">more_vert</button>
                  </flow-editor-history-panel>
                </flow-scene-builder>
              </flow-editor-dispatcher>
            </flow-project-shell>
          </main>
        </aisandbox-root>
        <div class="cdk-overlay-container">
          <div class="cdk-overlay-pane">
            <div role="menu" class="mat-mdc-menu-panel">
              <button id="more-fav" role="menuitem">favorite Remove favorite</button>
              <button id="more-dl" role="menuitem">${localeCase.dlText}</button>
              <button id="more-trash" role="menuitem">delete Move to trash</button>
            </div>
          </div>
          <div class="cdk-overlay-pane">
            <div role="menu" class="mat-mdc-menu-panel">
              <button id="sub-720" role="menuitem">${localeCase.item720}</button>
              <button id="sub-1080" role="menuitem">${localeCase.item1080}</button>
            </div>
          </div>
        </div>
      `;
      const hdrBtns = Array.from(wNarrow.document.querySelectorAll('flow-editor-header button'));
      const headerMoreBtn = hdrBtns[1];
      mockRect(hdrBtns[0], { left: 320, top: 20, width: 32, height: 32 });
      mockRect(headerMoreBtn, { left: 432, top: 20, width: 32, height: 32 });
      mockRect(hdrBtns[2], { left: 474, top: 20, width: 32, height: 32 });
      mockRect(hdrBtns[3], { left: 516, top: 20, width: 32, height: 32 });
      for (const id of ['video-el', 'decoy-more-btn', 'more-fav', 'more-dl', 'more-trash', 'sub-720', 'sub-1080']) {
        mockRect(wNarrow.document.getElementById(id), { left: 120, top: 100, width: 200, height: 36 });
      }
      wNarrow.eval(RADAR_SRC);

      // download_btn MUST NOT silently match More options on realistic narrow-viewport Material DOM
      const dlNoHeal = wNarrow.__gps.audit({ download_btn: assetEdit.locators.download_btn }, { selfHeal: false });
      assert.equal(
        dlNoHeal.results.download_btn.status,
        'broken',
        `download_btn must not fallback-match More options (${localeCase.lang})`
      );
      const dlWithHeal = wNarrow.__gps.audit({ download_btn: assetEdit.locators.download_btn }, { selfHeal: true });
      assert.equal(
        dlWithHeal.results.download_btn.status,
        'broken',
        `download_btn must not falsely self-heal onto More options (${localeCase.lang}): ${JSON.stringify(dlWithHeal.results.download_btn)}`
      );

      // Narrow-viewport overflow chain resolves strictly inside flow-editor-header (ignoring #decoy-more-btn)
      const moreHit = wNarrow.__gps.resolveLocator(assetEdit.locators.more_options_btn);
      assert.equal(moreHit.found, true, `more_options_btn must resolve (${localeCase.lang})`);
      assert.equal(moreHit.el, headerMoreBtn, `more_options_btn must resolve to flow-editor-header button, not decoy (${localeCase.lang})`);

      const moreDlHit = wNarrow.__gps.resolveLocator(assetEdit.locators.more_options_download_item);
      assert.equal(moreDlHit.found, true, `more_options_download_item must resolve (${localeCase.lang})`);
      assert.equal(moreDlHit.el.id, 'more-dl');

      assert.equal(wNarrow.__gps.resolveLocator(assetEdit.locators.download_720p_original_item).el.id, 'sub-720');
      assert.equal(wNarrow.__gps.resolveLocator(assetEdit.locators.upscale_1080p_menu_item).el.id, 'sub-1080');

      wNarrow.__gps.dispose();
      wNarrow.close();
    }
  });

  await t.test('inspect_project runner.js extracts project_canvas assets, credit preview, asset_edit metadata, and auth/risk guards', () => {
    // 1. Project canvas extraction (image tiles + video thumbnails + play_circle + /edit/ link + credit_preview)
    const w1 = new Window({ url: 'https://flow.google.com/project/proj-alpha-99' });
    w1.document.body.innerHTML = `
      <flow-project-page>
        <flow-image-tile>
          <img class="image" data-media-id="img-01" alt="Tile displaying a user's image" src="https://flow-content.google/image/img-01.png" />
        </flow-image-tile>
        <flow-video-tile>
          <a href="/project/proj-alpha-99/edit/vid-edit-01">
            <img class="thumbnail" data-media-id="vid-01" alt="Generated video thumbnail" src="https://flow-content.google/thumb/vid-01.jpg" />
            <mat-icon>play_circle</mat-icon>
          </a>
        </flow-video-tile>
        <flow-prompt-box>
          <button class="settings-trigger-button">Video · 720p · 16:9 · x1</button>
        </flow-prompt-box>
      </flow-project-page>
      <div class="cdk-overlay-pane">
        <span class="credit-cost-label">Generating will use 18 credits</span>
      </div>
    `;
    w1.eval(INSPECT_RUNNER_SRC);
    const res1 = w1.__gpsRunners['google.com/flow/inspect_project'].inspectProject();
    assert.equal(res1.ok, true);
    assert.equal(res1.strategy_used, 'dom_extract');
    assert.equal(res1.data.page_kind, 'project_canvas');
    assert.equal(res1.data.project_id, 'proj-alpha-99');
    assert.equal(res1.data.edit_id, '');
    assert.equal(res1.data.settings_summary, 'Video · 720p · 16:9 · x1');
    assert.equal(res1.data.credit_preview_text, 'Generating will use 18 credits');
    assert.equal(res1.data.credit_cost, 18);
    assert.deepEqual(JSON.parse(JSON.stringify(res1.data.asset_counts)), { images: 1, videos: 1, total: 2 });
    assert.equal(res1.data.assets.length, 2);
    assert.equal(res1.data.assets[0].kind, 'image');
    assert.equal(res1.data.assets[0].media_id, 'img-01');
    assert.equal(res1.data.assets[1].kind, 'video');
    assert.equal(res1.data.assets[1].has_play_icon, true);
    assert.equal(res1.data.assets[1].edit_href, '/project/proj-alpha-99/edit/vid-edit-01');

    // Respects include_assets: false
    const res1SummaryOnly = w1.__gpsRunners['google.com/flow/inspect_project'].inspectProject({ include_assets: false });
    assert.equal(res1SummaryOnly.ok, true);
    assert.equal(res1SummaryOnly.data.assets.length, 0);
    assert.equal(res1SummaryOnly.data.asset_counts.total, 2);
    w1.close();

    // 2. Asset edit extraction (video src on flow-content.google + download_entry + duration + prompt + upscale menu credit options)
    const w2 = new Window({ url: 'https://flow.google.com/project/proj-alpha-99/edit/vid-edit-01' });
    w2.document.body.innerHTML = `
      <flow-scene-builder>
        <flow-editor-header>
          <button aria-label="Download media" aria-haspopup="menu">download</button>
        </flow-editor-header>
        <flow-scene-editor-canvas>
          <video class="video-canvas" src="https://flow-content.google/video/vid-edit-01"></video>
        </flow-scene-editor-canvas>
        <flow-playback-control>
          <span class="duration-timecode-label">Total duration: 00:08:00</span>
        </flow-playback-control>
        <flow-expandable-prompt>
          <div class="expandable-prompt-container">
            <span class="prompt-text">Neon rain reflections in Tokyo alley</span>
          </div>
        </flow-expandable-prompt>
      </flow-scene-builder>
      <div role="menu">
        <button role="menuitem">720p Original size</button>
        <button role="menuitem">1080p Upscaled</button>
        <button role="menuitem">4K Upscaled · 50 credits</button>
      </div>
    `;
    w2.eval(INSPECT_RUNNER_SRC);
    const res2 = w2.__gpsRunners['google.com/flow/inspect_project'].inspectProject();
    assert.equal(res2.ok, true);
    assert.equal(res2.data.page_kind, 'asset_edit');
    assert.equal(res2.data.project_id, 'proj-alpha-99');
    assert.equal(res2.data.edit_id, 'vid-edit-01');
    assert.equal(res2.data.active_video.src, 'https://flow-content.google/video/vid-edit-01');
    assert.equal(res2.data.active_video.video_ready, true);
    assert.equal(res2.data.active_video.download_entry, 'toolbar');
    assert.equal(res2.data.active_video.duration_label, 'Total duration: 00:08:00');
    assert.equal(res2.data.active_video.duration_seconds, 8);
    assert.equal(res2.data.duration_seconds, 8);
    assert.equal(res2.data.active_video.prompt_text, 'Neon rain reflections in Tokyo alley');
    assert.equal(res2.data.active_video.upscale_options.length, 3);
    assert.deepEqual(JSON.parse(JSON.stringify(res2.data.active_video.upscale_options[2])), {
      label: '4K Upscaled · 50 credits',
      credits: 50,
    });
    w2.close();

    // 2a. Narrow-viewport asset_edit (including CSS-hidden toolbar download button) reports download_entry: 'overflow'
    const wOverflow = new Window({ url: 'https://flow.google.com/project/proj-alpha-99/edit/vid-edit-narrow' });
    wOverflow.document.head.innerHTML = '<style>.responsive-hidden { display: none; }</style>';
    wOverflow.document.body.innerHTML = `
      <flow-scene-builder>
        <flow-editor-header>
          <div class="responsive-hidden">
            <button aria-label="Download media" aria-haspopup="menu">download</button>
          </div>
          <button aria-label="More options" aria-haspopup="menu">more_vert</button>
        </flow-editor-header>
        <flow-scene-editor-canvas>
          <video class="video-canvas" src="https://flow.google.com/asb/clip-01"></video>
        </flow-scene-editor-canvas>
      </flow-scene-builder>
    `;
    wOverflow.eval(INSPECT_RUNNER_SRC);
    const resOverflow = wOverflow.__gpsRunners['google.com/flow/inspect_project'].inspectProject();
    assert.equal(resOverflow.ok, true);
    assert.equal(resOverflow.data.page_kind, 'asset_edit');
    assert.equal(resOverflow.data.active_video.download_entry, 'overflow');
    wOverflow.close();

    // 2a-zh. User prompt/tile mentioning 'unusual activity' or '异常活动' must NOT trigger false-positive SECURITY_BLOCK
    const wPromptSafe = new Window({ url: 'https://flow.google.com/project/proj-alpha-99/edit/vid-prompt-safe' });
    wPromptSafe.document.body.innerHTML = `
      <flow-scene-builder>
        <flow-editor-header>
          <button aria-label="下载" aria-haspopup="menu">download 下载</button>
        </flow-editor-header>
        <flow-scene-editor-canvas>
          <video class="video-canvas" src="https://flow.google.com/asb/clip-safe"></video>
        </flow-scene-editor-canvas>
        <flow-expandable-prompt>
          <span class="prompt-text">Sci-fi radar screen tracking unusual activity and 异常活动 in deep space</span>
        </flow-expandable-prompt>
      </flow-scene-builder>
    `;
    wPromptSafe.eval(INSPECT_RUNNER_SRC);
    const resPromptSafe = wPromptSafe.__gpsRunners['google.com/flow/inspect_project'].inspectProject();
    assert.equal(resPromptSafe.ok, true, 'User prompt text must not false-trigger SECURITY_BLOCK');
    assert.equal(resPromptSafe.data.active_video.download_entry, 'toolbar');
    wPromptSafe.close();

    // 2b. Flow Agent side-panel open + Flow Agent toggle enabled + generated vs uploaded tile distinction + async video_ready=false
    const wAgent = new Window({ url: 'https://flow.google.com/project/proj-agent-01' });
    wAgent.document.documentElement.lang = 'zh-CN';
    wAgent.document.body.innerHTML = `
      <flow-project-page>
        <flow-image-tile>
          <img class="image" data-media-id="gen-01" alt="显示用户图片的图块" src="https://flow.google.com/asb/gen-01" />
          <mat-icon>favorite</mat-icon><mat-icon>redo</mat-icon><span>Kittens reaching for treats 100%</span>
        </flow-image-tile>
        <flow-image-tile>
          <img class="image" data-media-id="ref-01" alt="显示用户图片的图块" src="https://flow.google.com/asb/ref-01" />
          <mat-icon>favorite</mat-icon><span>uu_v4_master.png</span>
        </flow-image-tile>
        <flow-agent-panel>
          <div class="agent-panel-header">
            <div class="header-right">
              <button aria-label="打开会话历史记录">forum</button>
              <button aria-label="智能体设置">settings_2</button>
              <button aria-label="关闭">right_panel_close</button>
            </div>
          </div>
        </flow-agent-panel>
      </flow-project-page>
    `;
    wAgent.eval(RADAR_SRC);
    wAgent.eval(INSPECT_RUNNER_SRC);
    const resAgent = wAgent.__gpsRunners['google.com/flow/inspect_project'].inspectProject();
    assert.equal(resAgent.ok, true);
    assert.equal(resAgent.data.page_kind, 'project_canvas');
    assert.equal(resAgent.data.flow_agent_open, true);
    assert.equal(resAgent.data.flow_agent_enabled, true);
    assert.equal(resAgent.data.assets[0].is_generated, true);
    assert.equal(resAgent.data.assets[0].progress_pct, 100);
    assert.equal(resAgent.data.assets[1].is_generated, false);
    assert.equal(resAgent.data.assets[1].title, 'uu_v4_master.png');
    const closeLoc = readFlowJson('pages/parameterized/project_canvas.json').locators.flow_agent_panel_close_btn;
    assert.equal(wAgent.__gps.resolveLocator(closeLoc).found, true);
    wAgent.__gps.dispose();
    wAgent.close();

    // 2c. Asset edit before Angular hydrates <video src> -> video_ready: false
    const wHydrating = new Window({ url: 'https://flow.google.com/project/proj-alpha-99/edit/vid-edit-02' });
    wHydrating.document.body.innerHTML = `
      <flow-scene-builder>
        <flow-scene-editor-canvas><video class="video-canvas"></video></flow-scene-editor-canvas>
      </flow-scene-builder>
    `;
    wHydrating.eval(INSPECT_RUNNER_SRC);
    const resHydrating = wHydrating.__gpsRunners['google.com/flow/inspect_project'].inspectProject();
    assert.equal(resHydrating.ok, true);
    assert.equal(resHydrating.data.active_video.video_ready, false);
    assert.equal(resHydrating.data.active_video.download_entry, 'none');
    wHydrating.close();

    // 3. Auth wall -> AUTH_REQUIRED
    const wAuth = new Window({ url: 'https://accounts.google.com/v3/signin/identifier' });
    wAuth.document.body.innerHTML = '<main><h1>Sign in</h1></main>';
    wAuth.eval(INSPECT_RUNNER_SRC);
    const resAuth = wAuth.__gpsRunners['google.com/flow/inspect_project'].inspectProject();
    assert.equal(resAuth.ok, false);
    assert.equal(resAuth.error.code, 'AUTH_REQUIRED');
    wAuth.close();

    // 4. Unusual traffic / unusual activity / zh-CN / /sorry -> SECURITY_BLOCK
    for (const secCase of [
      { url: 'https://flow.google.com/sorry/index', html: '<p>Our systems have detected unusual traffic from your computer network.</p>' },
      { url: 'https://flow.google.com/project/proj-alpha-99', html: '<flow-project-page><div role="alert">We noticed unusual activity on your account.</div></flow-project-page>' },
      { url: 'https://flow.google.com/project/proj-alpha-99', html: '<flow-project-page><div role="alert">系统检测到异常活动，请稍后再试。</div></flow-project-page>' },
    ]) {
      const wSec = new Window({ url: secCase.url });
      wSec.document.body.innerHTML = secCase.html;
      wSec.eval(INSPECT_RUNNER_SRC);
      const resSec = wSec.__gpsRunners['google.com/flow/inspect_project'].inspectProject();
      assert.equal(resSec.ok, false, `Expected SECURITY_BLOCK for ${secCase.html}`);
      assert.equal(resSec.error.code, 'SECURITY_BLOCK');
      wSec.close();
    }

    // 5. Empty unmounted DOM -> EMPTY_RESULT
    const wEmpty = new Window({ url: 'https://flow.google.com/' });
    wEmpty.document.body.innerHTML = '<main><p>Loading...</p></main>';
    wEmpty.eval(INSPECT_RUNNER_SRC);
    const resEmpty = wEmpty.__gpsRunners['google.com/flow/inspect_project'].inspectProject();
    assert.equal(resEmpty.ok, false);
    assert.equal(resEmpty.error.code, 'EMPTY_RESULT');
    wEmpty.close();

    // 6. First-upload Rights to use this image consent modal resolves strictly inside CDK dialog overlay
    const projectCanvas = readFlowJson('pages/parameterized/project_canvas.json');
    const consentOverlay = projectCanvas.overlays.upload_rights_consent_modal;
    assert.equal(consentOverlay.kind, 'modal');
    assert.equal(consentOverlay.locators.upload_rights_agree_btn.status, 'draft');
    assert.equal(consentOverlay.locators.upload_rights_agree_btn.fingerprint, undefined);

    const wConsent = new Window({ url: 'https://flow.google.com/project/proj-alpha-99' });
    wConsent.document.documentElement.lang = 'en';
    wConsent.document.body.innerHTML = `
      <main><button id="outside-agree" type="button">I agree</button></main>
      <div class="cdk-overlay-container">
        <div class="cdk-overlay-pane">
          <div role="dialog" aria-modal="true">
            <h2>Rights to use this image</h2>
            <button id="consent-cancel" type="button">Cancel</button>
            <button id="consent-agree" type="button">I agree</button>
          </div>
        </div>
      </div>
    `;
    wConsent.eval(RADAR_SRC);
    const agreeHit = wConsent.__gps.resolveLocator(consentOverlay.locators.upload_rights_agree_btn);
    assert.equal(agreeHit.found, true);
    assert.equal(agreeHit.el.id, 'consent-agree', 'Must resolve inside .cdk-overlay-pane dialog, not outside page button');
    const cancelHit = wConsent.__gps.resolveLocator(consentOverlay.locators.upload_rights_cancel_btn);
    assert.equal(cancelHit.found, true);
    assert.equal(cancelHit.el.id, 'consent-cancel');
    wConsent.__gps.dispose();
    wConsent.close();
  });
});
