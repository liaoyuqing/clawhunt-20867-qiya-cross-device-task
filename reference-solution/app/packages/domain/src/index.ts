export type ShiftAction = 'claim' | 'release';

export interface Slot { id: 'P1' | 'P2' | 'P3' | 'P4'; label: string; start: string; end: string; }
export interface Day { id: 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'D6' | 'D7'; date: string; weekday: string; }
export interface Shelter { id: 'S1' | 'S2' | 'S3'; name: string; short: string; }

export const SLOTS: Slot[] = [
  { id: 'P1', label: '08:00–11:00', start: '08:00', end: '11:00' },
  { id: 'P2', label: '11:00–14:00', start: '11:00', end: '14:00' },
  { id: 'P3', label: '14:00–17:00', start: '14:00', end: '17:00' },
  { id: 'P4', label: '17:00–20:00', start: '17:00', end: '20:00' },
];

export const DAYS: Day[] = [
  { id: 'D1', date: '2026-12-28', weekday: '周一' },
  { id: 'D2', date: '2026-12-29', weekday: '周二' },
  { id: 'D3', date: '2026-12-30', weekday: '周三' },
  { id: 'D4', date: '2026-12-31', weekday: '周四' },
  { id: 'D5', date: '2027-01-01', weekday: '周五' },
  { id: 'D6', date: '2027-01-02', weekday: '周六' },
  { id: 'D7', date: '2027-01-03', weekday: '周日' },
];

export const SHELTERS: Shelter[] = [
  { id: 'S1', name: '育芽棚', short: '育芽' },
  { id: 'S2', name: '观叶棚', short: '观叶' },
  { id: 'S3', name: '越冬棚', short: '越冬' },
];

export const DEFAULT_DAILY_LIMIT = 2;
export const MUTATION_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

export type ErrorCode =
  | 'VALIDATION'
  | 'SHIFT_NOT_FOUND'
  | 'NOT_QUALIFIED'
  | 'SHIFT_CLOSED'
  | 'SHIFT_TAKEN'
  | 'SHIFT_OVERLAP'
  | 'DAILY_LIMIT'
  | 'NOT_HOLDER'
  | 'STALE_VERSION'
  | 'IDEMPOTENCY_PAYLOAD_MISMATCH';

export interface RuleError { ok: false; code: ErrorCode; status: 400 | 403 | 404 | 409; message: string; }
export interface RuleOk { ok: true; }
export type RuleResult = RuleOk | RuleError;

export interface ShiftState {
  id: string;
  shelterId: string;
  date: string;
  slotId: string;
  closed: boolean;
  holderId: string | null;
  version: number;
}

export interface ClaimRuleInput {
  shift: ShiftState;
  volunteerId: string;
  qualifiedShelterIds: string[];
  heldShifts: Array<{ id: string; date: string; slotId: string }>;
  dailyLimit: number;
}

export function shiftIdOf(shelterId: string, dayId: string, slotId: string): string {
  return `${shelterId}-${dayId}-${slotId}`;
}

export function slotById(id: string): Slot | undefined {
  return SLOTS.find((s) => s.id === id);
}

export function dayById(id: string): Day | undefined {
  return DAYS.find((d) => d.id === id);
}

export function overlaps(a: { date: string; slotId: string }, b: { date: string; slotId: string }): boolean {
  // All four daily slots have distinct, non-overlapping wall-clock windows; only one shelter per slot may be held.
  return a.date === b.date && a.slotId === b.slotId;
}

export function evaluateClaim(input: ClaimRuleInput): RuleResult {
  const { shift, volunteerId, qualifiedShelterIds, heldShifts, dailyLimit } = input;
  if (shift.closed) {
    return { ok: false, code: 'SHIFT_CLOSED', status: 409, message: '该班次处于维护封闭中，暂不可领取。' };
  }
  if (shift.holderId !== null) {
    return { ok: false, code: 'SHIFT_TAKEN', status: 409, message: '该班次已被其他志工领取。' };
  }
  if (!qualifiedShelterIds.includes(shift.shelterId)) {
    return { ok: false, code: 'NOT_QUALIFIED', status: 403, message: '当前志工尚未获得该棚的值守资格。' };
  }
  if (heldShifts.some((h) => h.id !== shift.id && overlaps(h, shift))) {
    return { ok: false, code: 'SHIFT_OVERLAP', status: 409, message: '同一天同一时段只能值守一个棚，已领取重叠班次。' };
  }
  const sameDay = heldShifts.filter((h) => h.date === shift.date && h.id !== shift.id).length;
  if (sameDay >= dailyLimit) {
    return { ok: false, code: 'DAILY_LIMIT', status: 409, message: `每人每日最多领取 ${dailyLimit} 班，已达上限。` };
  }
  // The volunteer id is carried only for future rule extensions; every seeded volunteer shares the same daily limit.
  void volunteerId;
  return { ok: true };
}

export function evaluateRelease(input: { shift: ShiftState; volunteerId: string }): RuleResult {
  if (input.shift.holderId === null || input.shift.holderId !== input.volunteerId) {
    return { ok: false, code: 'NOT_HOLDER', status: 409, message: '只有当前持有人可以释放这个班次。' };
  }
  return { ok: true };
}
