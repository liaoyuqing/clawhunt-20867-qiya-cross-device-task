// Deterministic synthetic fixture generator for QIYA. Run: node fixtures/generate-seed.mjs workspace|reference
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const variant = process.argv[2] === 'reference' ? 'reference' : 'workspace';
const here = path.dirname(fileURLToPath(import.meta.url));
const seedId = 'QIYA-SEED-2026-12-A';

const shelters = [
  { id: 'S1', name: '育芽棚', short: '育芽' },
  { id: 'S2', name: '观叶棚', short: '观叶' },
  { id: 'S3', name: '越冬棚', short: '越冬' },
];
const slots = [
  { id: 'P1', start: '08:00', end: '11:00' },
  { id: 'P2', start: '11:00', end: '14:00' },
  { id: 'P3', start: '14:00', end: '17:00' },
  { id: 'P4', start: '17:00', end: '20:00' },
];
const days = [
  ['D1', '2026-12-28'], ['D2', '2026-12-29'], ['D3', '2026-12-30'], ['D4', '2026-12-31'],
  ['D5', '2027-01-01'], ['D6', '2027-01-02'], ['D7', '2027-01-03'],
];
const volunteers = [
  ['V01', '林禾', 2, ['S1', 'S2']],
  ['V02', '苏满', 2, ['S1', 'S2', 'S3']],
  ['V03', '青栀', 2, ['S2', 'S3']],
  ['V04', '麦冬', 2, ['S1']],
  ['V05', '白榆', 2, ['S1', 'S3']],
  ['V06', '南星', 2, ['S2']],
  ['V07', '松萝', 2, ['S3']],
  ['V08', '云实', 2, ['S1', 'S2']],
  ['V09', '山奈', 2, ['S2', 'S3']],
];
const closed = new Map([
  ['S3-D3-P3', '越冬棚夜班前例行检修'],
  ['S3-D3-P4', '越冬棚夜班前例行检修'],
  ['S2-D5-P1', '观叶棚补光灯维护'],
  ['S1-D7-P4', '育芽棚育苗盘消毒'],
]);
const preoccupied = new Map([
  ['S2-D2-P1', 'V03'], ['S3-D1-P1', 'V05'], ['S3-D4-P2', 'V02'], ['S1-D3-P3', 'V04'],
  ['S2-D5-P3', 'V03'], ['S1-D4-P1', 'V04'], ['S3-D6-P1', 'V05'], ['S2-D6-P3', 'V03'],
]);
const history = [
  ['H-V01-1', 'V01', '2026-12-21', 'S1', 'P1', 3, 'completed', '2026-12-21T11:05:00+08:00'],
  ['H-V01-2', 'V01', '2026-12-23', 'S2', 'P3', 3, 'completed', '2026-12-23T17:05:00+08:00'],
  ['H-V01-3', 'V01', '2026-12-24', 'S1', 'P4', 3, 'completed', '2026-12-24T20:05:00+08:00'],
  ['H-V01-4', 'V01', '2026-12-26', 'S2', 'P2', 3, 'completed', '2026-12-26T14:05:00+08:00'],
  ['H-V02-1', 'V02', '2026-12-22', 'S3', 'P1', 3, 'completed', '2026-12-22T11:05:00+08:00'],
  ['H-V02-2', 'V02', '2026-12-25', 'S1', 'P2', 3, 'completed', '2026-12-25T14:05:00+08:00'],
];

function q(value) {
  if (value === null) return 'NULL';
  if (typeof value === 'number') return String(value);
  return "'" + String(value).replaceAll("'", "''") + "'";
}
const lines = [];
lines.push('-- ' + seedId + ': 100% synthetic community greenhouse rota for the QIYA task package.');
lines.push('-- Generated deterministically by fixtures/generate-seed.mjs; no real people, venues, customers or production data.');
lines.push('BEGIN;');
lines.push('CREATE TABLE shelters (id TEXT PRIMARY KEY, name TEXT NOT NULL, short TEXT NOT NULL);');
lines.push('CREATE TABLE volunteers (id TEXT PRIMARY KEY, name TEXT NOT NULL, daily_limit INTEGER NOT NULL CHECK (daily_limit > 0));');
lines.push('CREATE TABLE volunteer_qualifications (volunteer_id TEXT NOT NULL REFERENCES volunteers(id), shelter_id TEXT NOT NULL REFERENCES shelters(id), PRIMARY KEY (volunteer_id, shelter_id));');
lines.push('CREATE TABLE shifts (id TEXT PRIMARY KEY, shelter_id TEXT NOT NULL REFERENCES shelters(id), day_index INTEGER NOT NULL, date TEXT NOT NULL, slot_id TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0, closed_reason TEXT, holder_id TEXT REFERENCES volunteers(id), version INTEGER NOT NULL DEFAULT 1);');
lines.push('CREATE TABLE history (id TEXT PRIMARY KEY, volunteer_id TEXT NOT NULL REFERENCES volunteers(id), date TEXT NOT NULL, shelter_id TEXT NOT NULL REFERENCES shelters(id), slot_id TEXT NOT NULL, hours REAL NOT NULL, status TEXT NOT NULL, completed_at TEXT NOT NULL);');
if (variant === 'reference') {
  lines.push('CREATE TABLE mutation_receipts (volunteer_id TEXT NOT NULL, mutation_id TEXT NOT NULL, payload_hash TEXT NOT NULL, action TEXT NOT NULL, shift_id TEXT NOT NULL, receipt_json TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (volunteer_id, mutation_id));');
}
lines.push('CREATE INDEX idx_shifts_holder_date ON shifts(holder_id, date);');
lines.push('CREATE INDEX idx_shifts_day_slot ON shifts(day_index, slot_id, shelter_id);');
for (const { id, name, short } of shelters) lines.push('INSERT INTO shelters VALUES (' + [id, name, short].map(q).join(', ') + ');');
for (const [id, name, limit, quals] of volunteers) {
  lines.push('INSERT INTO volunteers VALUES (' + [id, name, limit].map(q).join(', ') + ');');
  for (const s of quals) lines.push('INSERT INTO volunteer_qualifications VALUES (' + [id, s].map(q).join(', ') + ');');
}
for (let di = 0; di < days.length; di += 1) {
  const [dayId, date] = days[di];
  for (let si = 0; si < slots.length; si += 1) {
    const slot = slots[si];
    for (const shelter of shelters) {
      const id = shelter.id + '-' + dayId + '-' + slot.id;
      const holder = preoccupied.get(id) ?? null;
      const reason = closed.get(id) ?? null;
      const version = holder ? 2 : 1;
      lines.push('INSERT INTO shifts VALUES (' + [id, shelter.id, di + 1, date, slot.id, date + 'T' + slot.start + ':00+08:00', date + 'T' + slot.end + ':00+08:00', reason ? 1 : 0, reason, holder, version].map(q).join(', ') + ');');
    }
  }
}
for (const row of history) lines.push('INSERT INTO history VALUES (' + row.map(q).join(', ') + ');');
lines.push('COMMIT;');
const target = path.join(here, 'seed.sql');
fs.writeFileSync(target, lines.join('\n') + '\n', 'utf8');
process.stdout.write('wrote ' + target + ' (' + variant + '), lines=' + lines.length + '\n');
