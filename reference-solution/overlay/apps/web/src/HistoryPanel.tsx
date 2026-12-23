import { downloadHistoryCsv } from './csv';
import type { HistoryEntry } from './types';

interface HistoryPanelProps { volunteerId: string; entries: HistoryEntry[]; }

export function HistoryPanel({ volunteerId, entries }: HistoryPanelProps) {
  return (
    <section className="history-panel" role="tabpanel" id="panel-history" aria-labelledby="tab-history">
      <div className="panel-head">
        <div>
          <p className="eyebrow">已完成的值守记录</p>
          <h2 id="history-title">历史班次</h2>
          <p className="muted">共 {entries.length} 条已完成记录，可按日期、棚与时段核对。</p>
        </div>
        <button type="button" className="button-secondary export-button" onClick={() => downloadHistoryCsv(volunteerId, entries)}>
          导出历史 CSV
        </button>
      </div>
      <table className="history-table" aria-label="已完成值守历史">
        <thead>
          <tr><th scope="col">日期</th><th scope="col">棚</th><th scope="col">时段</th><th scope="col">时长</th><th scope="col">状态</th></tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td data-label="日期">{entry.date}</td>
              <td data-label="棚">{entry.shelterName}</td>
              <td data-label="时段">{entry.slotLabel}</td>
              <td data-label="时长">{entry.hours} 小时</td>
              <td data-label="状态"><span className="status-pill">{entry.status === 'completed' ? '已完成' : entry.status}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      {entries.length === 0 && <p className="empty">这位志工暂时还没有已完成的历史班次。</p>}
    </section>
  );
}
