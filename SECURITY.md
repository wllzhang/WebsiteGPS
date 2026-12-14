# Security Policy

## Scope & Core Principles

WebsiteGPS is a browser-agnostic navigation protocol, schema suite, and in-page DOM radar designed for deterministic, low-token browser automation. It is **not** a credential vault, scraper farm, or anti-bot bypass tool.

By design:
- **Zero credentials or PII in site maps**: All site maps (`sites/`) are statically scanned by `core/validator.mjs` (`SECURITY_BLOCK`, exit code `78`), which blocks JWTs, cookies, Authorization headers, API keys, private keys, personal emails, mobile numbers, local filesystem paths, and CAPTCHA/anti-bot bypass logic.
- **Read-only skill trees**: `core/healer.mjs`, `core/trace.mjs`, and `core/compiler.mjs` refuse to write into installed skill directories (`.skills-manager`, `.gemini/config/skills`, `node_modules`) and lock user workspace files (`~/.websitegps/`) to `0700`/`0600`.
- **Non-intrusive diagnostics only**: `core/env_probe.js` performs read-only environment checks and never injects anti-detection stealth patches or CAPTCHA solvers.
- **W3C WebMCP isolation**: `core/dom_radar.js` strictly enforces `tool.origin === location.origin`, filters `debugging: true` tools by default, truncates untrusted metadata, and surfaces `untrustedContentHint: true`.

## Reporting a Vulnerability

If you discover a security issue, credential/PII leak in a committed site map, or a flaw in `core/validator.mjs`, `core/dom_radar.js`, or `core/healer.mjs`:

1. **Do not open a public issue with sensitive details or live credentials.**
2. Use GitHub's **Private Vulnerability Reporting** (Security Advisories) on [`wllzhang/WebsiteGPS`](https://github.com/wllzhang/WebsiteGPS/security/advisories/new).
3. Include a minimal reproduction (offline HTML fixture or redacted JSON sample) and the affected file paths.

## Acceptable Contributions

Pull requests that add CAPTCHA solvers, anti-bot/fingerprint evasion patches, credential harvesting, or site maps containing real user IDs, session tokens, or private internal URLs will be rejected.
