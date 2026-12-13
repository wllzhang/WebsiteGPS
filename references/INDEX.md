# WebsiteGPS Reference Repositories Index

> All repositories below are shallow-cloned into `references/repos/` (git-ignored) for side-by-side architecture & source-code study.
> Snapshot date: 2026-12-14.

## 01 · DOM & Browser Token Reduction (`references/repos/01-dom-and-browser-reduction/`)

| Local Dir | GitHub Repo | Stars | Commit | Why Study |
| :--- | :--- | ---: | :--- | :--- |
| `agent-browser` | `vercel-labs/agent-browser` | 56.2k | `8e9f220` | Interactive A11y snapshot (`-i`), `@e1` short refs, compact diff, Skill+CLI token efficiency |
| `playwright-mcp` | `microsoft/playwright-mcp` | 41.0k | `0b105c5` | Industrial A11y tree YAML serialization, accessible-name & role normalization, iframe handling |
| `pinchtab` | `pinchtab/pinchtab` | 10.7k | `a626620` | Lightweight Go bridge, shorthand ARIA refs (`e0`), minimal HTTP snapshot/action design |

## 02 · Self-Healing & Action Caching (`references/repos/02-self-healing-and-cache/`)

| Local Dir | GitHub Repo | Stars | Commit | Why Study |
| :--- | :--- | ---: | :--- | :--- |
| `stagehand` | `browserbase/stagehand` | 26.3k | `51350c7` | Action cache key design, `selfHeal` fallback trigger, cache write-back & hybrid deterministic+AI flow |
| `healenium-web` | `healenium/healenium-web` | 202 | `b3f7a9b` | DOM node path capture & client-side healing orchestration |
| `healenium-backend` | `healenium/healenium-backend` | 26 | `2ed659c` | Healing threshold tuning, score aggregation, locator persistence |
| `healenium-selector-imitator` | `healenium/healenium-selector-imitator` | 1 | `399fcc3` | Regenerating idiomatic CSS/XPath selectors matching the original locator style |
| `healenium-tree-comparing` | `rudyh326/Healenium-TreeComparing` | — | `58f1e2b` | Exact LCS path similarity + weighted attribute/tag/text scoring formula (0-token healing core) |

## 03 · Site Catalogs, Adapters & Direct APIs (`references/repos/03-site-catalogs-and-adapters/`)

| Local Dir | GitHub Repo | Stars | Commit | Why Study |
| :--- | :--- | ---: | :--- | :--- |
| `OpenCLI` | `jackwener/OpenCLI` | 33.3k | `249b403` | 170+ site adapters, strategy taxonomy (`PUBLIC`/`COOKIE`/`INTERCEPT`/`UI`), structured envelope, why YAML was replaced |
| `browserbase-skills` | `browserbase/skills` | 3.8k | `bac30e2` | Open `SKILL.md` catalog layout, `autobrowse` & `browser-to-api` patterns |
| `actionbook` | `actionbook/actionbook` | 1.6k | `c31d0ff` | Authenticated browser action manual / skill structure and site packaging |
| `unbrowse` | `unbrowse-ai/unbrowse` | 978 | `9a91e1d` | In-page/network API route discovery (`page_fetch`) and fast-path fallback |

## 04 · Trajectory-to-Skill Compilation (`references/repos/04-trajectory-to-skill/`)

| Local Dir | GitHub Repo | Stars | Commit | Why Study |
| :--- | :--- | ---: | :--- | :--- |
| `agent-workflow-memory` | `zorazrw/agent-workflow-memory` | 491 | `8c0ff8c` | Inducing reusable multi-step workflows from raw browser trajectories |
| `Trace2Skill` | `Qwen-Applications/Trace2Skill` | 350 | `3d0b52a` | Distilling trajectory-local patches and merging into conflict-free skill directories |
| `SkillWeaver` | `OSU-NLP-Group/SkillWeaver` | 164 | `f2a63d6` | Self-improving exploration → parameterized skill synthesis & verification |

## 05 · Browser Agent Standards (`references/repos/05-standards/`)

| Local Dir | GitHub Repo | Stars | Commit | Why Study |
| :--- | :--- | ---: | :--- | :--- |
| `webmcp` | `webmachinelearning/webmcp` | 5.1k | `1fb314b` | W3C WebMCP (`document.modelContext.registerTool`), tool schemas, annotations & prompt-injection guardrails |

## Local Production Assets (Outside This Repo)

- `D:\code_spaces\creator-publish` — 12+ platform write/draft & read/reach adapters, `evalAllRoots` Shadow DOM/iframe traversal, `submit_verify.mjs`
- `D:\code_spaces\novel-studio` — Fanqie dual-side (`reader` vs `writer`) + cross-domain `letsign` contract signing
- `D:\code_spaces\agent-capabilities\skills\google-flow` — `flow.google.com` Direct Fast Path (`page_fetch` → UI fallback)
