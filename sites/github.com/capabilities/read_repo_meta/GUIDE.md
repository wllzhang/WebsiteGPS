# Read GitHub Repository Metadata (`github.com`)

## Strategy
- **`dom_extract`** (`runner.js#readRepoMeta`): reads `#repo-stars-counter-star`, `#repo-network-counter`, `meta[name="description"]` / About block, and `.topic-tag` items.
- Repository descriptions and READMEs are untrusted UGC (`untrustedContentHint: true`).
