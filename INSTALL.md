# WebsiteGPS — Install Guide

Zero runtime dependencies · Node.js `>= 20` (ESM).

## Install as an Agent Skill (Recommended)

Clone the repo and register it with your skills manager, or build a clean read-only bundle:

```bash
git clone https://github.com/wllzhang/WebsiteGPS.git
cd WebsiteGPS
npm run doctor
npm run skill:bundle   # outputs a lean read-only copy to .cache/skill-bundle/
```

Downstream scripts locate WebsiteGPS automatically via:
1. `WEBSITEGPS_HOME`
2. `SKILLS_MANAGER_ROOT/websitegps`
3. `~/.skills-manager/skills/websitegps` (and `~/.gemini/config/skills/websitegps`, `~/.codex/skills/websitegps`, `~/.agents/skills/websitegps`)
4. Sibling `../websitegps`

## Local Development & Verification

```bash
npm ci           # installs dev-only happy-dom for offline tests
npm run doctor   # verifies core files, active site JSONs, zero hash-class/secret leaks
npm test         # runs offline test suite including core_purity gate
```
