import { DAYS, SLOTS } from '@qiya/domain';
import { API_CONTRACT } from '@qiya/contracts';
import type { Db } from './db.js';
import type { ShiftRow, VolunteerRow } from './types.js';

export function readRoster(db: Db, volunteerId: string) {
  const shelters = db.prepare('SELECT id, name, short FROM shelters ORDER BY id').all() as Array<{ id: string; name: string; short: string }>;
  const volunteers = db.prepare('SELECT id, name, daily_limit AS dailyLimit FROM volunteers ORDER BY id').all() as Array<{ id: string; name: string; dailyLimit: number }>;
  const qualifications = db.prepare('SELECT volunteer_id AS volunteerId, shelter_id AS shelterId FROM volunteer_qualifications ORDER BY volunteer_id, shelter_id').all() as Array<{ volunteerId: string; shelterId: string }>;
  const rows = db.prepare('SELECT id, shelter_id, day_index, date, slot_id, starts_at, ends_at, closed, closed_reason, holder_id, version FROM shifts ORDER BY day_index, slot_id, shelter_id').all() as ShiftRow[];
  const historyCount = (db.prepare('SELECT COUNT(*) AS n FROM history WHERE volunteer_id = ?').get(volunteerId) as { n: number }).n;
  const shifts = rows.map((r) => {
    const holder = volunteers.find((v) => v.id === r.holder_id) ?? null;
    const day = DAYS[r.day_index - 1];
    const slot = SLOTS.find((s) => s.id === r.slot_id);
    return {
      id: r.id,
      shelterId: r.shelter_id,
      dayId: day ? day.id : `D${r.day_index}`,
      date: r.date,
      slotId: r.slot_id,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      slotLabel: slot ? slot.label : r.slot_id,
      closed: Boolean(r.closed),
      closedReason: r.closed_reason,
      holderId: r.holder_id,
      holderName: holder ? holder.name : null,
      version: r.version,
    };
  });
  return {
    contract: API_CONTRACT,
    generatedAt: new Date().toISOString(),
    volunteerId,
    volunteers,
    shelters,
    qualifications,
    days: DAYS,
    slots: SLOTS,
    historyCount,
    shifts,
  };
}

export function readHistory(db: Db, volunteerId: string) {
  const rows = db.prepare([
    'SELECT h.id, h.date, h.shelter_id AS shelterId, s.name AS shelterName, h.slot_id AS slotId, h.hours, h.status, h.completed_at AS completedAt',
    'FROM history h JOIN shelters s ON s.id = h.shelter_id',
    'WHERE h.volunteer_id = ?',
    'ORDER BY h.date DESC, h.id ASC',
  ].join(' ')).all(volunteerId) as Array<{ id: string; date: string; shelterId: string; shelterName: string; slotId: string; hours: number; status: string; completedAt: string }>;
  const entries = rows.map((r) => {
    const slot = SLOTS.find((s) => s.id === r.slotId);
    return { ...r, slotLabel: slot ? slot.label : r.slotId };
  });
  return { volunteerId, entries };
}

export function getVolunteer(db: Db, volunteerId: string): VolunteerRow | undefined {
  return db.prepare('SELECT id, name, daily_limit FROM volunteers WHERE id = ?').get(volunteerId) as VolunteerRow | undefined;
}

export function getShift(db: Db, shiftId: string): ShiftRow | undefined {
  return db.prepare('SELECT id, shelter_id, day_index, date, slot_id, starts_at, ends_at, closed, closed_reason, holder_id, version FROM shifts WHERE id = ?').get(shiftId) as ShiftRow | undefined;
}

export function qualifiedShelters(db: Db, volunteerId: string): string[] {
  const rows = db.prepare('SELECT shelter_id FROM volunteer_qualifications WHERE volunteer_id = ?').all(volunteerId) as Array<{ shelter_id: string }>;
  return rows.map((r) => r.shelter_id);
}

export function heldShifts(db: Db, volunteerId: string): Array<{ id: string; date: string; slotId: string }> {
  return db.prepare('SELECT id, date, slot_id AS slotId FROM shifts WHERE holder_id = ?').all(volunteerId) as Array<{ id: string; date: string; slotId: string }>;
}
