import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateSites } from '../core/validator.mjs';

describe('core/validator.mjs static integrity gates (runner.js syntax, depends_on, trigger_locator, guide)', () => {
  it('blocks runner.js syntax errors, dangling depends_on, dangling trigger_locator, and missing declared guide', () => {
    const tmpSites = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-val-int-'));
    try {
      const siteDir = path.join(tmpSites, 'broken.test');
      fs.mkdirSync(path.join(siteDir, 'pages', 'canonical'), { recursive: true });
      fs.mkdirSync(path.join(siteDir, 'capabilities', 'do_work'), { recursive: true });

      fs.writeFileSync(
        path.join(siteDir, 'site.json'),
        JSON.stringify({
          v: 1,
          id: 'broken.test',
          root_domain: 'broken.test',
          title: 'Broken Test',
          description: 'Synthetic site testing static integrity gates.',
          domains: ['broken.test'],
          locales: ['en'],
          pages: [{ id: 'main', kind: 'canonical', path: 'pages/canonical/main.json' }],
          capabilities: [{ id: 'do_work', path: 'capabilities/do_work/capability.json' }],
          updated_at: '2026-12-15T00:00:00Z',
        })
      );

      fs.writeFileSync(
        path.join(siteDir, 'pages', 'canonical', 'main.json'),
        JSON.stringify({
          v: 1,
          id: 'main',
          kind: 'canonical',
          title: 'Main',
          description: 'Main page with dangling depends_on and trigger_locator.',
          status: 'draft',
          url_patterns: ['https://broken.test/main'],
          locators: {
            save_btn: {
              description: 'Save button',
              primary: { type: 'css', selector: 'button.save' },
              depends_on: ['ghost_prerequisite_slot'],
            },
          },
          modes: {
            edit_mode: {
              description: 'Edit mode',
              trigger_locator: 'ghost_trigger_slot',
              locators: {
                inner_input: {
                  description: 'Inner input',
                  primary: { type: 'css', selector: 'input.inner' },
                },
              },
            },
          },
          updated_at: '2026-12-15T00:00:00Z',
        })
      );

      fs.writeFileSync(
        path.join(siteDir, 'capabilities', 'do_work', 'runner.js'),
        'function runWork( { return 42; }\n',
        'utf8'
      );

      fs.writeFileSync(
        path.join(siteDir, 'capabilities', 'do_work', 'capability.json'),
        JSON.stringify({
          v: 1,
          id: 'do_work',
          title: 'Do Work',
          description: 'Broken runner and missing guide.',
          status: 'draft',
          guide: 'MISSING_GUIDE.md',
          pages: ['main'],
          annotations: { readOnlyHint: true, untrustedContentHint: false, consequentialHint: false, debugging: false },
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          strategies: [{ type: 'dom_extract', description: 'Run broken runner.', runner: 'runner.js', entry: 'runWork' }],
          retry_policy: 'as_is',
          verify: { description: 'Done.', strategy: 'output_schema' },
          updated_at: '2026-12-15T00:00:00Z',
        })
      );

      const res = validateSites({ sitesDir: tmpSites });
      assert.equal(res.ok, false);
      const msgs = res.errors.map((e) => e.message).join('\n');
      assert.match(msgs, /Dangling depends_on locator "ghost_prerequisite_slot"/);
      assert.match(msgs, /Dangling mode trigger_locator "ghost_trigger_slot"/);
      assert.match(msgs, /Declared guide file "MISSING_GUIDE\.md" does not exist/);
      assert.match(msgs, /Runner JS syntax error/);

      // Traversal escape in guide/runner must also be blocked cleanly (never escaping capDir)
      fs.writeFileSync(
        path.join(siteDir, 'capabilities', 'do_work', 'capability.json'),
        JSON.stringify({
          v: 1,
          id: 'do_work',
          title: 'Do Work',
          description: 'Traversal guide and runner test.',
          status: 'draft',
          guide: '../../site.md',
          pages: ['main'],
          annotations: { readOnlyHint: true, untrustedContentHint: false, consequentialHint: false, debugging: false },
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          strategies: [{ type: 'dom_extract', description: 'Escape runner.', runner: '../../escape.js', entry: 'runWork' }],
          retry_policy: 'as_is',
          verify: { description: 'Done.', strategy: 'output_schema' },
          updated_at: '2026-12-15T00:00:00Z',
        })
      );
      const escRes = validateSites({ sitesDir: tmpSites });
      assert.equal(escRes.ok, false);
      const escMsgs = escRes.errors.map((e) => e.message).join('\n');
      assert.match(escMsgs, /Declared guide file "\.\.\/\.\.\/site\.md" escapes capability directory/);
      assert.match(escMsgs, /Declared runner file "\.\.\/\.\.\/escape\.js" escapes capability directory/);
    } finally {
      fs.rmSync(tmpSites, { recursive: true, force: true });
    }
  });

  it('validates fill_strategy strictly against capped O(1) whitelist ("dom" | "execCommand")', () => {
    const tmpSites = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-val-fill-'));
    try {
      const siteDir = path.join(tmpSites, 'editor.test');
      fs.mkdirSync(path.join(siteDir, 'pages', 'canonical'), { recursive: true });
      fs.mkdirSync(path.join(siteDir, 'capabilities', 'write_post'), { recursive: true });

      fs.writeFileSync(
        path.join(siteDir, 'site.json'),
        JSON.stringify({
          v: 1,
          id: 'editor.test',
          root_domain: 'editor.test',
          title: 'Editor Test',
          description: 'Synthetic site testing fill_strategy schema whitelist.',
          status: 'draft',
          domains: ['editor.test'],
          pages: [
            {
              id: 'compose',
              kind: 'canonical',
              path: 'pages/canonical/compose.json',
              description: 'Compose page.',
              url_patterns: ['https://editor.test/compose'],
            },
          ],
          capabilities: [
            {
              id: 'write_post',
              title: 'Write Post',
              description: 'Write post capability.',
              status: 'draft',
              path: 'capabilities/write_post/capability.json',
            },
          ],
          updated_at: '2026-12-16T00:00:00Z',
        })
      );

      fs.writeFileSync(
        path.join(siteDir, 'capabilities', 'write_post', 'GUIDE.md'),
        '# Write Post\n',
        'utf8'
      );

      fs.writeFileSync(
        path.join(siteDir, 'capabilities', 'write_post', 'capability.json'),
        JSON.stringify({
          v: 1,
          id: 'write_post',
          title: 'Write Post',
          description: 'Write post capability.',
          status: 'draft',
          guide: 'GUIDE.md',
          pages: ['compose'],
          annotations: { readOnlyHint: false, untrustedContentHint: false, consequentialHint: true, debugging: false },
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          strategies: [{ type: 'slot_workflow', description: 'Fill editor.', slots: { required: ['body_dom', 'body_exec'] } }],
          retry_policy: 'check_first',
          verify: { description: 'Draft saved.', strategy: 'dom_state' },
          updated_at: '2026-12-16T00:00:00Z',
        })
      );

      const writePage = (bodyDomStrat, bodyExecStrat) => {
        fs.writeFileSync(
          path.join(siteDir, 'pages', 'canonical', 'compose.json'),
          JSON.stringify({
            v: 1,
            id: 'compose',
            kind: 'canonical',
            title: 'Compose',
            description: 'Compose page with fill_strategy slots.',
            status: 'draft',
            url_patterns: ['https://editor.test/compose'],
            locators: {
              body_dom: {
                description: 'DOM-bound rich editor.',
                primary: { type: 'css', selector: '.editor-a' },
                allow_methods: ['rich_fill'],
                fill_strategy: bodyDomStrat,
              },
              body_exec: {
                description: 'execCommand-bound rich editor.',
                primary: { type: 'css', selector: '.editor-b' },
                allow_methods: ['rich_fill'],
                fill_strategy: bodyExecStrat,
              },
            },
            updated_at: '2026-12-16T00:00:00Z',
          })
        );
      };

      // Valid O(1) whitelist values must pass validateSites + writeRegistry
      writePage('dom', 'execCommand');
      const okRes = validateSites({ sitesDir: tmpSites, writeRegistry: true });
      assert.equal(okRes.ok, true, JSON.stringify(okRes.errors));

      // Non-whitelisted site-specific strategy must fail closed
      writePage('fanqie_prosemirror_v2', 'execCommand');
      const badRes = validateSites({ sitesDir: tmpSites });
      assert.equal(badRes.ok, false);
      assert.ok(
        badRes.errors.some((e) => String(e.path || '').includes('fill_strategy')),
        `Expected fill_strategy schema error, got ${JSON.stringify(badRes.errors)}`
      );
    } finally {
      fs.rmSync(tmpSites, { recursive: true, force: true });
    }
  });

  it('validates site.json locale_region, multi_locale, and dom_hints schema and drives SINGLE_LANG_CSS_WARNING strictly from multi_locale', () => {
    const tmpSites = fs.mkdtempSync(path.join(os.tmpdir(), 'wgps-val-site-meta-'));
    try {
      const siteDir = path.join(tmpSites, 'portal.test');
      fs.mkdirSync(path.join(siteDir, 'pages', 'canonical'), { recursive: true });
      fs.mkdirSync(path.join(siteDir, 'capabilities', 'do_task'), { recursive: true });

      const writeSite = (extra) => {
        fs.writeFileSync(
          path.join(siteDir, 'site.json'),
          JSON.stringify({
            v: 1,
            id: 'portal.test',
            root_domain: 'portal.test',
            title: 'Portal Test',
            description: 'Synthetic site testing site.json metadata fields.',
            status: 'draft',
            domains: ['portal.test'],
            ...extra,
            pages: [
              {
                id: 'home',
                kind: 'canonical',
                path: 'pages/canonical/home.json',
                description: 'Home page.',
                url_patterns: ['https://portal.test/'],
              },
            ],
            capabilities: [
              {
                id: 'do_task',
                title: 'Do Task',
                description: 'Task capability.',
                status: 'draft',
                path: 'capabilities/do_task/capability.json',
              },
            ],
            updated_at: '2026-12-17T00:00:00Z',
          })
        );
      };

      fs.writeFileSync(path.join(siteDir, 'capabilities', 'do_task', 'GUIDE.md'), '# Do Task\n', 'utf8');
      fs.writeFileSync(
        path.join(siteDir, 'capabilities', 'do_task', 'capability.json'),
        JSON.stringify({
          v: 1,
          id: 'do_task',
          title: 'Do Task',
          description: 'Task capability.',
          status: 'draft',
          guide: 'GUIDE.md',
          pages: ['home'],
          annotations: { readOnlyHint: true, untrustedContentHint: false, consequentialHint: false, debugging: false },
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          strategies: [{ type: 'slot_workflow', description: 'Read.', slots: { required: ['search_box'] } }],
          retry_policy: 'as_is',
          verify: { description: 'Done.', strategy: 'dom_state' },
          updated_at: '2026-12-17T00:00:00Z',
        })
      );
      fs.writeFileSync(
        path.join(siteDir, 'pages', 'canonical', 'home.json'),
        JSON.stringify({
          v: 1,
          id: 'home',
          kind: 'canonical',
          title: 'Home',
          description: 'Home page.',
          status: 'draft',
          url_patterns: ['https://portal.test/'],
          locators: {
            search_box: {
              description: 'Single-language CSS attribute selector.',
              primary: { type: 'css', selector: "input[placeholder='Search items']" },
            },
          },
          updated_at: '2026-12-17T00:00:00Z',
        })
      );

      // 1. Standard site without multi_locale: valid, zero SINGLE_LANG_CSS_WARNING
      writeSite({
        locale_region: 'cn',
        dom_hints: {
          overlay_containers: ['custom-modal'],
          aria_hidden_visible_wrappers: ['custom-modal-wrap'],
          disabled_classes: ['custom-btn-disabled'],
          feedback_classes: ['custom-toast'],
          hash_class_prefixes: ['gen-'],
        },
      });
      const resSingle = validateSites({ sitesDir: tmpSites });
      assert.equal(resSingle.ok, true, JSON.stringify(resSingle.errors));
      assert.equal(resSingle.warnings.some((w) => w.code === 'SINGLE_LANG_CSS_WARNING'), false);
      assert.equal(resSingle.registry.tiers.subapps[0].locale_region, 'cn');
      assert.deepEqual(resSingle.registry.tiers.subapps[0].dom_hints.overlay_containers, ['custom-modal']);

      // 2. multi_locale: true triggers SINGLE_LANG_CSS_WARNING without any hardcoded domain table
      writeSite({ locale_region: 'global', multi_locale: true });
      const resMulti = validateSites({ sitesDir: tmpSites });
      assert.equal(resMulti.ok, true, JSON.stringify(resMulti.errors));
      assert.equal(resMulti.warnings.some((w) => w.code === 'SINGLE_LANG_CSS_WARNING'), true);
      assert.equal(resMulti.registry.tiers.subapps[0].multi_locale, true);

      // 3. Invalid locale_region or unknown dom_hints key fails schema strictly
      writeSite({ locale_region: 'mars', dom_hints: { unknown_hint_key: ['x'] } });
      const resBad = validateSites({ sitesDir: tmpSites });
      assert.equal(resBad.ok, false);
      assert.ok(resBad.errors.some((e) => String(e.path || '').includes('locale_region')));
      assert.ok(resBad.errors.some((e) => String(e.path || '').includes('unknown_hint_key')));
    } finally {
      fs.rmSync(tmpSites, { recursive: true, force: true });
    }
  });
});
