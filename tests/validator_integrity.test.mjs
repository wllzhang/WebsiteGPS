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
});
