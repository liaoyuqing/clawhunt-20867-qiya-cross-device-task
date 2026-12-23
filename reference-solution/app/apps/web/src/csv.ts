import type { HistoryEntry } from './types';

export const HISTORY_CSV_HEADER = '日期,棚,时段,时长（小时）,状态,完成时间';

function csvCell(value: string | number): string {
  const text = String(value);
  if (/[\",\r\n]/.test(text)) return '"' + text.replaceAll('"', '""') + '"';
  return text;
}

export function buildHistoryCsv(entries: HistoryEntry[]): string {
  const rows = entries.map((entry) => [
    entry.date,
    entry.shelterName,
    entry.slotLabel,
    entry.hours,
    entry.status === 'completed' ? '已完成' : entry.status,
    entry.completedAt,
  ].map(csvCell).join(','));
  return [HISTORY_CSV_HEADER, ...rows].join('\r\n') + '\r\n';
}

export function downloadHistoryCsv(volunteerId: string, entries: HistoryEntry[]): void {
  const csv = buildHistoryCsv(entries);
  const blob = new Blob([String.fromCharCode(0xfeff), csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `qiya-history-${volunteerId}.csv`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
