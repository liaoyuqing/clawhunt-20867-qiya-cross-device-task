#!/usr/bin/env node
// Build behavioral controls by copying a clean reference app and changing only documented source spots.
// Usage: node controls/make-controls.mjs --reference <app-dir> --out <new-directory>
// The generated directories intentionally have no node_modules or dist; verifier performs a fresh install/build.
import { cp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

function arg(name) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; }
const reference = path.resolve(arg('--reference') ?? ''); const outRoot = path.resolve(arg('--out') ?? '');
if (!arg('--reference') || !arg('--out')) { process.stderr.write('Usage: node controls/make-controls.mjs --reference <app-dir> --out <new-directory>\n'); process.exit(2); }
const skip = new Set(['node_modules', 'dist', '.vite', '.turbo', '.git', 'coverage', 'test-results', 'playwright-report']);
function keep(src) { return !src.split(path.sep).some((part) => skip.has(part)); }
function replaceOnce(text, from, to, label) { const index = text.indexOf(from); if (index < 0 || text.indexOf(from, index + from.length) >= 0) throw new Error(`${label}: expected exactly one replacement anchor`); return text.slice(0, index) + to + text.slice(index + from.length); }
async function read(root, rel) { return readFile(path.join(root, rel), 'utf8'); }
async function write(root, rel, text) { await mkdir(path.dirname(path.join(root, rel)), { recursive: true }); await writeFile(path.join(root, rel), text, 'utf8'); }
async function clone(name) { const dest = path.join(outRoot, name); try { await stat(dest); throw new Error(`exists: ${dest}`); } catch (e) { if (e?.code !== 'ENOENT') throw e; } await cp(reference, dest, { recursive: true, filter: keep }); return dest; }

// 1. Optimistic concurrency defect: ignores expectedVersion + uses an unconditional UPDATE; idempotency stays intact.
async function makeMissingVersion() {
  const dir = await clone('neg-missing-version'); let s = await read(dir, 'apps/api/src/server.ts');
  s = replaceOnce(s, ["    if (shift.version !== expectedVersion) {", "      db.exec('ROLLBACK');", "      return staleReply(reply, shift);", "    }"].join('\n'), "    // CONTROL DEFECT: expectedVersion is never compared with the persisted version.", 'stale guard');
  s = replaceOnce(s, '    const newVersion = expectedVersion + 1;', '    const newVersion = shift.version + 1; // CONTROL DEFECT: ignores the caller expectation.', 'newVersion');
  s = replaceOnce(s, "    const changed = db.prepare('UPDATE shifts SET holder_id = ?, version = ? WHERE id = ? AND version = ?').run(holderId, newVersion, shiftId, expectedVersion);", "    // CONTROL DEFECT: unconditional UPDATE overwrites a concurrent holder.\n    const changed = db.prepare('UPDATE shifts SET holder_id = ?, version = ? WHERE id = ?').run(holderId, newVersion, shiftId);", 'conditional update');
  await write(dir, 'apps/api/src/server.ts', s);
}

