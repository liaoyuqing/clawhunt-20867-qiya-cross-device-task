#!/usr/bin/env node
// Apply the reference migration onto a fresh copy of workspace/qiya-duty.
// Usage: node reference-solution/apply.mjs --out <fresh-directory> [--workspace <path>]
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
function arg(name, fallback) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback; }
const workspace = path.resolve(arg('--workspace', path.join(repoRoot, 'workspace', 'qiya-duty')));
const out = path.resolve(arg('--out', path.join(here, 'app')));
const overlay = path.join(here, 'overlay');
const skip = new Set(['node_modules', 'dist', '.vite', '.turbo', '.git', 'coverage', 'test-results', 'playwright-report']);
function keep(src) { return !src.split(path.sep).some((part) => skip.has(part)); }
if (out === workspace || out === overlay || out.startsWith(overlay + path.sep)) throw new Error('--out must be separate from workspace and overlay');
try { await stat(out); throw new Error(`output already exists: ${out}`); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
await mkdir(path.dirname(out), { recursive: true });
await cp(workspace, out, { recursive: true, filter: keep });
await cp(overlay, out, { recursive: true });
console.log(`Reference migration applied to ${out}`);
console.log('Next: pnpm install --frozen-lockfile && pnpm build && pnpm start');
