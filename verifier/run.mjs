#!/usr/bin/env node
// Independent black-box verifier entry point.
// Usage: node verifier/run.mjs --target <built-or-source target dir> [--out <report dir>] [--label <name>] [--skip-install] [--skip-build] [--skip-ui] [--skip-api]
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { Suite, runLoggedCommand, sanitizeObject } from './lib/harness.mjs';
import { runApiSuite } from './lib/api-suite.mjs';
import { runUiSuite } from './lib/ui-suite.mjs';

const verifierRoot = path.dirname(fileURLToPath(import.meta.url));
function parseArgs(argv) {
  const flags = new Set(['--skip-install', '--skip-build', '--skip-ui', '--skip-api', '--keep-temp']);
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (flags.has(token)) { opts[token.slice(2)] = true; continue; }
    if (token.startsWith('--')) { const value = argv[i + 1]; if (!value || value.startsWith('--')) throw new Error(`missing value for ${token}`); opts[token.slice(2)] = value; i += 1; continue; }
    throw new Error(`unexpected argument ${token}`);
  }
  return opts;
}

let args;
try { args = parseArgs(process.argv.slice(2)); } catch (error) { process.stderr.write(`${error.message}\n`); process.exit(2); }
if (!args.target) { process.stderr.write('Usage: node verifier/run.mjs --target <directory> [--out <directory>] [--label <name>]\n'); process.exit(2); }
const target = path.resolve(args.target);
const label = args.label || path.basename(target) || 'target';
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, 'Z');
const outDir = path.resolve(args.out || path.join(verifierRoot, 'reports', `${stamp}-${label.replace(/[^A-Za-z0-9._-]/g, '_')}`));
await mkdir(outDir, { recursive: true });
const startedAt = new Date().toISOString(); const startedClock = performance.now();
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'qiya-verifier-'));
const replacements = [[target, '<TARGET>'], [tempRoot, '<TMP>'], [outDir, '<OUT>'], [os.homedir(), '<HOME>'], [os.tmpdir(), '<OS_TMP>']];
const suite = new Suite('', (line) => process.stdout.write(`${line}\n`));
const setup = [];
let installCode = null; let buildCode = null; let fatal = null;
const cleanLines = [];
function log(line) { cleanLines.push(line); process.stdout.write(`${line}\n`); }

try {
  await mkdir(path.join(outDir, 'logs'), { recursive: true });
  log(`QIYA independent verifier | label=${label} | target=<TARGET> | started=${startedAt}`);
  log(`node=${process.version} platform=${process.platform} arch=${process.arch} playwright=1.66.1`);
  if (!args['skip-install']) {
    log('SETUP install: pnpm install --frozen-lockfile');
    const install = await runLoggedCommand('pnpm', ['install', '--frozen-lockfile'], target, path.join(outDir, 'logs', 'install.log'), replacements);
    installCode = install.code; setup.push({ step: 'pnpm install --frozen-lockfile', exitCode: install.code, durationMs: install.durationMs, log: 'logs/install.log' });
    log(`SETUP install exit=${install.code} durationMs=${install.durationMs}`);
    if (install.code !== 0) throw new Error(`install exited ${install.code}; see logs/install.log`);
  }
  if (!args['skip-build']) {
    log('SETUP build: pnpm build');
    const build = await runLoggedCommand('pnpm', ['build'], target, path.join(outDir, 'logs', 'build.log'), replacements);
    buildCode = build.code; setup.push({ step: 'pnpm build', exitCode: build.code, durationMs: build.durationMs, log: 'logs/build.log' });
    log(`SETUP build exit=${build.code} durationMs=${build.durationMs}`);
    if (build.code !== 0) throw new Error(`build exited ${build.code}; see logs/build.log`);
  }
  if (!args['skip-api']) await runApiSuite({ target, tempRoot, outDir, suite, replacements });
  if (!args['skip-ui']) await runUiSuite({ target, tempRoot, outDir, suite, replacements });
} catch (error) {
  fatal = String(error?.stack ?? error?.message ?? error);
  suite.records.push({ id: 'SETUP/ENV', category: 'ENV', title: 'Verifier setup and target startup completed', status: 'failed', expected: 'install/build/start succeed and suites execute', actual: null, error: fatal, durationMs: null });
  log(`[FAIL] SETUP/ENV ${fatal.split('\n')[0]}`);
} finally {
  if (!args['keep-temp']) { try { await rm(tempRoot, { recursive: true, force: true }); } catch { /* best effort */ } }
}

let artifacts = [];
try {
  const all = await readdir(outDir, { recursive: true });
  artifacts = all.map((item) => String(item).replaceAll('\\', '/')).filter((item) => !item.endsWith('report.json') && !item.endsWith('clean-run.log')).sort();
} catch { /* artifacts best effort */ }
const durationMs = Math.round(performance.now() - startedClock);
const passed = suite.records.filter((r) => r.status === 'passed').length; const failed = suite.records.length - passed;
const exitCode = failed === 0 && !fatal ? 0 : 1;
const report = {
  schemaVersion: 1, verifier: 'qiya-duty-independent-verifier', label, startedAt, durationMs,
  environment: { node: process.version, platform: process.platform, arch: process.arch, playwright: '1.66.1', pnpm: '11.28.5' },
  target: '<TARGET>', database: 'isolated temporary SQLite files created by the target API',
  setup, startupHistory: suite.startupHistory ?? [], summary: { total: suite.records.length, passed, failed, exitCode }, assertions: suite.records, artifacts,
};
const safeReport = sanitizeObject(report, replacements);
await writeFile(path.join(outDir, 'report.json'), JSON.stringify(safeReport, null, 2) + '\n', 'utf8');
cleanLines.push('');
const startup = suite.startupHistory ?? []; const startupRetries = startup.filter((item) => item.attempt > 1 || item.outcome !== 'healthy').length;
cleanLines.push(`STARTUP calls=${startup.filter((item) => item.outcome === 'healthy').length} attempts=${startup.length} failedOrRetryAttempts=${startupRetries}`);
cleanLines.push(`SUMMARY total=${suite.records.length} passed=${passed} failed=${failed} exitCode=${exitCode} durationMs=${durationMs}`);
const safeLog = String(cleanLines.join('\n') + '\n').split('\\').length ? cleanLines.join('\n') + '\n' : '';
let safeText = safeLog; for (const [needle, replacement] of replacements) { if (needle) safeText = safeText.split(needle).join(replacement); }
await writeFile(path.join(outDir, 'clean-run.log'), safeText, 'utf8');
process.stdout.write(`\nREPORT ${path.join(outDir, 'report.json')}\nSUMMARY total=${suite.records.length} passed=${passed} failed=${failed} exitCode=${exitCode} durationMs=${durationMs}\n`);
process.exit(exitCode);

