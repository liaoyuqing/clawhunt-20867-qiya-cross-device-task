import { useCallback, useEffect, useState } from 'react';
import { claimShift, releaseShift } from './api';
import { HistoryPanel } from './HistoryPanel';
import { WeekGrid } from './WeekGrid';
import { useRoster } from './useRoster';
import type { Shift } from './types';

type View = 'week' | 'history';
interface Notice { kind: 'ok' | 'error'; text: string; }

function initialVolunteer(): string {
  const fromUrl = new URLSearchParams(window.location.search).get('volunteer');
  return fromUrl && /^V0[1-9]$/.test(fromUrl) ? fromUrl : 'V01';
}

export default function App() {
  const [volunteerId, setVolunteerId] = useState(initialVolunteer);
  const [view, setView] = useState<View>('week');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending] = useState<ReadonlySet<string>>(() => new Set<string>());
  const store = useRoster(volunteerId);
  const { roster, history, loading, loadError, refresh } = store;

  useEffect(() => { setNotice(null); }, [volunteerId]);

  const handleToggle = useCallback(async (shift: Shift) => {
    if (busyId) return;
    const action = shift.holderId === volunteerId ? 'release' : 'claim';
    setBusyId(shift.id);
    setNotice(null);
    const outcome = action === 'claim' ? await claimShift(shift.id, volunteerId) : await releaseShift(shift.id, volunteerId);
    if (outcome.ok) {
      setNotice({ kind: 'ok', text: action === 'claim' ? `已领取 ${shift.id}，${shift.date} ${shift.slotLabel}。` : `已释放 ${shift.id}。` });
    } else {
      setNotice({ kind: 'error', text: `${outcome.message}（${outcome.code}）` });
    }
    await refresh();
    setBusyId(null);
  }, [busyId, refresh, volunteerId]);

  function selectVolunteer(next: string) {
    setVolunteerId(next);
    const url = new URL(window.location.href);
    url.searchParams.set('volunteer', next);
    window.history.replaceState(null, '', url);
  }

  return (
    <div className="app">
      <header className="masthead">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">芽</span>
          <div>
            <p className="eyebrow">栖芽暖房 QIYA · 社区温室志工排班</p>
            <h1>栖芽值守台</h1>
          </div>
        </div>
        <div className="volunteer-box">
          <label htmlFor="volunteer-select">当前志工</label>
          <select id="volunteer-select" aria-label="当前志工" value={volunteerId} onChange={(event) => selectVolunteer(event.target.value)}>
            {(roster?.volunteers ?? []).map((volunteer) => (
              <option key={volunteer.id} value={volunteer.id}>{volunteer.id} · {volunteer.name}</option>
            ))}
          </select>
        </div>
      </header>

      <nav className="tabs" role="tablist" aria-label="视图切换">
        <button type="button" role="tab" id="tab-week" aria-selected={view === 'week'} aria-controls="panel-week" className="tab" onClick={() => setView('week')}>排班周视图</button>
        <button type="button" role="tab" id="tab-history" aria-selected={view === 'history'} aria-controls="panel-history" className="tab" onClick={() => setView('history')}>历史班次</button>
      </nav>

      <main className="board">
        {notice && <p role={notice.kind === 'error' ? 'alert' : 'status'} className={`notice ${notice.kind}`}>{notice.text}</p>}
        {loadError && <p role="alert" className="notice error">加载失败：{loadError}</p>}
        {loading && !roster && <p className="empty">正在读取排班名册…</p>}
        {view === 'week' && roster && (
          <section role="tabpanel" id="panel-week" aria-labelledby="tab-week">
            <div className="panel-head">
              <div>
                <p className="eyebrow">2026 冬 · 第 52 周至第 53 周</p>
                <h2>本周值守周视图</h2>
                <p className="muted">栖芽暖房三个棚一周共 84 个值守班次；每位志工每日最多领取 2 班。维护中的时段不可领取。</p>
              </div>
              <div className="legend" aria-label="状态图例">
                <span className="legend-item"><i className="dot dot-open" />可领取</span>
                <span className="legend-item"><i className="dot dot-mine" />已领取</span>
                <span className="legend-item"><i className="dot dot-taken" />已被占用</span>
                <span className="legend-item"><i className="dot dot-closed" />维护封闭</span>
              </div>
            </div>
            <WeekGrid roster={{ ...roster, shifts: roster.shifts.filter((shift) => shift.shelterId === 'S1') }} volunteerId={volunteerId} pending={pending} busyId={busyId} onToggle={handleToggle} />
            <p className="help">育芽 1 号棚 · 桌面键盘提示：方向键在班次间移动，Enter 或空格领取 / 释放。</p>
          </section>
        )}
        {view === 'history' && <HistoryPanel volunteerId={volunteerId} entries={history} />}
      </main>
      <footer className="footer">栖芽 QIYA 志工排班内部系统 · 桌面版 v1.4 · 数据为合成示例</footer>
    </div>
  );
}
