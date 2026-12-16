# Contributing to WebsiteGPS

WebsiteGPS follows a strict **pure W3C `core/` + lean dogfooded `sites/`** design (see [SSOT.md](SSOT.md)).

## Before Opening a PR

1. **Keep `core/` 100% website-agnostic**: Zero website domains, zero vendor UI-library class names, and zero heuristic self-healing weights. Put any UI-library quirk into `sites/<siteId>/selectors.json#dom_hints`.
2. **Keep `sites/` 100% static and lean**: Every site leaf under `sites/<eTLD+1>[/<subapp>]/` MUST contain ONLY `GUIDE.md` + `selectors.json` (zero `.js`/`.mjs` files). Only submit sites verified in a real browser session. Never commit `fingerprint`/`description`/`hits`/`status` bloat, hashed bundler CSS classes, credentials, cookies, tokens, PII, or local filesystem paths.
3. **Run local gates**:
   ```bash
   npm run doctor
   npm test
   npm run skill:bundle
   ```
