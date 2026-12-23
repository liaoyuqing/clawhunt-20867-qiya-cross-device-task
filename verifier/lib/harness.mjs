// Shared process / assertion harness for the black-box verifier.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

export function sanitize(text, replacements = []) {
  let value = String(text ?? '');
  for (const [needle, label] of replacements) {
    if (!needle) continue;
    value = value.split(needle).join(label);
    const forward = needle.replaceAll('\\', '/');
    if (forward !== needle) value = value.split(forward).join(label);
  }
  value = value.replace(/[A-Za-z]:\\Users\\[^\\\s'"<>]+/g, '<USERPROFILE>').replace(/[A-Za-z]:\/Users\/[^/\s'"<>]+/g, '<USERPROFILE>').replace(/\/home\/[^/\s'"<>]+/g, '<USERPROFILE>');
  return value;
}

export function sanitizeObject(value, replacements) {
  if (typeof value === 'string') return sanitize(value, replacements);
  if (Array.isArray(value)) return value.map((item) => sanitizeObject(item, replacements));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitizeObject(item, replacements)]));
  return value;
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(port)); });
  });
}

export async function runLoggedCommand(command, args, cwd, logPath, replacements) {
  await mkdir(path.dirname(logPath), { recursive: true });
  const started = performance.now();
  const result = await new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }, shell: process.platform === 'win32', windowsHide: true });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr, durationMs: Math.round(performance.now() - started) }));
  });
  const safe = sanitize([`$ ${command} ${args.join(' ')}`, `exit=${result.code} durationMs=${result.durationMs}`, '--- stdout ---', result.stdout, '--- stderr ---', result.stderr].join('\n'), replacements) + '\n';
  await writeFile(logPath, safe, 'utf8');
  return result;
}

export class RunningApp {
  constructor({ target, label, logPath, replacements }) {
    this.target = target; this.label = label; this.logPath = logPath; this.replacements = replacements;
    this.port = null; this.dbPath = null; this.child = null; this.url = null; this.logText = ''; this.startupHistory = [];
  }
  // A freshly chosen port can occasionally be grabbed by another process/service during the gap
  // between freePort() and listen(); the OS may also temporarily reject a just-freed endpoint.
  // Health startup is infrastructure, not a product assertion. Retry a bounded three times on a
  // fresh port, preserve every attempt and last health diagnostic in logs and the machine report.
  async start({ port, dbPath, timeoutMs = 20000 } = {}) {
    await this.stop();
    const firstPort = port ?? await freePort(); let lastError = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const chosenPort = attempt === 1 ? firstPort : await freePort();
      const record = { label: this.label, attempt, port: chosenPort, startedAt: new Date().toISOString() };
      try {
        await this.startOnce({ port: chosenPort, dbPath, timeoutMs });
        record.outcome = 'healthy'; this.startupHistory.push(record);
        this.logText += `\n--- startup ${this.label} attempt=${attempt} port=${chosenPort} outcome=healthy ---\n`;
        return;
      } catch (error) {
        record.outcome = 'failed'; record.error = sanitize(String(error.message ?? error), this.replacements); this.startupHistory.push(record);
        this.logText += `\n--- startup ${this.label} attempt=${attempt} port=${chosenPort} outcome=failed: ${record.error} ---\n`;
        lastError = error; await this.flushLog();
      }
    }
    throw lastError;
  }
  async startOnce({ port, dbPath, timeoutMs = 20000 }) {
    this.port = port ?? await freePort();
    this.dbPath = dbPath;
    this.url = `http://127.0.0.1:${this.port}`;
    this.logText += `\n--- start ${this.label} port=${this.port} ---\n`;
    const child = spawn(process.execPath, ['apps/api/dist/server.js'], { cwd: this.target, env: { ...process.env, PORT: String(this.port), HOST: '127.0.0.1', QIYA_DB_PATH: dbPath, NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    let stderr = ''; let lastHealth = 'no health response attempted'; let healthAttempts = 0;
    child.stdout.on('data', (chunk) => { this.logText += chunk.toString(); });
    child.stderr.on('data', (chunk) => { const text = chunk.toString(); stderr += text; this.logText += text; });
    child.on('exit', (code, signal) => { this.logText += `\n--- exit code=${code} signal=${signal} ---\n`; if (this.child === child) this.child = null; });
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (!this.child) { await this.flushLog(); throw new Error(`server exited before health: ${sanitize(stderr.slice(-900), this.replacements)}`); }
      healthAttempts += 1;
      try { const response = await fetch(`${this.url}/api/health`); if (response.ok) return; lastHealth = `HTTP ${response.status}`; } catch (error) { lastHealth = `fetch error ${error.cause?.code ?? error.name ?? 'unknown'}`; }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    await this.stop();
    throw new Error(`server did not become healthy on port ${this.port}: ${sanitize(stderr.slice(-900), this.replacements)}; lastHealth=${lastHealth}; healthAttempts=${healthAttempts}`);
  }
  async stop() {
    const child = this.child;
    if (child) {
      this.child = null;
      await new Promise((resolve) => {
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* already gone */ } resolve(); }, 3000);
        child.once('exit', () => { clearTimeout(timer); resolve(); });
        try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
      });
    }
    await this.flushLog();
  }
  async flushLog() {
    if (!this.logText) return;
    await mkdir(path.dirname(this.logPath), { recursive: true });
    await writeFile(this.logPath, sanitize(this.logText, this.replacements), 'utf8');
  }
}