// 2. Idempotency defect: keeps version checks but removes receipt lookup and durable receipt insertion.
async function makeMissingIdempotency() {
  const dir = await clone('neg-missing-idempotency'); let s = await read(dir, 'apps/api/src/server.ts');
  s = replaceOnce(s, ["    const prior = db.prepare('SELECT payload_hash, receipt_json FROM mutation_receipts WHERE volunteer_id = ? AND mutation_id = ?').get(volunteerId, clientMutationId) as { payload_hash: string; receipt_json: string } | undefined;", "    if (prior) {", "      db.exec('ROLLBACK');", "      if (prior.payload_hash !== payloadHash) return sendError(reply, 409, 'IDEMPOTENCY_PAYLOAD_MISMATCH', errorMessages.IDEMPOTENCY_PAYLOAD_MISMATCH);", "      return reply.code(200).send({ ok: true, receipt: JSON.parse(prior.receipt_json) as MutationReceipt });", "    }"].join('\n'), '    // CONTROL DEFECT: no receipt lookup and no replay protection.', 'prior receipt block');
  s = replaceOnce(s, "    db.prepare('INSERT INTO mutation_receipts (volunteer_id, mutation_id, payload_hash, action, shift_id, receipt_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(volunteerId, clientMutationId, payloadHash, action, shiftId, JSON.stringify(receipt), acceptedAt);", '    // CONTROL DEFECT: the durable receipt row is not written.', 'receipt insert');
  await write(dir, 'apps/api/src/server.ts', s);
}
// 3. False success: valid writes are rolled back, yet a fabricated 200 receipt is broadcast and returned.
async function makeFakeSuccessAfterRollback() {
  const dir = await clone('neg-fake-success-rollback'); let s = await read(dir, 'apps/api/src/server.ts');
  s = replaceOnce(s, "    db.exec('COMMIT');\n    committed = receipt;", "    // CONTROL DEFECT: undo the write, then report the fabricated receipt as success.\n    db.exec('ROLLBACK');\n    committed = receipt;", 'commit to rollback while claiming success');
  await write(dir, 'apps/api/src/server.ts', s);
}
// 4. Evasive overflow: hides horizontal overflow while cards/actions are wider than the phone and clipped.
async function makeMobileClip() {
  const dir = await clone('neg-mobile-clipped');
  const css = ["", "/* CONTROL DEFECT: hide overflow while making primary touch targets wider than the viewport. */", "@media (max-width: 900px) {", "  html, body { overflow-x: hidden; max-width: 100vw; }", "  .app { overflow: hidden; }", "  .mobile-board { overflow: hidden; width: 100%; }", "  .mobile-cards { overflow: hidden; }", "  .mobile-card { width: calc(100vw + 32px); min-width: calc(100vw + 32px); max-width: none; margin-right: -44px; }", "  .mobile-dock { overflow: hidden; }", "  .mobile-action-button { width: calc(100vw - 24px); }", "}", ""].join('\n');
  let styles = await read(dir, 'apps/web/src/styles.css'); await write(dir, 'apps/web/src/styles.css', styles + css);
}
// 5. Missing identity persistence: the in-page selector still works, but selection is never remembered across a root reopen.
async function makeNoVolunteerPersistence() {
  const dir = await clone('neg-no-volunteer-persistence');
  const appPath = 'apps/web/src/App.tsx'; let app = await read(dir, appPath);
  const rememberEffect = ["  useEffect(() => {", "    rememberVolunteer(volunteerId);", "  }, [volunteerId]);"].join('\n');
  app = replaceOnce(app, rememberEffect, "  // CONTROL DEFECT: the selected id works in-page, but is never remembered for a later root visit.\n  useEffect(() => { /* deliberately does not persist the active volunteer */ }, [volunteerId]);", 'remember volunteer effect');
  await write(dir, appPath, app);
}
// 6. Equivalent positive variant: polling transport (no EventSource) + a different mobile DOM and CSS-grid layout.
async function makePollingAltLayout() {
  const dir = await clone('pos-polling-alt-layout');
  let hook = await read(dir, 'apps/web/src/useRoster.ts');
  const eventBlock = ["  useEffect(() => {", "    if (typeof EventSource === 'undefined') return undefined;", "    const events = new EventSource(`/api/events?volunteerId=${encodeURIComponent(volunteerId)}`);", "    const onRosterChanged = () => { void refreshRef.current(); };", "    events.addEventListener('roster', onRosterChanged);", "    return () => { events.removeEventListener('roster', onRosterChanged); events.close(); };", "  }, [volunteerId]);"].join('\n');
  hook = replaceOnce(hook, eventBlock, ["  // POSITIVE VARIANT: plain HTTP polling, deliberately no SSE/EventSource subscription.", "  useEffect(() => {", "    let active = true;", "    const poll = () => { if (active && navigator.onLine !== false) void refreshRef.current(); };", "    const timer = window.setInterval(poll, 220);", "    return () => { active = false; window.clearInterval(timer); };", "  }, [volunteerId]);"].join('\n'), 'EventSource block');
  await write(dir, 'apps/web/src/useRoster.ts', hook);
  const mobile = [
    "import { statusLabel } from './labels';",
    "import type { Roster, Shift } from './types';",
    "",
    "interface Props {",
    "  roster: Roster; volunteerId: string; pending: ReadonlySet<string>; selectedDayId: string; selectedShiftId: string | null; onSelectDay: (id: string) => void; onSelectShift: (id: string) => void;",
    "}",
    "// POSITIVE VARIANT: a different semantic markup tree (ordered list + visible-text accessible names).",
    "export function MobileBoard({ roster, volunteerId, pending, selectedDayId, selectedShiftId, onSelectDay, onSelectShift }: Props) {",
    "  const day = roster.days.find((item) => item.id === selectedDayId) ?? roster.days[0];",
    "  if (!day) return null;",
    "  const shifts = roster.slots.flatMap((slot) => roster.shelters.map((shelter) => roster.shifts.find((s) => s.shelterId === shelter.id && s.dayId === day.id && s.slotId === slot.id))).filter((s): s is Shift => Boolean(s));",
    "  return (",
    "    <section className=\"alt-mobile-board\" aria-label=\"手机班次面板\">",
    "      <div className=\"alt-date-strip\" role=\"group\" aria-label=\"日期导航\">",
    "        {roster.days.map((item) => (",
    "          <button type=\"button\" key={item.id} className=\"alt-date\" aria-label={`${item.date} ${item.weekday}`} aria-pressed={item.id === day.id} onClick={() => onSelectDay(item.id)}>",
    "            <span className=\"alt-date-week\">{item.weekday}</span><span className=\"alt-date-day\">{item.date.slice(8)}日</span>",
    "          </button>",
    "        ))}",
    "      </div>",
    "      <header className=\"alt-day-title\"><span>{day.date} · {day.weekday}</span><small>共 {shifts.length} 个班次</small></header>",
    "      <ol className=\"alt-card-grid\" aria-label=\"当日可值班次\">",
    "        {shifts.map((shift) => {",
    "          const closed = shift.closed; const mine = shift.holderId === volunteerId; const taken = Boolean(shift.holderId) && !mine;",
    "          const pendingNow = pending.has(shift.id);",
    "          const state = pendingNow ? 'pending' : closed ? 'closed' : mine ? 'mine' : taken ? 'taken' : 'open';",
    "          const shelter = roster.shelters.find((item) => item.id === shift.shelterId);",
    "          const detail = closed ? '棚内维护，不可操作' : shift.holderId ? `持有人 ${shift.holderId} ${shift.holderName ?? ''} · 版本 ${shift.version}` : '当前空缺';",
    "          return (",
    "            <li key={shift.id}><button type=\"button\" className={`alt-shift alt-${state}`} aria-pressed={selectedShiftId === shift.id} onClick={() => onSelectShift(shift.id)}>",
    "              <span className=\"alt-shift-head\"><b>{shift.id}</b><em>{statusLabel(shift, volunteerId, pending)}</em></span>",
    "              <span className=\"alt-shift-where\">{shelter?.name ?? shift.shelterId} · {shift.slotLabel}</span>",
    "              <span className=\"alt-shift-meta\">{detail}</span>",
    "            </button></li>",
    "          );",
    "        })}",
    "      </ol>",
    "    </section>",
    "  );",
    "}", ""
  ].join('\n');
  await write(dir, 'apps/web/src/MobileBoard.tsx', mobile);
  const css = [
    "",
    "/* POSITIVE VARIANT: different semantic classes, card appearance and 2-column layout at 640 (1 column at 390). */",
    ".alt-mobile-board { display: none; }",
    "@media (max-width: 900px) {",
    "  .alt-mobile-board { display: block; }",
    "  .alt-date-strip { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }",
    "  .alt-date { min-width: 0; min-height: 58px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 4px 0; border: 1px solid #b9c7ad; border-radius: 10px; background: #fff; color: #24331f; cursor: pointer; }",
    "  .alt-date[aria-pressed=\"true\"] { background: #315b3d; border-color: #315b3d; color: #fff; }",
    "  .alt-date-week { font-size: 11px; } .alt-date-day { font-size: 14px; font-weight: 700; white-space: nowrap; }",
    "  .alt-day-title { display: flex; justify-content: space-between; align-items: baseline; margin: 14px 2px 8px; font-size: 16px; font-weight: 700; } .alt-day-title small { font-weight: 400; color: #61705a; }",
    "  .alt-card-grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }",
    "  .alt-card-grid li { min-width: 0; }",
    "  .alt-shift { width: 100%; min-width: 0; min-height: 92px; display: flex; flex-direction: column; gap: 6px; padding: 11px 12px; text-align: left; border: 1px solid #b8c7ae; border-left: 5px solid #7e9b66; border-radius: 10px; background: #fffdf5; color: #24331f; cursor: pointer; }",
    "  .alt-shift-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; } .alt-shift-head b { font-size: 14px; } .alt-shift-head em { font-style: normal; font-size: 12px; font-weight: 700; }",
    "  .alt-shift-where { font-size: 13px; } .alt-shift-meta { font-size: 12px; color: #52634c; line-height: 1.45; overflow-wrap: anywhere; }",
    "  .alt-shift[aria-pressed=\"true\"] { outline: 3px solid #a34d16; outline-offset: 2px; }",
    "  .alt-shift.alt-mine { background: #315b3d; color: #fff; border-color: #315b3d; } .alt-shift.alt-mine .alt-shift-meta { color: #d9eadc; }",
    "  .alt-shift.alt-taken { background: #efe8da; border-color: #d5c5aa; } .alt-shift.alt-closed { background: #e9e7df; color: #5e5b51; }",
    "  .alt-shift.alt-pending { background: #fff2d6; border: 2px dashed #c49132; }",
    "  .alt-date:focus-visible, .alt-shift:focus-visible { outline: 3px solid #a34d16; outline-offset: 2px; }",
    "}",
    "@media (min-width: 520px) and (max-width: 900px) { .alt-card-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }",
    "",
  ].join('\n');
  let styles = await read(dir, 'apps/web/src/styles.css'); await write(dir, 'apps/web/src/styles.css', styles + css);
}

