## Summary

<!-- Briefly describe what this PR changes (e.g., site selector update, GUIDE.md pitfall note, pure W3C core fix). -->

## Type of Change

- [ ] Static site atlas update (`sites/<domain>/.../GUIDE.md` + `selectors.json`, zero `.js`)
- [ ] Pure W3C/CDP core toolkit (`core/`)
- [ ] Documentation / Tests

## Checklist

- [ ] `npm run doctor` reports `healthy: true` with 0 errors
- [ ] `npm test` passes locally (including `tests/core_purity.test.mjs` and `tests/sites_integrity.test.mjs`)
- [ ] Zero website domains, vendor UI class names, or heuristic self-healing weights added to `core/`
- [ ] Zero `.js` files, `fingerprint` bloat, hashed CSS classes, secrets, cookies, tokens, or local paths in `sites/`
