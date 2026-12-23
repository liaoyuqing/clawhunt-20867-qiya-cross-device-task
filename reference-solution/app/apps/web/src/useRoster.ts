import { useEffect, useRef, useState } from 'react';
import { fetchHistory, fetchRoster, sendMutation } from './api';
import { deletePending, loadPending, putPending } from './offlineQueue';
import type { ConflictInfo, HistoryEntry, PendingMutation, Roster, Shift } from './types';

export interface Notice { kind: 'ok' | 'error' | 'info'; text: string; }
export interface RosterStore {
  roster: Roster | null;
  history: HistoryEntry[];
  loading: boolean;
  loadError: string | null;
  offline: boolean;
  syncing: boolean;
  pendingIds: ReadonlySet<string>;
  notice: Notice | null;
  conflict: ConflictInfo | null;
  refresh: () => Promise<void>;
  mutate: (action: 'claim' | 'release', shift: Shift) => Promise<void>;
  retryPending: () => Promise<void>;
  clearConflict: () => void;
}

interface CachedState { roster: Roster | null; history: HistoryEntry[]; }

function cacheKey(volunteerId: string): string { return `qiya-duty-cache:${volunteerId}`; }
function readCache(volunteerId: string): CachedState {
  try {
    const raw = localStorage.getItem(cacheKey(volunteerId));
    if (!raw) return { roster: null, history: [] };
    const parsed = JSON.parse(raw) as Partial<CachedState>;
    return { roster: parsed.roster ?? null, history: Array.isArray(parsed.history) ? parsed.history : [] };
  } catch { return { roster: null, history: [] }; }
}
function writeCache(volunteerId: string, roster: Roster, history: HistoryEntry[]): void {
  try { localStorage.setItem(cacheKey(volunteerId), JSON.stringify({ roster, history })); } catch { /* storage may be full or blocked */ }
}

