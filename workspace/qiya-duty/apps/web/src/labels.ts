import type { Shift } from './types';

export function isPending(pending: ReadonlySet<string>, shiftId: string): boolean {
  return pending.has(shiftId);
}

export function statusLabel(shift: Shift, volunteerId: string, pending: ReadonlySet<string>): string {
  if (isPending(pending, shift.id)) return '待同步';
  if (shift.closed) return '维护封闭';
  if (shift.holderId === volunteerId) return `已领取 ${shift.holderId} ${shift.holderName ?? ''}`.trim();
  if (shift.holderId) return `已被 ${shift.holderId} ${shift.holderName ?? ''} 持有`;
  return '可领取';
}

export function shiftAccessibleLabel(shift: Shift, shelterName: string, volunteerId: string, pending: ReadonlySet<string>): string {
  return `${shift.id} ${shelterName} ${shift.date} ${shift.slotLabel} ${statusLabel(shift, volunteerId, pending)}`;
}

export function isActionable(shift: Shift, volunteerId: string, pending: ReadonlySet<string>): boolean {
  if (pending.has(shift.id)) return false;
  if (shift.closed) return false;
  return shift.holderId === null || shift.holderId === volunteerId;
}
