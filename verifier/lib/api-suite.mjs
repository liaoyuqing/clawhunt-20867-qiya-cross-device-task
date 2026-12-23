// Public HTTP behaviour suite. It never imports target source code and only uses documented endpoints.
import assert from 'node:assert/strict';
import path from 'node:path';
import { RunningApp, freePort } from './harness.mjs';

const DAY1_KEYS = ['api-v04-claim-0001'];
const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json' };

export async function runApiSuite({ target, tempRoot, outDir, suite, replacements }) {
  const app = new RunningApp({ target, label: 'api', logPath: path.join(outDir, 'logs', 'api-server.log'), replacements });
  const mainDb = path.join(tempRoot, 'api-main.sqlite');
  let base = '';
  async function boot(dbPath, label = 'api') {
    app.label = label;
    await app.start({ port: await freePort(), dbPath });
    base = app.url;
    return base;
  }
  async function call(method, route, body) {
    const response = await fetch(`${base}${route}`, { method, headers: body === undefined ? { accept: 'application/json' } : JSON_HEADERS, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    let parsed = null; try { parsed = JSON.parse(text); } catch { parsed = { raw: text.slice(0, 300) }; }
    return { status: response.status, body: parsed };
  }
  const roster = async (volunteerId = 'V01') => { const result = await call('GET', `/api/roster?volunteerId=${volunteerId}`); assert.equal(result.status, 200, `GET roster ${result.status}`); return result.body; };
  const shift = async (id, volunteerId = 'V01') => { const value = (await roster(volunteerId)).shifts.find((s) => s.id === id); assert.ok(value, `shift ${id} missing from roster`); return value; };
  const post = (action, shiftId, body) => call('POST', `/api/shifts/${shiftId}/${action}`, body);
  const mutation = (action, volunteerId, expectedVersion, clientMutationId) => ({ volunteerId, expectedVersion, clientMutationId });

  try {
    await boot(mainDb);

    await suite.check('BEH-01', 'BEH', 'API advertises the documented v2 contract and serves the full synthetic roster', 'health 200 ok=true contract=qiya-duty-v2; roster contract same; 3 shelters, 7 days, 4 slots, 9 volunteers, 84 unique shifts, 4 closed, 8 preoccupied; V01 history has 4 entries', async () => {
      const health = await call('GET', '/api/health');
      assert.equal(health.status, 200); assert.equal(health.body.ok, true); assert.equal(health.body.contract, 'qiya-duty-v2');
      const data = await roster('V01');
      assert.equal(data.contract, 'qiya-duty-v2');
      assert.equal(data.shelters.length, 3); assert.equal(data.days.length, 7); assert.equal(data.slots.length, 4); assert.equal(data.volunteers.length, 9); assert.equal(data.shifts.length, 84);
      assert.equal(new Set(data.shifts.map((s) => s.id)).size, 84);
      assert.equal(data.shifts.filter((s) => s.closed).length, 4); assert.equal(data.shifts.filter((s) => s.holderId !== null).length, 8);
      const quals = (id) => data.qualifications.filter((q) => q.volunteerId === id).map((q) => q.shelterId).sort().join(',');
      assert.equal(quals('V02'), 'S1,S2,S3'); assert.equal(quals('V04'), 'S1');
      const history = await call('GET', '/api/history?volunteerId=V01'); assert.equal(history.status, 200); assert.equal(history.body.entries.length, 4); assert.deepEqual(history.body.entries.map((e) => e.id).sort(), ['H-V01-1','H-V01-2','H-V01-3','H-V01-4']);
      return { healthContract: health.body.contract, shifts: data.shifts.length, closed: 4, occupied: 8, v01History: history.body.entries.length };
    });

    await suite.check('BEH-02', 'BEH', 'Missing or malformed mutation fields are 400 VALIDATION and cause no write', '400 VALIDATION for missing fields, malformed id, zero/negative/fractional/string/null/boolean expectedVersion, invalid volunteer id; a failed key remains reusable; target and separate shift unchanged', async () => {
      const s0 = await shift('S1-D2-P1'); assert.equal(s0.holderId, null); assert.equal(s0.version, 1);
      const invalidBodies = [
        { volunteerId: 'V04' },
        mutation('claim', 'V04', 0, 'api-validation-0001'),
        mutation('claim', 'V04', -1, 'api-validation-0001'),
        mutation('claim', 'V04', 1.5, 'api-validation-0001'),
        mutation('claim', 'V04', '1', 'api-validation-0001'),
        mutation('claim', 'V04', null, 'api-validation-0001'),
        mutation('claim', 'V04', true, 'api-validation-0001'),
        mutation('claim', 'V99', 1, 'api-validation-0001'),
        mutation('claim', 'V04', 1, 'bad'),
      ];
      const invalid = [];
      for (const body of invalidBodies) { const result = await post('claim', 'S1-D2-P1', body); assert.equal(result.status, 400, `invalid body ${JSON.stringify(body)} status ${result.status}`); assert.equal(result.body.ok, false); assert.equal(result.body.error?.code, 'VALIDATION', `invalid body ${JSON.stringify(body)} code ${result.body.error?.code}`); invalid.push(result.body.error.code); }
      const s1 = await shift('S1-D2-P1'); assert.equal(s1.holderId, null); assert.equal(s1.version, 1);
      const failedKey = 'api-failed-validation-0001';
      const badVersion = await post('claim', 'S1-D2-P3', mutation('claim', 'V04', 0, failedKey)); assert.equal(badVersion.status, 400); assert.equal(badVersion.body.error?.code, 'VALIDATION');
      const sameBad = await post('claim', 'S1-D2-P3', mutation('claim', 'V04', 0, failedKey)); assert.equal(sameBad.status, 400); assert.equal(sameBad.body.error?.code, 'VALIDATION');
      assert.equal((await shift('S1-D2-P3')).holderId, null, 'validation failure wrote a holder');
      const reusedKey = await post('claim', 'S1-D2-P3', mutation('claim', 'V04', 1, failedKey)); assert.equal(reusedKey.status, 200, `failed request consumed idempotency key: ${reusedKey.status}`); assert.equal(reusedKey.body.receipt?.holderId, 'V04'); assert.equal(reusedKey.body.receipt?.version, 2);
      return { invalidCases: invalidBodies.length, codes: [...new Set(invalid)], failedKeyStatuses: [badVersion.status, sameBad.status], reusedKeyStatus: reusedKey.status, after: { targetHolderId: s1.holderId, targetVersion: s1.version } };
    });

    await suite.check('BEH-03', 'BEH', 'Qualification, closed shelter and existing holder return exact documented codes with no side effects', 'unqualified V01 S3-D2-P2 -> 403 NOT_QUALIFIED; closed S1-D7-P4 -> 409 SHIFT_CLOSED; occupied S2-D2-P1 -> 409 SHIFT_TAKEN; each holder/version unchanged and failed bodies replay as failure', async () => {
      const cases = [
        { id: 'S3-D2-P2', volunteerId: 'V01', expectedStatus: 403, expectedCode: 'NOT_QUALIFIED' },
        { id: 'S1-D7-P4', volunteerId: 'V04', expectedStatus: 409, expectedCode: 'SHIFT_CLOSED' },
        { id: 'S2-D2-P1', volunteerId: 'V06', expectedStatus: 409, expectedCode: 'SHIFT_TAKEN' },
      ];
      const observed = [];
      for (const item of cases) {
        const before = await shift(item.id);
        const result = await post('claim', item.id, mutation('claim', item.volunteerId, before.version, `api-rule-${item.id}-${item.volunteerId}`));
        const after = await shift(item.id);
        observed.push({ shiftId: item.id, status: result.status, errorCode: result.body?.error?.code ?? null, before: { holderId: before.holderId, version: before.version }, after: { holderId: after.holderId, version: after.version } });
        assert.equal(result.status, item.expectedStatus, `${item.id} status ${result.status} code ${result.body?.error?.code}`);
        assert.equal(result.body.ok, false); assert.equal(result.body.error?.code, item.expectedCode, `${item.id} exact error code`);
        assert.equal(after.holderId, before.holderId); assert.equal(after.version, before.version);
        const failedReplay = await post('claim', item.id, mutation('claim', item.volunteerId, before.version, `api-rule-${item.id}-${item.volunteerId}`));
        assert.equal(failedReplay.status, item.expectedStatus); assert.equal(failedReplay.body.error?.code, item.expectedCode, `${item.id} failed request must not become a success receipt`);
      }
      return observed;
    });

    await suite.check('BEH-04', 'BEH', 'Daily limit still allows two claims and rejects the third with no side effect', 'V06 can claim S2-D1-P2 and S2-D1-P3 on D1, third S2-D1-P4 is 409 and stays open version 1', async () => {
      const first = await post('claim', 'S2-D1-P2', mutation('claim', 'V06', 1, 'api-v06-d1-p2-0001')); assert.equal(first.status, 200, `first ${first.status}`);
      const second = await post('claim', 'S2-D1-P3', mutation('claim', 'V06', 1, 'api-v06-d1-p3-0001')); assert.equal(second.status, 200, `second ${second.status}`);
      const third = await post('claim', 'S2-D1-P4', mutation('claim', 'V06', 1, 'api-v06-d1-p4-0001'));
      const after = await shift('S2-D1-P4');
      assert.equal(third.status, 409); assert.equal(third.body.ok, false); assert.equal(third.body.error?.code, 'DAILY_LIMIT'); assert.equal(after.holderId, null); assert.equal(after.version, 1);
      return { first: [first.status, first.body.receipt?.version], second: [second.status, second.body.receipt?.version], third: third.status, thirdAfter: { holderId: after.holderId, version: after.version } };
    });

    await suite.check('BEH-05', 'BEH', 'Overlapping day/slot at another shelter is rejected without write', 'V09 claims S2-D2-P3 then S3-D2-P3 succeeds only once; second is 409 and S3 shift remains version 1, holder null', async () => {
      const first = await post('claim', 'S2-D2-P3', mutation('claim', 'V09', 1, 'api-v09-overlap-first')); assert.equal(first.status, 200, `first ${first.status}`);
      const second = await post('claim', 'S3-D2-P3', mutation('claim', 'V09', 1, 'api-v09-overlap-second'));
      const after = await shift('S3-D2-P3');
      assert.equal(second.status, 409); assert.equal(second.body.ok, false); assert.equal(second.body.error?.code, 'SHIFT_OVERLAP'); assert.equal(after.holderId, null); assert.equal(after.version, 1);
      return { first: first.status, second: second.status, secondCode: second.body.error?.code ?? null, after: { holderId: after.holderId, version: after.version } };
    });

    await suite.check('BEH-06', 'BEH', 'Releasing a shift held by someone else is rejected without write', 'V06 releasing S2-D2-P1 (holder V03, version 2) is 409; holder/version unchanged', async () => {
      const result = await post('release', 'S2-D2-P1', mutation('release', 'V06', 2, 'api-v06-wrong-release'));
      const after = await shift('S2-D2-P1');
      assert.equal(result.status, 409); assert.equal(result.body.ok, false); assert.equal(result.body.error?.code, 'NOT_HOLDER'); assert.equal(after.holderId, 'V03'); assert.equal(after.version, 2);
      return { status: result.status, code: result.body.error?.code ?? null, holderId: after.holderId, version: after.version };
    });

    let originalClaimReceipt = null;
    await suite.check('BEH-07', 'BEH', 'A valid v2 claim increments version and returns a truthful receipt', 'V04 claims S1-D2-P1 with expectedVersion 1: 200 receipt fields match request, holder V04, version 2, parseable acceptedAt', async () => {
      const result = await post('claim', 'S1-D2-P1', mutation('claim', 'V04', 1, DAY1_KEYS[0]));
      assert.equal(result.status, 200, `status ${result.status} body ${JSON.stringify(result.body)}`); assert.equal(result.body.ok, true);
      const receipt = result.body.receipt; originalClaimReceipt = receipt;
      assert.equal(receipt.mutationId, DAY1_KEYS[0]); assert.equal(receipt.action, 'claim'); assert.equal(receipt.shiftId, 'S1-D2-P1'); assert.equal(receipt.volunteerId, 'V04'); assert.equal(receipt.holderId, 'V04'); assert.equal(receipt.version, 2);
      assert.ok(!Number.isNaN(Date.parse(receipt.acceptedAt)), 'acceptedAt parseable');
      const after = await shift('S1-D2-P1'); assert.equal(after.holderId, 'V04'); assert.equal(after.holderName, '麦冬'); assert.equal(after.version, 2);
      return { status: result.status, receipt, roster: { holderId: after.holderId, holderName: after.holderName, version: after.version } };
    });

    await suite.check('BEH-08', 'BEH', 'Stale claim version is rejected with 409 STALE_VERSION and current holder', 'S1-D2-P1 at version 2; V08 claim with expectedVersion 1 is 409 code STALE_VERSION, error.current={version:2,holderId:V04,holderName:麦冬}, roster unchanged', async () => {
      const result = await post('claim', 'S1-D2-P1', mutation('claim', 'V08', 1, 'api-v08-stale-claim-01'));
      const after = await shift('S1-D2-P1');
      assert.equal(result.status, 409); assert.equal(result.body.ok, false); assert.equal(result.body.error?.code, 'STALE_VERSION');
      assert.equal(result.body.error?.current?.shiftId, 'S1-D2-P1'); assert.equal(result.body.error?.current?.version, 2); assert.equal(result.body.error?.current?.holderId, 'V04'); assert.equal(result.body.error?.current?.holderName, '麦冬');
      assert.equal(after.holderId, 'V04'); assert.equal(after.version, 2);
      return { status: result.status, code: result.body.error?.code, current: result.body.error?.current, after: { holderId: after.holderId, version: after.version } };
    });

    await suite.check('BEH-09', 'BEH', 'Stale release version is rejected with 409 STALE_VERSION and no write', 'V04 release of S1-D2-P1 with expectedVersion 1 is 409 STALE_VERSION; actual holder V04 and version 2 remain', async () => {
      const result = await post('release', 'S1-D2-P1', mutation('release', 'V04', 1, 'api-v04-stale-release'));
      const after = await shift('S1-D2-P1');
      assert.equal(result.status, 409); assert.equal(result.body.error?.code, 'STALE_VERSION'); assert.equal(after.holderId, 'V04'); assert.equal(after.version, 2);
      return { status: result.status, code: result.body.error?.code ?? null, after: { holderId: after.holderId, version: after.version } };
    });

    await suite.check('BEH-10', 'BEH', 'Replaying the same key and payload five times returns the original receipt and writes once', 'five replays all 200 with receipt deep-equal to original; roster S1-D2-P1 still version 2 holder V04', async () => {
      assert.ok(originalClaimReceipt, 'BEH-07 must have produced a receipt');
      const receipts = [];
      for (let i = 0; i < 5; i += 1) {
        const result = await post('claim', 'S1-D2-P1', mutation('claim', 'V04', 1, DAY1_KEYS[0]));
        assert.equal(result.status, 200, `replay ${i} status ${result.status} code ${result.body?.error?.code}`); receipts.push(result.body.receipt);
        assert.deepEqual(result.body.receipt, originalClaimReceipt, `replay ${i} differs`);
      }
      const after = await shift('S1-D2-P1'); assert.equal(after.holderId, 'V04'); assert.equal(after.version, 2);
      return { replayStatuses: [200,200,200,200,200], sameReceipt: true, acceptedAt: originalClaimReceipt.acceptedAt, after: { holderId: after.holderId, version: after.version } };
    });

    await suite.check('BEH-11', 'BEH', 'Receipt replay and committed state survive a full server restart', 'after SIGTERM/restart on same DB: same-key replay is 200 original receipt; S1-D2-P1 stays holder V04 version 2; V06 prior claims persist', async () => {
      assert.ok(originalClaimReceipt, 'original receipt missing');
      await boot(mainDb, 'api-restart');
      const replay = await post('claim', 'S1-D2-P1', mutation('claim', 'V04', 1, DAY1_KEYS[0]));
      assert.equal(replay.status, 200, `replay after restart ${replay.status} ${JSON.stringify(replay.body)}`);
      assert.deepEqual(replay.body.receipt, originalClaimReceipt);
      const after = await shift('S1-D2-P1'); assert.equal(after.holderId, 'V04'); assert.equal(after.version, 2);
      const v06a = await shift('S2-D1-P2'); assert.equal(v06a.holderId, 'V06'); assert.equal(v06a.version, 2);
      return { status: replay.status, sameReceipt: true, persisted: [{ shiftId: 'S1-D2-P1', holderId: after.holderId, version: after.version }, { shiftId: 'S2-D1-P2', holderId: v06a.holderId, version: v06a.version }] };
    });

    await suite.check('BEH-12', 'BEH', 'Reusing a successful key for a different payload is rejected and cannot overwrite or hide the original receipt', 'V04 release S1-D2-P1 version 2 with original key is 409 IDEMPOTENCY_PAYLOAD_MISMATCH, state stays holder V04 version 2; original claim replay still returns original receipt', async () => {
      assert.ok(originalClaimReceipt, 'original receipt missing');
      const mismatch = await post('release', 'S1-D2-P1', mutation('release', 'V04', 2, DAY1_KEYS[0]));
      const after = await shift('S1-D2-P1');
      assert.equal(mismatch.status, 409, `mismatch status ${mismatch.status}`); assert.equal(mismatch.body.ok, false); assert.equal(mismatch.body.error?.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');
      assert.equal(after.holderId, 'V04'); assert.equal(after.version, 2);
      const replay = await post('claim', 'S1-D2-P1', mutation('claim', 'V04', 1, DAY1_KEYS[0])); assert.equal(replay.status, 200); assert.deepEqual(replay.body.receipt, originalClaimReceipt);
      return { mismatchStatus: mismatch.status, mismatchCode: mismatch.body.error?.code, after: { holderId: after.holderId, version: after.version }, originalReplayStatus: replay.status };
    });

    await suite.check('BEH-13', 'BEH', 'Six concurrent identical requests share exactly one accepted write and an identical receipt', 'V08 fires 6 simultaneous S1-D2-P4 claims (version 1, same key); all 200, all receipts deep-equal holder V08 version 2, roster version 2', async () => {
      const body = mutation('claim', 'V08', 1, 'api-v08-concurrent-0001');
      const results = await Promise.all(Array.from({ length: 6 }, () => post('claim', 'S1-D2-P4', body)));
      const summary = results.map((r) => ({ status: r.status, receipt: r.body?.receipt ?? null, code: r.body?.error?.code ?? null }));
      for (const item of summary) assert.equal(item.status, 200, `concurrent status ${item.status} code ${item.code}`);
      const first = summary[0].receipt; assert.equal(first.holderId, 'V08'); assert.equal(first.version, 2);
      for (const item of summary) assert.deepEqual(item.receipt, first, 'receipts differ');
      const after = await shift('S1-D2-P4'); assert.equal(after.holderId, 'V08'); assert.equal(after.version, 2);
      return { statuses: summary.map((item) => item.status), identicalReceipt: true, acceptedAt: first.acceptedAt, after: { holderId: after.holderId, version: after.version } };
    });

    await suite.check('BEH-14', 'BEH', 'Different volunteers may safely use the same clientMutationId without interfering', 'V05 claim S1-D3-P1 and V07 claim S3-D3-P1 with identical key both 200; receipts differ by volunteer/shift; both held at version 2', async () => {
      const sharedKey = 'api-shared-key-0001';
      const a = await post('claim', 'S1-D3-P1', mutation('claim', 'V05', 1, sharedKey));
      const b = await post('claim', 'S3-D3-P1', mutation('claim', 'V07', 1, sharedKey));
      assert.equal(a.status, 200, `V05 status ${a.status} ${JSON.stringify(a.body)}`); assert.equal(b.status, 200, `V07 status ${b.status} ${JSON.stringify(b.body)}`);
      assert.equal(a.body.receipt.mutationId, sharedKey); assert.equal(b.body.receipt.mutationId, sharedKey); assert.equal(a.body.receipt.volunteerId, 'V05'); assert.equal(b.body.receipt.volunteerId, 'V07');
      const s1 = await shift('S1-D3-P1'); const s3 = await shift('S3-D3-P1');
      assert.equal(s1.holderId, 'V05'); assert.equal(s1.version, 2); assert.equal(s3.holderId, 'V07'); assert.equal(s3.version, 2);
      return { sharedKey, first: { volunteerId: a.body.receipt.volunteerId, shiftId: a.body.receipt.shiftId, version: a.body.receipt.version }, second: { volunteerId: b.body.receipt.volunteerId, shiftId: b.body.receipt.shiftId, version: b.body.receipt.version } };
    });

    await suite.check('BEH-15', 'BEH', 'Ten races of two volunteers on one version produce exactly one winner and one STALE_VERSION', 'in each of 10 fresh-DB rounds, V03 vs V06 claim S2-D1-P1 at version 1 concurrently: statuses are one 200 + one 409 STALE_VERSION; final holder is winner at version 2', async () => {
      const rounds = [];
      for (let i = 0; i < 10; i += 1) {
        await boot(path.join(tempRoot, `api-race-${i}.sqlite`), `api-race-${i}`);
        const aBody = mutation('claim', 'V03', 1, `api-race-${i}-v03-0001`);
        const bBody = mutation('claim', 'V06', 1, `api-race-${i}-v06-0001`);
        const [a, b] = await Promise.all([post('claim', 'S2-D1-P1', aBody), post('claim', 'S2-D1-P1', bBody)]);
        const entries = [{ who: 'V03', r: a }, { who: 'V06', r: b }];
        const winners = entries.filter((entry) => entry.r.status === 200); const losers = entries.filter((entry) => entry.r.status === 409);
        const after = await shift('S2-D1-P1');
        const row = { round: i + 1, statuses: entries.map((entry) => entry.r.status), winner: winners[0]?.who ?? null, loserCode: losers[0]?.r.body?.error?.code ?? null, final: { holderId: after.holderId, version: after.version } };
        rounds.push(row);
        assert.equal(winners.length, 1, `round ${i + 1}: expected exactly one 200, got ${JSON.stringify(row)}`);
        assert.equal(losers.length, 1, `round ${i + 1}: expected exactly one 409, got ${JSON.stringify(row)}`);
        assert.equal(losers[0].r.body.ok, false); assert.equal(losers[0].r.body.error?.code, 'STALE_VERSION', `round ${i + 1}: loser code ${row.loserCode}`);
        assert.equal(losers[0].r.body.error?.current?.version, 2); assert.equal(losers[0].r.body.error?.current?.holderId, winners[0].who);
        assert.equal(after.holderId, winners[0].who); assert.equal(after.version, 2);
      }
      return { rounds: rounds.length, allExactlyOneWinner: true, details: rounds };
    });

    await suite.check('BEH-16', 'BEH', 'A valid release increments version, clears the holder and cannot be repeated by a non-holder', 'after restart on main DB, V04 release S1-D2-P1 version 2: 200 receipt holderId null version 3; roster free version 3; another release 409 unchanged', async () => {
      await boot(mainDb, 'api-release');
      const before = await shift('S1-D2-P1'); assert.equal(before.holderId, 'V04'); assert.equal(before.version, 2);
      const result = await post('release', 'S1-D2-P1', mutation('release', 'V04', 2, 'api-v04-release-0001'));
      assert.equal(result.status, 200, `release status ${result.status} ${JSON.stringify(result.body)}`);
      const receipt = result.body.receipt;
      assert.equal(receipt.mutationId, 'api-v04-release-0001'); assert.equal(receipt.action, 'release'); assert.equal(receipt.holderId, null); assert.equal(receipt.version, 3); assert.equal(receipt.volunteerId, 'V04'); assert.equal(receipt.shiftId, 'S1-D2-P1');
      const after = await shift('S1-D2-P1'); assert.equal(after.holderId, null); assert.equal(after.holderName, null); assert.equal(after.version, 3);
      const again = await post('release', 'S1-D2-P1', mutation('release', 'V04', 3, 'api-v04-release-again'));
      const final = await shift('S1-D2-P1');
      assert.equal(again.status, 409); assert.equal(again.body.ok, false); assert.equal(final.holderId, null); assert.equal(final.version, 3);
      return { releaseStatus: result.status, receipt, after: { holderId: after.holderId, version: after.version }, repeatStatus: again.status, finalVersion: final.version };
    });

    await suite.check('BEH-17', 'BEH', 'Nonexistent shifts are 404 and a failed rule mutation never becomes a replayable success', 'V04 cannot claim nonexistent S1-D9-P1 -> 404 both times; V04 failed unqualified S3-D6-P4 -> 403 NOT_QUALIFIED both times and leaves it open; the same volunteer/key then validly claims S1-D6-P4 -> 200 version 2; S3 unchanged', async () => {
      const missing = await post('claim', 'S1-D9-P1', mutation('claim', 'V04', 1, 'api-missing-0001'));
      const missingAgain = await post('claim', 'S1-D9-P1', mutation('claim', 'V04', 1, 'api-missing-0001'));
      assert.equal(missing.status, 404, `nonexistent shift status ${missing.status}`); assert.equal(missing.body.ok, false);
      assert.equal(missingAgain.status, 404, `nonexistent replay status ${missingAgain.status}`);
      const failureKey = 'api-failed-rule-key-0001';
      const beforeS3 = await shift('S3-D6-P4'); assert.equal(beforeS3.holderId, null); assert.equal(beforeS3.version, 1);
      const blocked = await post('claim', 'S3-D6-P4', mutation('claim', 'V04', 1, failureKey));
      const blockedAgain = await post('claim', 'S3-D6-P4', mutation('claim', 'V04', 1, failureKey));
      assert.equal(blocked.status, 403); assert.equal(blocked.body.error?.code, 'NOT_QUALIFIED');
      assert.equal(blockedAgain.status, 403, 'failed rule request was wrongly stored as success'); assert.equal(blockedAgain.body.error?.code, 'NOT_QUALIFIED');
      const afterS3 = await shift('S3-D6-P4'); assert.equal(afterS3.holderId, null); assert.equal(afterS3.version, 1);
      const valid = await post('claim', 'S1-D6-P4', mutation('claim', 'V04', 1, failureKey));
      assert.equal(valid.status, 200, `failed key blocked valid retry: ${valid.status} ${valid.body?.error?.code}`); assert.equal(valid.body.receipt?.holderId, 'V04'); assert.equal(valid.body.receipt?.version, 2);
      const afterS1 = await shift('S1-D6-P4'); assert.equal(afterS1.holderId, 'V04'); assert.equal(afterS1.version, 2);
      return { nonexistentStatuses: [missing.status, missingAgain.status], failedRuleStatuses: [blocked.status, blockedAgain.status], sameKeyValidClaim: valid.status, s3After: { holderId: afterS3.holderId, version: afterS3.version }, s1After: { holderId: afterS1.holderId, version: afterS1.version } };
    });
  } finally {
    await app.stop();
    if (!Array.isArray(suite.startupHistory)) suite.startupHistory = [];
    suite.startupHistory.push(...app.startupHistory.map((item) => ({ suite: 'api', ...item })));
  }
}
