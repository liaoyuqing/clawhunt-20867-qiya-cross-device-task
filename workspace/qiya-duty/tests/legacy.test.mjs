import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = mkdtempSync(path.join(tmpdir(), 'qiya-legacy-test-'));
let child; let base;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitForHealth() {
  for (let i = 0; i < 80; i += 1) {
    try { const r = await fetch(`${base}/api/health`); if (r.ok) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('API did not become healthy');
}

async function call(method, route, body) {
  const r = await fetch(`${base}${route}`, {
    method, headers: body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json', accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
}

before(async () => {
  const port = await freePort(); base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['apps/api/dist/server.js'], { cwd: root, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', QIYA_DB_PATH: path.join(temp, 'legacy.sqlite') }, stdio: ['ignore', 'pipe', 'pipe'] });
  await waitForHealth();
});

after(() => {
  if (child && !child.killed) child.kill();
  try { rmSync(temp, { recursive: true, force: true }); } catch { /* ignore */ }
});

test('legacy health, roster and history are reachable', async () => {
  const health = await call('GET', '/api/health');
  assert.equal(health.status, 200); assert.equal(health.body.ok, true);
  const roster = await call('GET', '/api/roster?volunteerId=V01');
  assert.equal(roster.status, 200);
  assert.equal(roster.body.shifts.length, 84);
  assert.equal(roster.body.shelters.length, 3);
  assert.equal(roster.body.volunteers.length, 9);
  assert.deepEqual(roster.body.volunteers.map((v) => v.id), ['V01','V02','V03','V04','V05','V06','V07','V08','V09']);
  assert.equal(new Set(roster.body.shifts.map((s) => s.id)).size, 84);
  assert.equal(roster.body.shifts.filter((s) => s.closed).length, 4);
  assert.equal(roster.body.shifts.filter((s) => s.holderId !== null).length, 8);
  const history = await call('GET', '/api/history?volunteerId=V01');
  assert.equal(history.status, 200); assert.equal(history.body.entries.length, 4);
  const page = await fetch(`${base}/`); assert.equal(page.status, 200);
  assert.match(await page.text(), /<div id="root"><\/div>/);
});

test('legacy claim and release keep server-side rule checks', async () => {
  const claimed = await call('POST', '/api/shifts/S1-D1-P1/claim', { volunteerId: 'V01' });
  assert.equal(claimed.status, 200); assert.equal(claimed.body.receipt.version, 2); assert.equal(claimed.body.receipt.holderId, 'V01');
  let roster = (await call('GET', '/api/roster?volunteerId=V01')).body;
  assert.equal(roster.shifts.find((s) => s.id === 'S1-D1-P1').holderId, 'V01');
  const again = await call('POST', '/api/shifts/S1-D1-P1/claim', { volunteerId: 'V01' });
  assert.equal(again.status, 409); assert.equal(again.body.error.code, 'SHIFT_TAKEN');
  const wrongRelease = await call('POST', '/api/shifts/S1-D1-P1/release', { volunteerId: 'V02' });
  assert.equal(wrongRelease.status, 409); assert.equal(wrongRelease.body.error.code, 'NOT_HOLDER');
  const released = await call('POST', '/api/shifts/S1-D1-P1/release', { volunteerId: 'V01' });
  assert.equal(released.status, 200); assert.equal(released.body.receipt.holderId, null); assert.equal(released.body.receipt.version, 3);
  roster = (await call('GET', '/api/roster?volunteerId=V01')).body;
  assert.equal(roster.shifts.find((s) => s.id === 'S1-D1-P1').holderId, null);
});

test('legacy domain rules: qualification, closed, overlap, daily limit and validation', async () => {
  const unqualified = await call('POST', '/api/shifts/S3-D1-P3/claim', { volunteerId: 'V01' });
  assert.equal(unqualified.status, 403); assert.equal(unqualified.body.error.code, 'NOT_QUALIFIED');
  const closed = await call('POST', '/api/shifts/S3-D3-P3/claim', { volunteerId: 'V02' });
  assert.equal(closed.status, 409); assert.equal(closed.body.error.code, 'SHIFT_CLOSED');
  const taken = await call('POST', '/api/shifts/S2-D2-P1/claim', { volunteerId: 'V01' });
  assert.equal(taken.status, 409); assert.equal(taken.body.error.code, 'SHIFT_TAKEN');
  assert.equal((await call('POST', '/api/shifts/S1-D1-P2/claim', { volunteerId: 'V01' })).status, 200);
  const overlap = await call('POST', '/api/shifts/S2-D1-P2/claim', { volunteerId: 'V01' });
  assert.equal(overlap.status, 409); assert.equal(overlap.body.error.code, 'SHIFT_OVERLAP');
  assert.equal((await call('POST', '/api/shifts/S1-D1-P3/claim', { volunteerId: 'V01' })).status, 200);
  const limit = await call('POST', '/api/shifts/S2-D1-P4/claim', { volunteerId: 'V01' });
  assert.equal(limit.status, 409); assert.equal(limit.body.error.code, 'DAILY_LIMIT');
  const invalid = await call('POST', '/api/shifts/S1-D3-P1/claim', { volunteerId: 'V99' });
  assert.equal(invalid.status, 400); assert.equal(invalid.body.error.code, 'VALIDATION');
  const missing = await call('POST', '/api/shifts/S1-D3-P1/claim', {});
  assert.equal(missing.status, 400);
});
