# WebsiteGPS — AI Agent Self-Install Guide

> **Audience**: AI coding & browser agents (Claude Code, Codex, Cursor, Antigravity, Gemini CLI, Windsurf, Cline, OpenClaw, etc.).  
> **Goal**: Install and verify the `websitegps` skill cleanly on macOS, Linux, or Windows with **zero runtime dependencies** (`npm install` is NOT required).

---

## 1. Check Prerequisites

Verify Node.js `>= 20` and `git` are available:

```bash
node -v   # must be >= v20.0.0
git --version
```

If `node` is missing or `< 20`, stop and ask the user to install Node.js 20+ before continuing.

---

## 2. Choose the Best Install Path for Your Host

Use the **first matching path** below. Do **not** overwrite an unrelated directory that already exists without asking the user.

### Path A — Skills Manager (`skills-manager-cli`, preferred if installed)

Check if `skills-manager-cli` exists (`~/.skills-manager/bin/skills-manager-cli` / `.exe`, or on `PATH`):

```bash
skills-manager-cli skills install https://github.com/wllzhang/WebsiteGPS
# Then deploy to your own agent key (e.g. claude_code, codex, cursor, antigravity, windsurf):
skills-manager-cli skills deploy websitegps --agent <your_agent_key>
```

The installed skill directory will be `~/.skills-manager/skills/websitegps` (linked/synced into your agent's skills folder).

### Path B — `npx skills` CLI (if the user prefers skills.sh tooling)

```bash
npx -y skills add wllzhang/WebsiteGPS
```

### Path C — Direct `git clone` into Your Agent's Skills Directory (universal fallback)

Pick the standard skills directory for the host agent you are running inside (use project-scoped `.claude/skills/websitegps` or `.agents/skills/websitegps` only if the user explicitly asks for project-local install):

| Host Agent | Global Skill Path (`TARGET_DIR`) |
| :--- | :--- |
| Claude Code | `~/.claude/skills/websitegps` |
| Codex | `~/.codex/skills/websitegps` |
| Cursor | `~/.cursor/skills/websitegps` |
| Antigravity | `~/.gemini/config/skills/websitegps` |
| Gemini CLI | `~/.gemini/skills/websitegps` |
| Windsurf / Cline / OpenClaw / Cross-Agent | `~/.agents/skills/websitegps` |

Install (or update if `<TARGET_DIR>` is already a WebsiteGPS git clone):

```bash
# macOS / Linux
mkdir -p "$(dirname "$TARGET_DIR")"
git clone --depth 1 https://github.com/wllzhang/WebsiteGPS.git "$TARGET_DIR"
```

```powershell
# Windows (PowerShell)
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $TARGET_DIR) | Out-Null
git clone --depth 1 https://github.com/wllzhang/WebsiteGPS.git $TARGET_DIR
```

> **Important**: Do **NOT** run `npm install` inside `<TARGET_DIR>`. WebsiteGPS has **0 runtime dependencies** (`devDependencies` is only `happy-dom` for repository contributors running offline tests).

---

## 3. Verify Installation

Run the built-in health check and a compact route-match smoke test directly against `<TARGET_DIR>`:

```bash
node "$TARGET_DIR/core/cli.mjs" doctor
node "$TARGET_DIR/core/cli.mjs" match "https://github.com/wllzhang/WebsiteGPS"
```

Expected signals:
- `doctor` exits `0` with `"ok": true`, `"healthy": true`, `"registry_in_sync": true`, and `"workspace_writable_ok": true`.
- `match` exits `0` with `"ok": true` and returns a compact payload (~400 tokens) containing `route_hint`.

If `doctor` reports `workspace_writable_ok: false`, verify that `~/.websitegps/` is writable (or configure `--workspace <writable-dir>` outside the skill directory).

---

## 4. Mandatory Operating Rules After Install

Before using WebsiteGPS on any browser task, read `<TARGET_DIR>/SKILL.md` (~4.9 KB) and follow these invariants:

1. **Read-Only Skill Directory**: Never write overlays, traces, caches, or logs inside `<TARGET_DIR>`. All runtime writes belong exclusively in `~/.websitegps/` (`0700`/`0600`).
2. **Heuristic 3-Path Routing**: Follow `route_hint.strategy` from `cli.mjs match <url>` (`direct_fast_path` / `guided_ui` / `light_radar`) so simple 1–3 step pages never pay heavy prior overhead.
3. **Browser-Neutral Injection**: WebsiteGPS does not bundle a browser. Inject `<TARGET_DIR>/core/dom_radar.js` via your existing browser driver (Playwright, Chrome DevTools MCP, Puppeteer, `agent-browser`, `ego-browser`, etc.) using top-level script evaluation.
4. **Caller Controls Consequential Actions**: Never auto-submit terminal actions (`publish`, `send`, `sign`, `delete`) unless the user explicitly requested that endpoint.

---

## 5. Report Back to the User

Once verified, give the user a concise 3-line summary:
1. **Installed location** (`<TARGET_DIR>`) and install method used.
2. **Verification result** (`doctor` healthy + site/subapp/capability counts from `doctor` output).
3. **How to update later**:
   - Skills Manager: `skills-manager-cli skills update websitegps`
   - Direct clone: `git -C "<TARGET_DIR>" pull --ff-only`
   - Uninstall: remove `<TARGET_DIR>` (your private local overlays & stats in `~/.websitegps/` remain untouched unless you delete that folder too).
