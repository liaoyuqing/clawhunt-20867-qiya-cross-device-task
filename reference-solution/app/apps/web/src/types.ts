import type { MutationReceipt } from '@qiya/contracts';

export interface Volunteer { id: string; name: string; dailyLimit: number; }
export interface Shelter { id: string; name: string; short: string; }
export interface Qualification { volunteerId: string; shelterId: string; }
export interface Day { id: string; date: string; weekday: string; }
export interface Slot { id: string; label: string; start: string; end: string; }
export interface Shift {
  id: string;
  shelterId: string;
  dayId: string;
  date: string;
  slotId: string;
  startsAt: string;
  endsAt: string;
  slotLabel: string;
  closed: boolean;
  closedReason: string | null;
  holderId: string | null;
  holderName: string | null;
  version: number;
}
export interface Roster {
  contract: string;
  generatedAt: string;
  volunteerId: string;
  volunteers: Volunteer[];
  shelters: Shelter[];
  qualifications: Qualification[];
  days: Day[];
  slots: Slot[];
  historyCount: number;
  shifts: Shift[];
}
export interface HistoryEntry {
  id: string;
  date: string;
  shelterId: string;
  shelterName: string;
  slotId: string;
  slotLabel: string;
  hours: number;
  status: string;
  completedAt: string;
}
export interface HistoryResponse { volunteerId: string; entries: HistoryEntry[]; }
export interface PendingMutation {
  clientMutationId: string;
  action: 'claim' | 'release';
  shiftId: string;
  volunteerId: string;
  expectedVersion: number;
  createdAt: string;
}
export interface ConflictInfo {
  shiftId: string;
  action: 'claim' | 'release';
  holderId: string | null;
  holderName: string | null;
  version: number;
  message: string;
}
export type MutationOutcome =
  | { ok: true; status: number; receipt: MutationReceipt }
  | { ok: false; status: number; code: string; message: string; current?: { shiftId: string; version: number; holderId: string | null; holderName: string | null } };
