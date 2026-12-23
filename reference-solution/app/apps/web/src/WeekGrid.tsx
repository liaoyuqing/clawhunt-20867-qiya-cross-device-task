import { useEffect, useRef, useState } from 'react';
import { isActionable, isPending, shiftAccessibleLabel, statusLabel } from './labels';
import type { Roster, Shift, Shelter } from './types';

interface WeekGridProps {
  roster: Roster;
  volunteerId: string;
  pending: ReadonlySet<string>;
  shelterId: string;
  busy?: boolean;
  onToggle: (shift: Shift) => void;
}

function shortStatus(shift: Shift, volunteerId: string, pending: ReadonlySet<string>): string {
  if (isPending(pending, shift.id)) return '待同步';
  if (shift.closed) return '维护中';
  if (shift.holderId === volunteerId) return '已领取';
  if (shift.holderId) return `已占 ${shift.holderId}`;
  return '可领取';
}

export function WeekGrid({ roster, volunteerId, pending, shelterId, busy = false, onToggle }: WeekGridProps) {
  const firstId = roster.shifts.find((s) => s.shelterId === shelterId)?.id ?? roster.shifts[0]?.id ?? '';
  const [focusId, setFocusId] = useState(firstId);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const shelterById = new Map<string, Shelter>(roster.shelters.map((s) => [s.id, s]));
  const shiftAt = (shelterId: string, dayId: string, slotId: string): Shift | undefined =>
    roster.shifts.find((s) => s.shelterId === shelterId && s.dayId === dayId && s.slotId === slotId);

  useEffect(() => {
    if (!refs.current[focusId]) setFocusId(firstId);
  }, [firstId, focusId]);

  function moveFocus(dayIndex: number, rowIndex: number, deltaDay: number, deltaRow: number) {
    const nextDay = roster.days[Math.min(roster.days.length - 1, Math.max(0, dayIndex + deltaDay))];
    const nextSlot = roster.slots[Math.min(roster.slots.length - 1, Math.max(0, rowIndex + deltaRow))];
    if (!nextDay || !nextSlot) return;
    const nextId = `${shelterId}-${nextDay.id}-${nextSlot.id}`;
    const target = refs.current[nextId];
    if (target) { setFocusId(nextId); target.focus(); }
  }

  return (
    <div className="week-grid" role="grid" aria-label={`${shelterById.get(shelterId)?.name ?? shelterId}周排班`}>
      <div className="grid-row grid-head" role="row">
        <div className="grid-corner" role="columnheader">时段 / 日期</div>
        {roster.days.map((day) => (
          <div className="day-head" role="columnheader" key={day.id}>
            <span className="day-weekday">{day.weekday}</span>
            <span className="day-date">{day.date.slice(5).replace('-', '/')}</span>
            <span className="day-code">{day.id}</span>
          </div>
        ))}
      </div>
      {roster.slots.map((slot, rowIndex) => (
        <div className="grid-row" role="row" key={slot.id}>
          <div className="slot-head" role="rowheader">
            <span className="slot-code">{slot.id}</span>
            <span>{slot.label}</span>
          </div>
          {roster.days.map((day, dayIndex) => {
            const shift = shiftAt(shelterId, day.id, slot.id);
            if (!shift) return <div role="gridcell" key={day.id} className="grid-cell" />;
            const shelter = shelterById.get(shift.shelterId);
            const actionable = isActionable(shift, volunteerId, pending) && !busy;
            const stateClass = shift.closed ? 'shift-closed' : shift.holderId === volunteerId ? 'shift-mine' : shift.holderId ? 'shift-taken' : 'shift-open';
            return (
              <div role="gridcell" key={shift.id} className="grid-cell">
                <button
                  type="button"
                  ref={(node) => { refs.current[`${shift.shelterId}-${day.id}-${slot.id}`] = node; }}
                  className={`shift-btn ${stateClass}`}
                  aria-label={`${shift.id} ${shelter?.name ?? shift.shelterId} ${shift.date} ${shift.slotLabel} ${statusLabel(shift, volunteerId, pending)}`}
                  aria-disabled={!actionable}
                  tabIndex={focusId === shift.id ? 0 : -1}
                  onFocus={() => setFocusId(shift.id)}
                  onClick={() => { if (actionable) onToggle(shift); }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowRight') { event.preventDefault(); moveFocus(dayIndex, rowIndex, 1, 0); }
                    else if (event.key === 'ArrowLeft') { event.preventDefault(); moveFocus(dayIndex, rowIndex, -1, 0); }
                    else if (event.key === 'ArrowDown') { event.preventDefault(); moveFocus(dayIndex, rowIndex, 0, 1); }
                    else if (event.key === 'ArrowUp') { event.preventDefault(); moveFocus(dayIndex, rowIndex, 0, -1); }
                  }}
                >
                  <span className="cell-shelter">{shelter?.short ?? shift.shelterId} · {shift.shelterId}</span>
                  <span className="cell-state">{shortStatus(shift, volunteerId, pending)}</span>
                  {shift.holderId && <span className="cell-holder">{shift.holderId} {shift.holderName}</span>}
                  {shift.closed && <span className="cell-reason">{shift.closedReason}</span>}
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}