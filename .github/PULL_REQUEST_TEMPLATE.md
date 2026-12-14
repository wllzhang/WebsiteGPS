## Summary

<!-- Briefly describe what this PR adds or fixes (e.g., new site map, core radar improvement, self-healing fix). -->

## Type of Change

- [ ] New site map / capability (`sites/<root-domain>/...`)
- [ ] Update / live verification of existing site map
- [ ] Core engine (`core/`) or Schema (`schemas/`)
- [ ] Documentation / Tests / Benchmarks

## Checklist

- [ ] `npm test` passes locally
- [ ] `npm run validate` passes with 0 errors and 0 security/hash-class warnings
- [ ] `npm run doctor` reports `healthy: true`
- [ ] `npm run matrix:check` passes (run `npm run matrix:sync` if `sites/registry.json` changed)
- [ ] `npm run benchmark:ci` passes
- [ ] No real accounts, emails, session IDs, cookies, tokens, local filesystem paths, or CAPTCHA bypasses are included
- [ ] Consequential write capabilities keep final submit controls optional and do not hardcode `default_mode`