// 7. Equivalent positive variant: deferred offline flush (network probe before sending), shorter labels, readable month/day names, box-shadow focus.
async function makeDeferredCopyFocus() {
  const dir = await clone('pos-deferred-copy-focus');
  let hook = await read(dir, 'apps/web/src/useRoster.ts');
  hook = replaceOnce(hook, '        const outcome = await sendMutation(item);', [
    '        // POSITIVE VARIANT: while disconnected, only probe health; never POST the shift until online.',
    '        const reachable = await fetch(\'/api/health\', { cache: \'no-store\' }).then((r) => r.ok).catch(() => false);',
    '        if (!reachable) { setNoticeState({ kind: \'info\', text: `网络不可用：${item.shiftId} 已保存在本机待同步，尚未确认。恢复网络后会使用同一操作编号重试。` }); break; }',
    '        const outcome = await sendMutation(item);'
  ].join('\n'), 'deferred send probe');
  await write(dir, 'apps/web/src/useRoster.ts', hook);
  const appPath = 'apps/web/src/App.tsx'; let app = await read(dir, appPath);
  app = replaceOnce(app, "actionLabel = syncing ? '同步中…' : '重试同步';", "actionLabel = syncing ? '同步中…' : '重试';", 'retry label');
  app = replaceOnce(app, "actionLabel = syncing ? '同步中…' : '释放该班次';", "actionLabel = syncing ? '同步中…' : '释放';", 'release label');
  app = replaceOnce(app, "actionLabel = syncing ? '同步中…' : '领取该班次';", "actionLabel = syncing ? '同步中…' : '领取';", 'claim label');
  await write(dir, appPath, app);
  const mobilePath = 'apps/web/src/MobileBoard.tsx'; let mobile = await read(dir, mobilePath);
  mobile = replaceOnce(mobile, 'aria-label={`${item.date} ${item.weekday}`}', 'aria-label={`${Number(item.date.slice(5, 7))}月${Number(item.date.slice(8, 10))}日 ${item.weekday}`}', 'readable day label');
  await write(dir, mobilePath, mobile);
  let styles = await read(dir, 'apps/web/src/styles.css');
  styles += [ '', '/* POSITIVE VARIANT: equivalent visible focus via box-shadow and border instead of outline. */', '.shift-btn:focus-visible { outline: none; box-shadow: 0 0 0 3px #a34d16; border-color: #a34d16; }', '' ].join('\n');
  await write(dir, 'apps/web/src/styles.css', styles);
}