export function useRoster(volunteerId: string): RosterStore {
  const initial = readCache(volunteerId);
  const [roster, setRosterState] = useState<Roster | null>(initial.roster);
  const [history, setHistoryState] = useState<HistoryEntry[]>(initial.history);
  const [loading, setLoading] = useState(!initial.roster);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pendingList, setPendingList] = useState<PendingMutation[]>([]);
  const [notice, setNoticeState] = useState<Notice | null>(null);
  const [conflict, setConflictState] = useState<ConflictInfo | null>(null);

  const rosterRef = useRef<Roster | null>(roster);
  const historyRef = useRef<HistoryEntry[]>(history);
  const volunteerRef = useRef(volunteerId);
  const pendingRef = useRef<Map<string, PendingMutation>>(new Map());
  const flushingRef = useRef(false);
  const offlineRef = useRef(false);

  function setRosterBoth(next: Roster | null) { rosterRef.current = next; setRosterState(next); }
  function setHistoryBoth(next: HistoryEntry[]) { historyRef.current = next; setHistoryState(next); }
  function syncPendingList() { setPendingList(Array.from(pendingRef.current.values())); }

  async function refresh(): Promise<void> {
    const vol = volunteerRef.current;
    try {
      const [nextRoster, nextHistory] = await Promise.all([fetchRoster(vol), fetchHistory(vol)]);
      if (vol !== volunteerRef.current) return;
      setRosterBoth(nextRoster);
      setHistoryBoth(nextHistory.entries);
      writeCache(vol, nextRoster, nextHistory.entries);
      setLoadError(null);
      offlineRef.current = false; setOffline(false);
    } catch {
      if (vol !== volunteerRef.current) return;
      offlineRef.current = true; setOffline(true);
      if (rosterRef.current && rosterRef.current.volunteerId === vol) setLoadError('当前无法连接服务，正在显示最近一次同步的名册；已确认的变更不会因本机缓存而改变。');
      else setLoadError('当前无法连接服务，尚未取得可显示的名册。');
    }
  }

  function applyReceipt(shiftId: string, holderId: string | null, version: number, vol: string): void {
    const base = rosterRef.current;
    if (!base || base.volunteerId !== vol) return;
    const holder = holderId ? base.volunteers.find((v) => v.id === holderId) : null;
    const next: Roster = { ...base, shifts: base.shifts.map((s) => s.id === shiftId ? { ...s, holderId, holderName: holder?.name ?? null, version } : s) };
    setRosterBoth(next);
    writeCache(vol, next, historyRef.current);
  }

  async function removePending(id: string): Promise<void> {
    pendingRef.current.delete(id);
    syncPendingList();
    try { await deletePending(id); } catch { /* a later reload would replay the same id and the receipt makes that safe */ }
  }

  async function flushPending(): Promise<void> {
    if (flushingRef.current || pendingRef.current.size === 0) return;
    flushingRef.current = true;
    setSyncing(true);
    try {
      const snapshot = Array.from(pendingRef.current.values());
      for (const item of snapshot) {
        if (!pendingRef.current.has(item.clientMutationId)) continue;
        const outcome = await sendMutation(item);
        if (outcome.ok) {
          await removePending(item.clientMutationId);
          if (item.volunteerId === volunteerRef.current) {
            applyReceipt(outcome.receipt.shiftId, outcome.receipt.holderId, outcome.receipt.version, item.volunteerId);
            setNoticeState({ kind: 'ok', text: `已确认${item.action === 'claim' ? '领取' : '释放'} ${item.shiftId}，版本 ${outcome.receipt.version}。` });
          }
        } else if (outcome.status === 0) {
          setNoticeState({ kind: 'info', text: `网络不可用：${item.shiftId} 已保存在本机待同步，尚未确认。恢复网络后会使用同一操作编号重试。` });
          break;
        } else if (outcome.code === 'STALE_VERSION') {
          await removePending(item.clientMutationId);
          const current = outcome.current;
          const volNow = volunteerRef.current;
          if (current && item.volunteerId === volNow) {
            const base = rosterRef.current;
            const holderName = current.holderId ? base?.volunteers.find((v) => v.id === current.holderId)?.name ?? current.holderName : null;
            applyReceipt(current.shiftId, current.holderId, current.version, volNow);
            const who = current.holderId ? `${current.holderId} ${holderName ?? ''}`.trim() : '空缺';
            setConflictState({ shiftId: current.shiftId, action: item.action, holderId: current.holderId, holderName, version: current.version, message: `同步冲突：${current.shiftId} 的名单已更新，当前持有人为 ${who}（版本 ${current.version}）。名单已刷新，请重新选择合法班次。` });
            setNoticeState(null);
            void refresh();
          } else if (item.volunteerId === volNow) {
            setConflictState({ shiftId: item.shiftId, action: item.action, holderId: null, holderName: null, version: 0, message: `同步冲突：${item.shiftId} 的名单已更新，请刷新后重新选择。` });
            setNoticeState(null);
            void refresh();
          }
        } else {
          await removePending(item.clientMutationId);
          if (item.volunteerId === volunteerRef.current) {
            setNoticeState({ kind: 'error', text: `${outcome.message}（${outcome.code}）` });
            void refresh();
          }
        }
      }
    } finally {
      flushingRef.current = false;
      setSyncing(false);
    }
  }

  async function mutate(action: 'claim' | 'release', shift: Shift): Promise<void> {
    if (flushingRef.current) return;
    setConflictState(null);
    setNoticeState(null);
    const item: PendingMutation = { clientMutationId: crypto.randomUUID(), action, shiftId: shift.id, volunteerId, expectedVersion: shift.version, createdAt: new Date().toISOString() };
    pendingRef.current.set(item.clientMutationId, item);
    syncPendingList();
    try { await putPending(item); } catch {
      pendingRef.current.delete(item.clientMutationId);
      syncPendingList();
      setNoticeState({ kind: 'error', text: '无法把操作写入本机待同步队列，本次未发送，也未改变任何记录。' });
      return;
    }
    await flushPending();
  }

  async function retryPending(): Promise<void> {
    if (flushingRef.current || pendingRef.current.size === 0) return;
    setNoticeState({ kind: 'info', text: '正在用同一操作编号重试同步…' });
    await flushPending();
  }

  function clearConflict(): void { setConflictState(null); }

  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const flushRef = useRef<() => Promise<void>>(async () => {});
  refreshRef.current = refresh;
  flushRef.current = flushPending;

  useEffect(() => {
    volunteerRef.current = volunteerId;
    const cached = readCache(volunteerId);
    setRosterBoth(cached.roster);
    setHistoryBoth(cached.history);
    setLoading(!cached.roster);
    setLoadError(null);
    let active = true;
    void (async () => {
      try {
        const [nextRoster, nextHistory] = await Promise.all([fetchRoster(volunteerId), fetchHistory(volunteerId)]);
        if (!active || volunteerRef.current !== volunteerId) return;
        setRosterBoth(nextRoster);
        setHistoryBoth(nextHistory.entries);
        writeCache(volunteerId, nextRoster, nextHistory.entries);
        setLoadError(null); setOffline(false); offlineRef.current = false;
      } catch {
        if (!active) return;
        setOffline(true); offlineRef.current = true;
        if (cached.roster) setLoadError('当前无法连接服务，正在显示最近一次同步的名册；待同步操作尚未确认。');
        else setLoadError('当前无法连接服务，尚未取得可显示的名册。');
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volunteerId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const stored = await loadPending();
        if (!active) return;
        for (const item of stored) pendingRef.current.set(item.clientMutationId, item);
        syncPendingList();
        window.setTimeout(() => { void flushRef.current(); }, 0);
      } catch {
        if (active) setNoticeState({ kind: 'error', text: '本机待同步队列无法读取；请检查浏览器是否允许站点存储后再试。' });
      }
    })();
    const timer = window.setInterval(() => { if (navigator.onLine !== false && pendingRef.current.size > 0) void flushRef.current(); }, 1500);
    const onOnline = () => { void refreshRef.current(); void flushRef.current(); };
    const onOffline = () => { offlineRef.current = true; setOffline(true); };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return undefined;
    const events = new EventSource(`/api/events?volunteerId=${encodeURIComponent(volunteerId)}`);
    const onRosterChanged = () => { void refreshRef.current(); };
    events.addEventListener('roster', onRosterChanged);
    return () => { events.removeEventListener('roster', onRosterChanged); events.close(); };
  }, [volunteerId]);

  const pendingIds: ReadonlySet<string> = new Set(pendingList.filter((item) => item.volunteerId === volunteerId).map((item) => item.shiftId));
  return {
    roster, history, loading, loadError, offline, syncing, pendingIds, notice, conflict,
    refresh: () => refreshRef.current(),
    mutate,
    retryPending,
    clearConflict,
  };
}
