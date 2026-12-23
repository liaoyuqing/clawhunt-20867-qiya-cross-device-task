import { useEffect, useState } from 'react';
import { HistoryPanel } from './HistoryPanel';
import { WeekGrid } from './WeekGrid';
import { MobileBoard } from './MobileBoard';
import { useRoster } from './useRoster';
import type { Notice } from './useRoster';
import type { Shift } from './types';
import { initialVolunteer, rememberVolunteer } from './volunteerMemory';

type View = 'week' | 'history';

interface FeedbackProps {
  notice: Notice | null;
  conflict: ReturnType<typeof useRoster>['conflict'];
  onRefresh: () => void;
  onReselect: () => void;
}

function Feedback({ notice, conflict, onRefresh, onReselect }: FeedbackProps) {
  if (conflict) {
    return (
      <div className="conflict-box" role="alert">
        <p className="conflict-title">{conflict.message}</p>
        <p className="conflict-holder">当前实际持有人：{conflict.holderId ? `${conflict.holderId} ${conflict.holderName ?? ''}`.trim() : '空缺'}（版本 {conflict.version}）</p>
        <div className="conflict-actions">
          <button type="button" className="button-secondary touch-button" onClick={onRefresh}>刷新名单</button>
          <button type="button" className="button-secondary touch-button" onClick={onReselect}>重新选择</button>
        </div>
      </div>
    );
  }
  if (!notice) return null;
  return <p role={notice.kind === 'error' ? 'alert' : 'status'} className={`notice ${notice.kind}`}>{notice.text}</p>;
}

