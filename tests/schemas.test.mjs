import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDefaultSchemaRegistry } from '../core/schema_engine.mjs';
import { validateSites } from '../core/validator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const FIXTURE_SITES_DIR = path.join(REPO_ROOT, 'tests', 'fixtures', 'sites');

describe('Phase 0 · Draft 2020-12 Schemas & 5 Benchmark Site Patterns', () => {
  const registry = loadDefaultSchemaRegistry(REPO_ROOT);

  it('validates all 5 benchmark fixture patterns with zero errors and zero warnings', () => {
    const res = validateSites({
      repoRoot: REPO_ROOT,
      sitesDir: FIXTURE_SITES_DIR,
    });

    assert.equal(res.securityViolations.length, 0, JSON.stringify(res.securityViolations));
    assert.equal(res.errors.length, 0, JSON.stringify(res.errors));
    assert.equal(res.warnings.length, 0, JSON.stringify(res.warnings));
    assert.equal(res.ok, true);
    // 9 site/subapp slices across 6 root domains:
    // fanqienovel.com/{reader,writer}, letsign.com, douyin.com/{www,creator},
    // weixin.qq.com/channels, xiaohongshu.com/{www,creator}, google.com/flow
    assert.equal(res.sitesCount, 9);
    assert.equal(res.registry.summary.sites, 6);
    assert.equal(res.registry.summary.subapps, 9);
    assert.equal(res.registry.summary.capabilities, 9);
  });

  it('rejects unknown fields (additionalProperties: false) and schema version drift', () => {
    const badSite = {
      v: 2, // wrong version
      id: 'example.com',
      root_domain: 'example.com',
      title: 'Example',
      description: 'Example site',
      domains: ['example.com'],
      status: 'draft',
      pages: [],
      capabilities: [],
      unexpected_extra_field: true,
    };
    const res = registry.validate('site.schema.json', badSite);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.path === '$.v'));
    assert.ok(res.errors.some((e) => e.path === '$.unexpected_extra_field'));
  });

  it('enforces W3C WebMCP id pattern, 4 annotations, and non-empty inputSchema descriptions', () => {
    const badCap = {
      v: 1,
      id: 'invalid capability id with spaces!',
      title: 'Bad',
      description: 'Bad capability',
      status: 'draft',
      annotations: {
        readOnlyHint: true,
        untrustedContentHint: false,
        consequentialHint: false,
        // missing debugging + unknown destructiveHint
        destructiveHint: true,
      },
      inputSchema: {
        type: 'object',
        properties: {
          q: { type: 'string' }, // missing description
        },
      },
      strategies: [{ type: 'dom_extract', description: 'Extract' }],
      retry_policy: 'as_is',
      verify: { description: 'Verify' },
    };
    const res = registry.validate('capability.schema.json', badCap);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.path === '$.id'));
    assert.ok(res.errors.some((e) => e.path === '$.annotations' && e.message.includes('debugging')));
    assert.ok(res.errors.some((e) => e.path === '$.annotations.destructiveHint'));
    assert.ok(res.errors.some((e) => e.path === '$.inputSchema.properties.q'));
  });

  it('validates all 4 locator primitives and rejects unknown primitive fields', () => {
    const bundle = {
      v: 1,
      id: 'test_bundle',
      scope: 'shared',
      description: 'Locator primitive validation test',
      locators: {
        p1: {
          description: 'Role name with i18n',
          primary: { type: 'role_name', role: 'button', name: { zh: ['发布'], en: ['Publish'] } },
        },
        p2: {
          description: 'Anchored radio control',
          primary: {
            type: 'anchored',
            anchor: { text: '可见范围' },
            container: { max_depth: 4, min_width: 150 },
            target: { type: 'role_name', role: 'radio', name: '私密' },
          },
        },
        p3: {
          description: 'Text bounds leaf',
          primary: {
            type: 'text_bounds',
            text: { pattern: '^保存草稿$', flags: 'i' },
            leaf_only: true,
            bounds: { min_width: 40, x_ratio: [0.5, 1.0] },
          },
        },
        p4: {
          description: 'Semantic CSS',
          primary: { type: 'css', selector: '[data-testid="submit-btn"]' },
          depends_on: ['open_drawer'],
          allow_methods: ['click', 'wait'],
        },
      },
    };
    assert.equal(registry.validate('locators.schema.json', bundle).valid, true);

    bundle.locators.p4.primary.extra = 'nope';
    assert.equal(registry.validate('locators.schema.json', bundle).valid, false);
  });
});
