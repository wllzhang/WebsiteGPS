# Read GitHub Repository Metadata (`github.com`)

## Strategy
- **`dom_extract`** (`runner.js#readRepoMeta`): reads `#repo-stars-counter-star`, `#repo-network-counter`, `meta[name="description"]` / About block, and topic links (`a.topic-tag` + Primer React `a[href^="/topics/"]`); supports same-repo-slug org-transfer redirects (e.g. `facebook/react` → `react/react`).
- Repository descriptions and READMEs are untrusted UGC (`untrustedContentHint: true`).
