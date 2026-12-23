import { isPending, shiftAccessibleLabel, statusLabel } from './labels';
import type { Roster, Shift } from './types';

interface MobileBoardProps {
  roster: Roster;
  volunteerId: string;
  pending: ReadonlySet<string>;
  selectedDayId: string;
  selectedShiftId: string | null;
  onSelectDay: (dayId: string) => void;
  onSelectShift: (shiftId: string) => void;
}

export function MobileBoard({ roster, volunteerId, pending, selectedDayId, selectedShiftId, onSelectDay, onSelectShift }: MobileBoardProps) {
  const day = roster.days.find((item) => item.id === selectedDayId) ?? roster.days[0];
  if (!day) return null;
  const ordered = roster.slots.flatMap((slot) => roster.shelters.map((shelter) => roster.shifts.find((shift) => shift.shelterId === shelter.id && shift.dayId === day.id && shift.slotId === slot.id))).filter((shift): shift is Shift => Boolean(shift));
  const mineCount = ordered.filter((shift) => shift.holderId === volunteerId).length;
  return (
    <section className="mobile-board" aria-label="手机排班视图">
      <div className="mobile-dates" role="group" aria-label="选择日期">
        {roster.days.map((item) => (
          <button type="button" key={item.id} className="mobile-date" aria-label={`${item.date} ${item.weekday}`} aria-pressed={item.id === day.id} onClick={() => onSelectDay(item.id)}>
            <span className="mobile-date-weekday">{item.weekday}</span>
            <span className="mobile-date-day">{item.date.slice(8)}日</span>
          </button>
        ))}
      </div>
      <div className="mobile-day-head">
        <h3>{day.date} · {day.weekday}</h3>
        <p>三个棚共 12 个班次；你今天已领取 {mineCount} 班（上限 {roster.volunteers.find((v) => v.id === volunteerId)?.dailyLimit ?? 2} 班）。</p>
      </div>
      <div className="mobile-cards" role="list" aria-label={`${day.date} 班次卡`}>
        {ordered.map((shift) => {
          const shelter = roster.shelters.find((s) => s.id === shift.shelterId);
          const cardState = isPending(pending, shift.id) ? 'pending' : shift.closed ? 'closed' : shift.holderId === volunteerId ? 'mine' : shift.holderId ? 'taken' : 'open';
          return (
            <div role="listitem" key={shift.id}>
              <button
                type="button"
                className={`mobile-card mobile-card-${cardState}`}
                aria-label={shiftAccessibleLabel(shift, shelter?.name ?? shift.shelterId, volunteerId, pending)}
                aria-pressed={selectedShiftId === shift.id}
                onClick={() => onSelectShift(shift.id)}
              >
                <span className="mobile-card-row">
                  <span className="mobile-card-id">{shift.id}</span>
                  <span className="mobile-card-slot">{shift.slotLabel}</span>
                </span>
                <span className="mobile-card-row">
                  <span className="mobile-card-shelter">{shelter?.name ?? shift.shelterId} · {shelter?.short ?? shift.shelterId}棚</span>
                  <span className="mobile-card-status">{statusLabel(shift, volunteerId, pending)}</span>
                </span>
                <span className="mobile-card-detail">
                  {shift.closed ? `维护封闭：${shift.closedReason ?? ''}` : shift.holderId ? `持有人：${shift.holderId} ${shift.holderName ?? ''} · 版本 ${shift.version}` : `可选 · 版本 ${shift.version}`}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