export default function App() {
  const [volunteerId, setVolunteerId] = useState(() => initialVolunteer(window.location.search));
  const [view, setView] = useState<View>('week');
  const [selectedDayId, setSelectedDayId] = useState('D1');
  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null);
  const [shelterId, setShelterId] = useState('S1');
  const store = useRoster(volunteerId);
  const { roster, history, loading, loadError, offline, syncing, pendingIds, notice, conflict } = store;

  useEffect(() => {
    rememberVolunteer(volunteerId);
  }, [volunteerId]);

  useEffect(() => {
    if (selectedDayId !== 'D1' && roster && !roster.days.some((day) => day.id === selectedDayId)) setSelectedDayId(roster.days[0]?.id ?? 'D1');
  }, [roster, selectedDayId]);

  const selectedShift = roster && selectedShiftId ? roster.shifts.find((shift) => shift.id === selectedShiftId) ?? null : null;

  function selectVolunteer(next: string) {
    setVolunteerId(next);
    setSelectedShiftId(null);
    store.clearConflict();
    const url = new URL(window.location.href);
    url.searchParams.set('volunteer', next);
    window.history.replaceState(null, '', url);
  }

  async function toggleShift(shift: Shift) {
    if (pendingIds.has(shift.id)) { await store.retryPending(); return; }
    if (shift.closed) return;
    if (shift.holderId !== null && shift.holderId !== volunteerId) return;
    await store.mutate(shift.holderId === volunteerId ? 'release' : 'claim', shift);
  }

  async function runSelectedAction() {
    if (!selectedShift) return;
    if (pendingIds.has(selectedShift.id)) { await store.retryPending(); return; }
    await toggleShift(selectedShift);
  }

  function refreshList() { void store.refresh(); } // refresh updates real server state; keep the unresolved conflict visible until the user explicitly reselects
  function reselect() { store.clearConflict(); setSelectedShiftId(null); }

  let actionLabel = '请选择班次';
  let actionDisabled = true;
  if (selectedShift) {
    if (pendingIds.has(selectedShift.id)) { actionLabel = syncing ? '同步中…' : '重试同步'; actionDisabled = syncing; }
    else if (selectedShift.closed) { actionLabel = '维护封闭'; actionDisabled = true; }
    else if (selectedShift.holderId === volunteerId) { actionLabel = syncing ? '同步中…' : '释放该班次'; actionDisabled = syncing; }
    else if (selectedShift.holderId) { actionLabel = '已被他人持有'; actionDisabled = true; }
    else { actionLabel = syncing ? '同步中…' : '领取该班次'; actionDisabled = syncing; }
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
          {offline && <span className="offline-pill">离线 · 显示缓存名册</span>}
          <label htmlFor="volunteer-select">当前志工</label>
          <select id="volunteer-select" aria-label="当前志工" value={volunteerId} onChange={(event) => selectVolunteer(event.target.value)}>
            {(roster?.volunteers ?? []).map((volunteer) => (
              <option key={volunteer.id} value={volunteer.id}>{volunteer.id} · {volunteer.name}</option>
            ))}
            {!roster && <option value={volunteerId}>{volunteerId}</option>}
          </select>
        </div>
      </header>

      <nav className="tabs" role="tablist" aria-label="视图切换">
        <button type="button" role="tab" id="tab-week" aria-selected={view === 'week'} aria-controls="panel-week" className="tab" onClick={() => setView('week')}>排班周视图</button>
        <button type="button" role="tab" id="tab-history" aria-selected={view === 'history'} aria-controls="panel-history" className="tab" onClick={() => setView('history')}>历史班次</button>
      </nav>

      <main className="board">
        {loadError && <p role={roster ? 'status' : 'alert'} className="notice info load-error">{loadError}</p>}
        <div className="feedback-stack desktop-feedback">
          <Feedback notice={notice} conflict={conflict} onRefresh={refreshList} onReselect={reselect} />
        </div>
        {loading && !roster && <p className="empty">正在读取排班名册…</p>}
        {view === 'week' && roster && (
          <section role="tabpanel" id="panel-week" aria-labelledby="tab-week">
            <div className="panel-head">
              <div>
                <p className="eyebrow">2026 冬 · 第 52 周至第 53 周 · 合成排班数据</p>
                <h2>本周值守周视图</h2>
                <p className="muted">栖芽暖房三个棚一周共 84 个值守班次；每位志工每日最多领取 2 班。维护中的时段不可领取，名单变化会自动同步。</p>
              </div>
              <div className="legend" aria-label="状态图例">
                <span className="legend-item"><i className="dot dot-open" />可领取</span>
                <span className="legend-item"><i className="dot dot-mine" />已领取</span>
                <span className="legend-item"><i className="dot dot-taken" />已被占用</span>
                <span className="legend-item"><i className="dot dot-closed" />维护封闭</span>
              </div>
            </div>
            <div className="desktop-board">
              <div className="shelter-tabs" role="group" aria-label="选择温室大棚">
                {roster.shelters.map((shelter) => (
                  <button type="button" key={shelter.id} className="shelter-tab" aria-pressed={shelterId === shelter.id} onClick={() => setShelterId(shelter.id)}>{shelter.name} · {shelter.short}棚</button>
                ))}
              </div>
              <WeekGrid roster={roster} volunteerId={volunteerId} pending={pendingIds} shelterId={shelterId} busy={syncing} onToggle={toggleShift} />
              <p className="help">桌面键盘操作：方向键在班次间移动，Enter 或空格领取 / 释放；Tab 可在志工选择、页签、班次和导出按钮之间切换。</p>
            </div>
            <MobileBoard
              roster={roster}
              volunteerId={volunteerId}
              pending={pendingIds}
              selectedDayId={selectedDayId}
              selectedShiftId={selectedShiftId}
              onSelectDay={(dayId) => { setSelectedDayId(dayId); setSelectedShiftId(null); }}
              onSelectShift={setSelectedShiftId}
            />
          </section>
        )}
        {view === 'history' && <HistoryPanel volunteerId={volunteerId} entries={history} />}
      </main>
      <footer className="footer">栖芽 QIYA 志工排班系统 · v2 跨端同步版 · 数据为合成示例</footer>

      {view === 'week' && roster && (
        <div className="mobile-dock" aria-label="底部领取栏">
          <div className="mobile-dock-inner">
            <Feedback notice={notice} conflict={conflict} onRefresh={refreshList} onReselect={reselect} />
            {selectedShift ? (
              <>
                <p className="selected-summary"><span>{selectedShift.id} · {selectedShift.slotLabel}</span><span>{selectedShift.holderId ? `持有人 ${selectedShift.holderId}` : selectedShift.closed ? '维护封闭' : '当前空缺'}</span></p>
                <button type="button" className={`mobile-action-button ${actionDisabled ? 'is-disabled' : ''}`} aria-disabled={actionDisabled} onClick={() => { if (!actionDisabled) void runSelectedAction(); }}>{actionLabel}</button>
              </>
            ) : (
              <p className="selected-summary">点选一张班次卡，在这里领取或释放。</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}