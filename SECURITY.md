# Security Policy

## Scope & Core Principles

WebsiteGPS is a pure W3C/CDP browser DOM library (`core/`) and static site selector & pitfall atlas (`sites/`) for deterministic browser automation. It is **not** a credential vault, scraper farm, or anti-bot bypass tool.

By design:
- **Zero credentials or PII in static site maps**: Every file under `sites/` is statically scanned by `scripts/doctor.mjs` (`npm run doctor`) and `tests/sites_integrity.test.mjs`, blocking bearer tokens, private keys, API key prefixes, local filesystem paths, executable `.js`/`.mjs` scripts, and hashed bundler selectors.
- **Read-only library & skill tree**: WebsiteGPS has zero runtime write paths (`core/` is 100% read-only) and never modifies installed skill directories (`.skills-manager`, `.gemini/config/skills`, `node_modules`).
- **Path-traversal & symlink-escape defense**: `core/bridge_utils.mjs` (`resolveSiteAssetPath`) blocks absolute paths, null bytes, `..` traversal, and symlink escapes outside the resolved WebsiteGPS root.
- **Non-intrusive diagnostics only**: `core/env_probe.js` performs read-only environment checks with zero DOM mutations and zero `window` footprint; it never injects anti-detection stealth patches or CAPTCHA solvers.
- **Redacted passive inspection**: `core/dom_radar.js` (`netTapStart` / `netTapDump`) strips credentials and sensitive query parameters (`token`, `sid`, `cookie`, `otp`, `key`, etc.) and defaults to schema-shape output without raw response bodies.

## Reporting a Vulnerability

If you discover a security issue, credential/PII leak in a committed site map, or a flaw in `core/dom_radar.js` or `core/bridge_utils.mjs`:

1. **Do not open a public issue with sensitive details or live credentials.**
2. Use GitHub's **Private Vulnerability Reporting** (Security Advisories) on [`wllzhang/WebsiteGPS`](https://github.com/wllzhang/WebsiteGPS/security/advisories/new).
3. Include a minimal reproduction (offline HTML fixture or redacted JSON sample) and the affected file paths.

## Acceptable Contributions

Pull requests that add CAPTCHA solvers, anti-bot/fingerprint evasion patches, credential harvesting, executable `.js` files under `sites/`, or site maps containing real user IDs, session tokens, or private internal URLs will be rejected.
