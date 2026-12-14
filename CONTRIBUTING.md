# Contributing to WebsiteGPS

Thank you for contributing site maps, self-healing improvements, or core tooling to WebsiteGPS!

---

## 1. Directory & Naming Law (`eTLD+1` → Multi-App Split / Flat)

- **Level-1 directory MUST equal the browser's effective root domain (`eTLD+1`)**, e.g. `sites/github.com/`, `sites/douyin.com/`, `sites/weixin.qq.com/`.
- **Single-app sites** place `site.json`, `pages/`, and `capabilities/` directly under `sites/<root_domain>/`.
- **Multi-app sites** (separate subdomains or isolated backend path prefixes) split into `sites/<root_domain>/<subapp>/` using the real subdomain (`www`, `creator`, `mp`, `channels`, `member`, `studio`, `flow`, `mail`, `kdp`) or semantic surface name (`reader`, `writer`, `article`).
- **Three-artifact separation**:
  - `GUIDE.md` — concise quirks, slots, available stops, and verification rules
  - `*.json` — strict `v: 1` Draft 2020-12 declarative maps (`additionalProperties: false`)
  - `runner.js` *(optional)* — pure browser-native JS (zero external runtime dependencies)

---

## 2. Hard Security, Privacy & Quality Redlines

Every PR is checked by `core/validator.mjs` (fail-closed):

1. **Zero secrets or PII**: NEVER include cookies, JWTs, Bearer/Basic headers, session tokens, API keys, private keys, phone numbers, personal emails, account names, or local filesystem paths (`C:\Users\...`, `/Users/...`, `/home/...`). Use `%var%` placeholders for runtime inputs.
2. **Zero CAPTCHA / anti-bot bypass**: NEVER add automated CAPTCHA solvers or credential-abuse helpers. Represent verification walls cleanly as `checkpoint` (`captcha_gate`) or `SECURITY_BLOCK`.
3. **Zero bundler hash classes & multi-locale safety**: Prefer `role_name`, `anchored`, `text_bounds`, or stable attributes (`data-testid`, `name`, semantic `id`). Suspected CSS-module/emotion hash classes emit `HASH_CLASS_WARNING`, and primary single-language CSS attribute selectors on multi-locale sites emit `SINGLE_LANG_CSS_WARNING`.
4. **Pure GPS neutrality & honest verification**: Use neutral capability IDs, declare all 4 boolean WebMCP `annotations`, non-empty parameter descriptions matching real mapped controls/runner inputs, factual `modes`, `retry_policy`, and post-action `verify` (omit hardcoded `default_mode` and place terminal buttons in `slots.optional`). New unverified maps MUST stay `status: "draft"` (`verify_count: 0`) without fabricated `fingerprint` blocks until verified in a live browser and promoted via `websitegps promote`.
5. **Accidental removal gate**: Removing existing capabilities requires explicit justification and passing `--allow-removals=N` during validation.

---

## 3. Distilling a New Site Map from a Trajectory

1. Explore the site with `core/dom_radar.js` and record a private JSONL trace in `~/.websitegps/traces/`.
2. Compile a `draft` map into your user workspace:
   ```bash
   node core/cli.mjs compile --trace ~/.websitegps/traces/my-site.jsonl --cap-id my_capability --vars '{"title":"Sample"}'
   ```
3. Perform at least one clean zero-recovery replay (`selfHeal: false`, `healed: false`, `verify_passed: true`) and promote:
   ```bash
   node core/cli.mjs promote --site example.org --capability my_capability --replay replay.json --write-registry
   ```
4. Copy the verified slice into `sites/<root_domain>/`, recompile the registry, and sync the README matrix.

---

## 4. Required Pre-PR Verification Checklist

First, run the local sync commands whenever you add or update site maps:

```bash
npm run validate:registry   # Recompile sites/registry.json + fail-closed schema & security checks
npm run matrix:sync         # Update README.md & README.zh-CN.md site tables from sites/registry.json
```

Then verify all read-only GitHub Actions CI gates pass cleanly (0 errors; `npm test` enforces 0 hash-class warnings):

```bash
npm test                    # Run full offline test suite (enforces 0 hash-class warnings)
npm run validate            # Fail-closed schema, security, and removal-gate check
npm run doctor              # Confirm environment, schema, registry sync, and workspace checks
npm run matrix:check        # Confirm zero README matrix drift
npm run benchmark:ci        # Enforce >=85% compression, >=85% healing, and 0% cross-locale mis-click gates
```