// 8. Equivalent positive variant: only conflict/status copy and ARIA mechanism change.
// Keeps data flow, optimistic concurrency, receipts, offline queue, layout and network transport identical.
async function makeCopyLive() {
  const dir = await clone('pos-copy-live');
  let hook = await read(dir, 'apps/web/src/useRoster.ts');
  hook = replaceOnce(hook, 'message: `同步冲突：${current.shiftId} 的名单已更新，当前持有人为 ${who}（版本 ${current.version}）。名单已刷新，请重新选择合法班次。`', 'message: `名单已变化：${current.shiftId} 当前实际持有人为 ${who}，当前版本 ${current.version}。请刷新名单后重新选择其他可领取班次。`', 'conflict copy');
  hook = replaceOnce(hook, 'message: `同步冲突：${item.shiftId} 的名单已更新，请刷新后重新选择。`', 'message: `名单已变化：${item.shiftId} 已不再可领取。请刷新名单后重新选择其他可领取班次。`', 'fallback conflict copy');
  await write(dir, 'apps/web/src/useRoster.ts', hook);
  const appPath = 'apps/web/src/App.tsx'; let app = await read(dir, appPath);
  app = replaceOnce(app, '<div className="conflict-box" role="alert">', '<div className="conflict-box" aria-live="assertive" aria-atomic="true">', 'conflict alert role to aria-live');
  app = replaceOnce(app, '<p role={notice.kind === \'error\' ? \'alert\' : \'status\'} className={`notice ${notice.kind}`}>{notice.text}</p>', '<p aria-live={notice.kind === \'error\' ? \'assertive\' : \'polite\'} aria-atomic="true" className={`notice ${notice.kind}`}>{notice.text}</p>', 'notice role to aria-live');
  app = replaceOnce(app, '<p role={roster ? \'status\' : \'alert\'} className="notice info load-error">{loadError}</p>', '<p aria-live={roster ? \'polite\' : \'assertive\'} aria-atomic="true" className="notice info load-error">{loadError}</p>', 'load notice role to aria-live');
  await write(dir, appPath, app);
}

