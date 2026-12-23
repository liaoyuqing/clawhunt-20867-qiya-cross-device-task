import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { HISTORY_CSV_HEADER, buildHistoryCsv, downloadHistoryCsv } from '../apps/web/src/csv.ts';
import { VOLUNTEER_STORAGE_KEY, initialVolunteer, rememberVolunteer } from '../apps/web/src/volunteerMemory.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = mkdtempSync(path.join(tmpdir(), 'qiya-reference-test-'));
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

function mutation(volunteerId, expectedVersion, clientMutationId) {
  return { volunteerId, expectedVersion, clientMutationId };
}

async function shift(shiftId) {
  const roster = await call('GET', '/api/roster?volunteerId=V01');
  assert.equal(roster.status, 200);
  return roster.body.shifts.find((s) => s.id === shiftId);
}

before(async () => {
  const port = await freePort(); base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['apps/api/dist/server.js'], { cwd: root, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', QIYA_DB_PATH: path.join(temp, 'reference.sqlite') }, stdio: ['ignore', 'pipe', 'pipe'] });
  await waitForHealth();
});

after(() => {
  if (child && !child.killed) child.kill();
  try { rmSync(temp, { recursive: true, force: true }); } catch { /* ignore */ }
});

test('v2 health, roster, history and shell are reachable', async () => {
  const health = await call('GET', '/api/health');
  assert.equal(health.status, 200); assert.equal(health.body.ok, true);
  assert.equal(health.body.contract, 'qiya-duty-v2');
  const roster = await call('GET', '/api/roster?volunteerId=V01');
  assert.equal(roster.status, 200); assert.equal(roster.body.contract, 'qiya-duty-v2');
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

test('claim and release keep server-side rules with versioned requests and receipts', async () => {
  const claimed = await call('POST', '/api/shifts/S1-D1-P1/claim', mutation('V01', 1, 'ref-claim-0001'));
  assert.equal(claimed.status, 200); assert.equal(claimed.body.receipt.version, 2); assert.equal(claimed.body.receipt.holderId, 'V01'); assert.equal(claimed.body.receipt.mutationId, 'ref-claim-0001');
  assert.equal((await shift('S1-D1-P1')).holderId, 'V01');
  const again = await call('POST', '/api/shifts/S1-D1-P1/claim', mutation('V01', 2, 'ref-claim-0002'));
  assert.equal(again.status, 409); assert.equal(again.body.error.code, 'SHIFT_TAKEN');
  const stale = await call('POST', '/api/shifts/S1-D1-P1/claim', mutation('V02', 1, 'ref-claim-0003'));
  assert.equal(stale.status, 409); assert.equal(stale.body.error.code, 'STALE_VERSION'); assert.equal(stale.body.error.current.holderId, 'V01'); assert.equal(stale.body.error.current.version, 2);
  const wrongRelease = await call('POST', '/api/shifts/S1-D1-P1/release', mutation('V02', 2, 'ref-release-0001'));
  assert.equal(wrongRelease.status, 409); assert.equal(wrongRelease.body.error.code, 'NOT_HOLDER');
  const released = await call('POST', '/api/shifts/S1-D1-P1/release', mutation('V01', 2, 'ref-release-0002'));
  assert.equal(released.status, 200); assert.equal(released.body.receipt.holderId, null); assert.equal(released.body.receipt.version, 3);
  assert.equal((await shift('S1-D1-P1')).holderId, null);
});

test('clientMutationId replays the original receipt once and rejects a changed payload', async () => {
  const key = 'ref-idem-claim-0001';
  const payload = mutation('V02', 1, key);
  const first = await call('POST', '/api/shifts/S1-D2-P4/claim', payload);
  assert.equal(first.status, 200); assert.equal(first.body.receipt.version, 2); assert.equal(first.body.receipt.holderId, 'V02');
  for (let i = 0; i < 3; i += 1) {
    const replay = await call('POST', '/api/shifts/S1-D2-P4/claim', payload);
    assert.equal(replay.status, 200); assert.deepEqual(replay.body.receipt, first.body.receipt);
  }
  const changed = await call('POST', '/api/shifts/S1-D2-P4/release', mutation('V02', 2, key));
  assert.equal(changed.status, 409); assert.equal(changed.body.error.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');
  const held = await shift('S1-D2-P4'); assert.equal(held.holderId, 'V02'); assert.equal(held.version, 2);
  const independent = await call('POST', '/api/shifts/S1-D2-P2/claim', mutation('V08', 1, key));
  assert.equal(independent.status, 200); assert.equal(independent.body.receipt.holderId, 'V08'); assert.equal(independent.body.receipt.version, 2);
  const releaseKey = 'ref-idem-release-0001';
  const release = await call('POST', '/api/shifts/S1-D2-P4/release', mutation('V02', 2, releaseKey));
  assert.equal(release.status, 200); assert.equal(release.body.receipt.holderId, null); assert.equal(release.body.receipt.version, 3);
  for (let i = 0; i < 2; i += 1) {
    const replay = await call('POST', '/api/shifts/S1-D2-P4/release', mutation('V02', 2, releaseKey));
    assert.equal(replay.status, 200); assert.deepEqual(replay.body.receipt, release.body.receipt);
  }
  const afterRelease = await shift('S1-D2-P4'); assert.equal(afterRelease.holderId, null); assert.equal(afterRelease.version, 3);
});

test('domain rules: qualification, closed, taken, overlap, daily limit and validation remain server-owned', async () => {
  const unqualified = await call('POST', '/api/shifts/S3-D1-P3/claim', mutation('V01', 1, 'ref-rules-0001'));
  assert.equal(unqualified.status, 403); assert.equal(unqualified.body.error.code, 'NOT_QUALIFIED');
  const closed = await call('POST', '/api/shifts/S3-D3-P3/claim', mutation('V02', 1, 'ref-rules-0002'));
  assert.equal(closed.status, 409); assert.equal(closed.body.error.code, 'SHIFT_CLOSED');
  const taken = await call('POST', '/api/shifts/S2-D2-P1/claim', mutation('V01', 2, 'ref-rules-0003'));
  assert.equal(taken.status, 409); assert.equal(taken.body.error.code, 'SHIFT_TAKEN');
  assert.equal((await call('POST', '/api/shifts/S1-D1-P2/claim', mutation('V01', 1, 'ref-rules-0004'))).status, 200);
  const overlap = await call('POST', '/api/shifts/S2-D1-P2/claim', mutation('V01', 1, 'ref-rules-0005'));
  assert.equal(overlap.status, 409); assert.equal(overlap.body.error.code, 'SHIFT_OVERLAP');
  assert.equal((await call('POST', '/api/shifts/S1-D1-P3/claim', mutation('V01', 1, 'ref-rules-0006'))).status, 200);
  const limit = await call('POST', '/api/shifts/S2-D1-P4/claim', mutation('V01', 1, 'ref-rules-0007'));
  assert.equal(limit.status, 409); assert.equal(limit.body.error.code, 'DAILY_LIMIT');
  const invalid = await call('POST', '/api/shifts/S1-D3-P1/claim', mutation('V99', 1, 'ref-rules-0008'));
  assert.equal(invalid.status, 400); assert.equal(invalid.body.error.code, 'VALIDATION');
  const missing = await call('POST', '/api/shifts/S1-D3-P1/claim', {}); assert.equal(missing.status, 400); assert.equal(missing.body.error.code, 'VALIDATION');
  const extra = await call('POST', '/api/shifts/S1-D3-P1/claim', { ...mutation('V04', 1, 'ref-rules-0009'), unexpected: true });
  assert.equal(extra.status, 400); assert.equal(extra.body.error.code, 'VALIDATION');
  assert.equal((await shift('S1-D3-P1')).holderId, null);
});

test('two qualified volunteers racing on the same version produce exactly one winner', async () => {
  const route = '/api/shifts/S2-D3-P4/claim';
  const [a, b] = await Promise.all([
    call('POST', route, mutation('V03', 1, 'ref-race-v03-0001')),
    call('POST', route, mutation('V06', 1, 'ref-race-v06-0001')),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const winner = a.status === 200 ? a : b; const loser = a.status === 409 ? a : b;
  assert.equal(winner.body.receipt.version, 2); assert.equal(winner.body.receipt.holderId, winner === a ? 'V03' : 'V06');
  assert.equal(loser.body.error.code, 'STALE_VERSION'); assert.equal(loser.body.error.current.holderId, winner.body.receipt.holderId); assert.equal(loser.body.error.current.version, 2);
  const stored = await shift('S2-D3-P4'); assert.equal(stored.holderId, winner.body.receipt.holderId); assert.equal(stored.version, 2);
});

test('desktop history CSV keeps header, descending rows, +08:00 values, CRLF, BOM and filename', async () => {
  const history = await call('GET', '/api/history?volunteerId=V01'); assert.equal(history.status, 200);
  const entries = history.body.entries;
  const expected = [
    HISTORY_CSV_HEADER,
    '2026-12-26,观叶棚,11:00–14:00,3,已完成,2026-12-26T14:05:00+08:00',
    '2026-12-24,育芽棚,17:00–20:00,3,已完成,2026-12-24T20:05:00+08:00',
    '2026-12-23,观叶棚,14:00–17:00,3,已完成,2026-12-23T17:05:00+08:00',
    '2026-12-21,育芽棚,08:00–11:00,3,已完成,2026-12-21T11:05:00+08:00',
  ].join('\r\n') + '\r\n';
  assert.equal(buildHistoryCsv(entries), expected);
  let blob; let clicked = false; let removed = false; let revoked;
  const savedCreate = URL.createObjectURL; const savedRevoke = URL.revokeObjectURL;
  const hadDocument = Object.hasOwn(globalThis, 'document'); const savedDocument = globalThis.document;
  const hadWindow = Object.hasOwn(globalThis, 'window'); const savedWindow = globalThis.window;
  const anchor = { style: {}, download: '', href: '', click() { clicked = true; }, remove() { removed = true; } };
  const body = { appendChild(el) { assert.equal(el, anchor); } };
  try {
    URL.createObjectURL = (value) => { blob = value; return 'blob:qiya-reference-test'; };
    URL.revokeObjectURL = (value) => { revoked = value; };
    globalThis.document = { createElement(tag) { assert.equal(tag, 'a'); return anchor; }, body };
    globalThis.window = { setTimeout(callback) { callback(); return 0; } };
    downloadHistoryCsv('V01', entries);
    assert.equal(anchor.download, 'qiya-history-V01.csv');
    assert.equal(anchor.href, 'blob:qiya-reference-test');
    assert.equal(clicked, true); assert.equal(removed, true); assert.equal(revoked, 'blob:qiya-reference-test');
    assert.equal(blob.type, 'text/csv;charset=utf-8');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    assert.deepEqual(Array.from(bytes.slice(0, 3)), [0xef, 0xbb, 0xbf]);
    assert.equal(await blob.text(), expected);
  } finally {
    URL.createObjectURL = savedCreate; URL.revokeObjectURL = savedRevoke;
    if (hadDocument) globalThis.document = savedDocument; else delete globalThis.document;
    if (hadWindow) globalThis.window = savedWindow; else delete globalThis.window;
  }
});

test('volunteer selection survives root reopening and explicit/invalid URL precedence is safe', () => {
  const values = new Map();
  const storage = { getItem(key) { return values.has(key) ? values.get(key) : null; }, setItem(key, value) { values.set(key, String(value)); }, removeItem(key) { values.delete(key); } };
  const hadStorage = Object.hasOwn(globalThis, 'localStorage'); const savedStorage = globalThis.localStorage;
  try {
    globalThis.localStorage = storage;
    assert.equal(initialVolunteer(''), 'V01', 'first use defaults to V01');
    rememberVolunteer('V05');
    assert.equal(values.get(VOLUNTEER_STORAGE_KEY), 'V05');
    assert.equal(initialVolunteer(''), 'V05', 'root URL restores the last selected volunteer');
    assert.equal(initialVolunteer('?volunteer=V04'), 'V04', 'a valid explicit URL selection wins');
    assert.equal(initialVolunteer('?volunteer=V99'), 'V05', 'invalid URL selection falls back to the remembered valid id');
    rememberVolunteer('V99');
    assert.equal(values.get(VOLUNTEER_STORAGE_KEY), 'V05', 'invalid ids are never persisted');
    values.set(VOLUNTEER_STORAGE_KEY, 'not-a-volunteer');
    assert.equal(initialVolunteer(''), 'V01', 'corrupt stored identity falls back to V01');
    globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    assert.equal(initialVolunteer(''), 'V01', 'blocked storage does not break startup');
    assert.doesNotThrow(() => rememberVolunteer('V07'), 'blocked storage does not break selection');
  } finally {
    if (hadStorage) globalThis.localStorage = savedStorage; else delete globalThis.localStorage;
  }
});
