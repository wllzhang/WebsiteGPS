## Summary

<!-- Briefly describe what this PR changes (e.g., site selector update, GUIDE.md pitfall note, pure W3C core fix). -->

## Type of Change

- [ ] Site selector / `GUIDE.md` / `runner.js` update (`sites/<domain>/...`)
- [ ] Pure W3C/CDP core toolkit (`core/`)
- [ ] Documentation / Tests

## Checklist

- [ ] `npm run doctor` reports `healthy: true` with 0 errors
- [ ] `npm test` passes locally (including `tests/core_purity.test.mjs`)
- [ ] Zero website domains or vendor UI class names added to `core/`
- [ ] Zero `fingerprint` bloat, hashed CSS classes, secrets, cookies, tokens, or local paths in `sites/`