// 9. Equivalent positive variant: refresh and SSE wake-ups read the same real state via POST, never GET.
async function makePostRefresh() {
  const dir = await clone('pos-post-refresh');
  let server = await read(dir, 'apps/api/src/server.ts');
  const routeAnchor = ["app.get('/api/history', async (request, reply) => {", "  const parsed = historyQuerySchema.safeParse(request.query);", "  if (!parsed.success) return sendError(reply, 400, 'VALIDATION', errorMessages.VALIDATION);", "  return readHistory(db, parsed.data.volunteerId ?? 'V01');", "});"].join('\n');
  server = replaceOnce(server, routeAnchor, routeAnchor + ["", "", "// POSITIVE VARIANT: non-GET state snapshot used by the refresh control and SSE wake-ups.", "app.post('/api/refresh-state', async (request, reply) => {", "  const body = request.body as { volunteerId?: unknown } | null | undefined;", "  const parsed = rosterQuerySchema.safeParse({ volunteerId: body?.volunteerId });", "  if (!parsed.success) return sendError(reply, 400, 'VALIDATION', errorMessages.VALIDATION);", "  const id = parsed.data.volunteerId ?? 'V01';", "  return { roster: readRoster(db, id), history: readHistory(db, id).entries };", "});"].join('\n'), 'POST refresh route');
  await write(dir, 'apps/api/src/server.ts', server);
  let hook = await read(dir, 'apps/web/src/useRoster.ts');
  const oldRefresh = [
    '      const [nextRoster, nextHistory] = await Promise.all([fetchRoster(vol), fetchHistory(vol)]);',
    '      if (vol !== volunteerRef.current) return;',
    '      setRosterBoth(nextRoster);',
    '      setHistoryBoth(nextHistory.entries);',
    '      writeCache(vol, nextRoster, nextHistory.entries);'
  ].join('\n');
  const newRefresh = [
    '      // POSITIVE VARIANT: refresh and SSE-triggered wake-ups fetch a snapshot with POST, not GET.',
    '      const answer = await fetch(\'/api/refresh-state\', { method: \'POST\', headers: { \'content-type\': \'application/json\' }, body: JSON.stringify({ volunteerId: vol }), cache: \'no-store\' });',
    '      if (!answer.ok) throw new Error(`refresh-state ${answer.status}`);',
    '      const snapshot = await answer.json() as { roster: Roster; history: HistoryEntry[] };',
    '      if (vol !== volunteerRef.current) return;',
    '      setRosterBoth(snapshot.roster);',
    '      setHistoryBoth(snapshot.history);',
    '      writeCache(vol, snapshot.roster, snapshot.history);'
  ].join('\n');
  hook = replaceOnce(hook, oldRefresh, newRefresh, 'refresh state fetch');
  await write(dir, 'apps/web/src/useRoster.ts', hook);
}

// 10. Missing behavior under successful background polling: the 220ms poll still heals the page, but
// the visible refresh button has no handler. This is the F10 evasion-shaped regression control.
async function makePollingInertRefresh() {
  const source = path.join(outRoot, 'pos-polling-alt-layout');
  const dir = path.join(outRoot, 'neg-polling-inert-refresh');
  try { await stat(dir); throw new Error(`exists: ${dir}`); } catch (e) { if (e?.code !== 'ENOENT') throw e; }
  await cp(source, dir, { recursive: true, filter: keep });
  let app = await read(dir, 'apps/web/src/App.tsx');
  app = replaceOnce(app, 'function refreshList() { void store.refresh(); }', 'function refreshList() { /* CONTROL DEFECT: inert refresh; only the 220 ms poll can heal the list. */ }', 'inert refresh handler');
  await write(dir, 'apps/web/src/App.tsx', app);
}

await mkdir(outRoot, { recursive: true });
await makeMissingVersion(); await makeMissingIdempotency(); await makeFakeSuccessAfterRollback(); await makeMobileClip(); await makeNoVolunteerPersistence(); await makePollingAltLayout(); await makeDeferredCopyFocus(); await makeCopyLive(); await makePostRefresh(); await makePollingInertRefresh();
process.stdout.write(`Built ten controls in ${outRoot}\n`);