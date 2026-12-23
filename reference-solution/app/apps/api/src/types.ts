import type { ErrorCode } from '@qiya/contracts';

export interface ShiftRow {
  id: string;
  shelter_id: string;
  day_index: number;
  date: string;
  slot_id: string;
  starts_at: string;
  ends_at: string;
  closed: number;
  closed_reason: string | null;
  holder_id: string | null;
  version: number;
}

export interface VolunteerRow {
  id: string;
  name: string;
  daily_limit: number;
}

export interface ErrorResult { ok: false; status: 400 | 403 | 404 | 409; code: ErrorCode; message: string; }

export function errorResult(status: 400 | 403 | 404 | 409, code: ErrorCode, message: string): ErrorResult {
  return { ok: false, status, code, message };
}