export class Suite {
  constructor(prefix, log) { this.prefix = prefix; this.records = []; this.log = log; }
  async check(id, category, title, expected, fn) {
    const start = performance.now();
    try {
      const actual = await fn();
      const record = { id, category, title, status: 'passed', expected, actual, durationMs: Math.round(performance.now() - start) };
      this.records.push(record);
      if (this.log) this.log(`[PASS] ${id} ${title}`);
      return record;
    } catch (error) {
      const record = { id, category, title, status: 'failed', expected, actual: error.actual ?? null, error: String(error.message ?? error), durationMs: Math.round(performance.now() - start) };
      this.records.push(record);
      if (this.log) this.log(`[FAIL] ${id} ${title}: ${record.error}`);
      return record;
    }
  }
}

export function sameJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

// A controllable reverse proxy at the browser boundary. Cutting its connections makes
// the origin unreachable for the mobile page/service worker while the Node-side test
// can still inspect or prepare server state directly. Target code is untouched.
export class LocalProxy {
  constructor() { this.sockets = new Set(); this.server = null; this.online = true; this.observations = []; this.suppressPushes = false; this.allowFreshStreams = false; this.streamReplies = new Set(); }
  async start(targetBase) {
    this.target = new URL(targetBase);
    this.server = http.createServer((req, res) => this.forward(req, res));
    this.server.on('connection', (socket) => { this.sockets.add(socket); socket.once('close', () => this.sockets.delete(socket)); });
    await new Promise((resolve, reject) => { this.server.once('error', reject); this.server.listen(0, '127.0.0.1', resolve); });
    this.url = `http://127.0.0.1:${this.server.address().port}`;
    return this.url;
  }
  forward(req, res) {
    // Record every browser-bound HTTP request before gating it. This is transport-agnostic:
    // polling, EventSource reconnects, fetches from a service worker and non-GET refreshes all arrive here.
    this.observations.push({ at: Date.now(), online: this.online, method: req.method, path: String(req.url ?? '').split('?')[0] });
    if (!this.online) { req.socket.destroy(); return; }
    const headers = { ...req.headers, host: this.target.host };
    const upstream = http.request({ hostname: this.target.hostname, port: this.target.port, path: req.url, method: req.method, headers }, (reply) => {
      res.writeHead(reply.statusCode, reply.statusMessage, reply.headers);
      if (/^text\/event-stream/i.test(String(reply.headers['content-type'] ?? ''))) {
        // Controlled fault: pause delivery on already-established push streams, or on new streams
        // opened before the user stimulus. A stream opened by the clicked refresh handler is fresh.
        const entry = { reply, res, forwarding: false };
        this.streamReplies.add(entry);
        reply.once('close', () => this.streamReplies.delete(entry)); reply.on('error', () => res.destroy());
        if (this.suppressPushes && !this.allowFreshStreams) reply.resume();
        else { entry.forwarding = true; reply.pipe(res); }
      } else { reply.pipe(res); reply.on('error', () => res.destroy()); }
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.on('error', () => upstream.destroy()); req.pipe(upstream);
  }
  setOnline(value) { this.online = value; if (!value) this.dropConnections(); }
  suppressBackgroundPushes() { this.suppressPushes = true; this.allowFreshStreams = false; for (const entry of this.streamReplies) { if (entry.forwarding) { entry.reply.unpipe(entry.res); entry.forwarding = false; entry.reply.resume(); } } }
  armRefreshStimulus() { if (!this.suppressPushes) throw new Error('push suppression is not armed'); this.allowFreshStreams = true; }
  restoreBackgroundPushes() { this.allowFreshStreams = false; this.suppressPushes = false; for (const entry of this.streamReplies) { if (!entry.forwarding && !entry.reply.destroyed) { entry.forwarding = true; entry.reply.pipe(entry.res); } } }
  dropConnections() { for (const socket of this.sockets) socket.destroy(); this.sockets.clear(); }
  async stop() { this.online = false; this.dropConnections(); if (this.server) await new Promise((resolve) => this.server.close(() => resolve())); }
}
