import { useCallback, useEffect, useState } from 'react';
import { fetchHistory, fetchRoster } from './api';
import type { HistoryEntry, Roster } from './types';

export interface RosterStore {
  roster: Roster | null;
  history: HistoryEntry[];
  loading: boolean;
  loadError: string | null;
  refresh: () => Promise<void>;
  applyRoster: (roster: Roster) => void;
}

export function useRoster(volunteerId: string): RosterStore {
  const [roster, setRoster] = useState<Roster | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [nextRoster, nextHistory] = await Promise.all([fetchRoster(volunteerId), fetchHistory(volunteerId)]);
      setRoster(nextRoster);
      setHistory(nextHistory.entries);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : '无法加载名单');
    }
  }, [volunteerId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([fetchRoster(volunteerId), fetchHistory(volunteerId)])
      .then(([nextRoster, nextHistory]) => {
        if (!active) return;
        setRoster(nextRoster);
        setHistory(nextHistory.entries);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(error instanceof Error ? error.message : '无法加载名单');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [volunteerId]);

  const applyRoster = useCallback((next: Roster) => setRoster(next), []);
  return { roster, history, loading, loadError, refresh, applyRoster };
}
