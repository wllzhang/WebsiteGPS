#!/usr/bin/env node
/**
 * Cross-platform zero-dependency test runner (Node 20/22 on Linux, macOS, Windows).
 * Recursively discovers all *.test.mjs files under tests/ without shell globstar assumptions.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TESTS_DIR = path.resolve(__dirname, '..', 'tests');

function collectTestFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTestFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.test.mjs')) {
      files.push(full);
    }
  }
  return files;
}

const testFiles = collectTestFiles(TESTS_DIR);
if (testFiles.length === 0) {
  process.stderr.write(`No *.test.mjs files found under ${TESTS_DIR}\n`);
  process.exit(1);
}

const res = spawnSync(process.execPath, ['--test', ...testFiles], { stdio: 'inherit' });
process.exit(res.status ?? 1);
