#!/usr/bin/env node
/**
 * Build a clean, zero-bloat runtime skill bundle inside .cache/skill-bundle/
 * so local Skills Manager installs exclude gitignored study repos (references/repos/)
 * and dev-only dependencies (node_modules/).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, '.cache', 'skill-bundle');

const RUNTIME_ENTRIES = [
  'SKILL.md',
  'SPEC.md',
  'LICENSE',
  'package.json',
  'core',
  'schemas',
  'sites',
];

function computeStats(dir) {
  let files = 0;
  let bytes = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop();
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        files += 1;
        bytes += fs.statSync(full).size;
      }
    }
  }
  return { files, bytes };
}

export function buildSkillBundle(outDir = DEFAULT_OUT_DIR) {
  const targetDir = path.resolve(outDir);
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(targetDir, { recursive: true });

  for (const rel of RUNTIME_ENTRIES) {
    const src = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing required runtime skill entry: ${rel}`);
    }
    const dst = path.join(targetDir, rel);
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
      fs.cpSync(src, dst, { recursive: true });
    } else {
      fs.copyFileSync(src, dst);
    }
  }

  const stats = computeStats(targetDir);
  return {
    ok: true,
    out_dir: targetDir,
    entries: RUNTIME_ENTRIES,
    files: stats.files,
    bytes: stats.bytes,
    size_mb: Number((stats.bytes / (1024 * 1024)).toFixed(3)),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outArg = process.argv[2];
  const res = buildSkillBundle(outArg || DEFAULT_OUT_DIR);
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
}
