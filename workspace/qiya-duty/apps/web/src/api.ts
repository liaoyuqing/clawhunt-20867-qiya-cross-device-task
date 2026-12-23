import type { MutationReceipt } from '@qiya/contracts';
import type { HistoryResponse, MutationOutcome, Roster } from './types';

async function readJson(response: Response): Promise<unknown> {
  try { return await response.json(); } catch { return null; }
}

export async function fetchRoster(volunteerId: string, signal?: AbortSignal): Promise<Roster> {
  const response = await fetch(`/api/roster?volunteerId=${encodeURIComponent(volunteerId)}`, { signal, headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`roster request failed with ${response.status}`);
  return (await response.json()) as Roster;
}

export async function fetchHistory(volunteerId: string, signal?: AbortSignal): Promise<HistoryResponse> {
  const response = await fetch(`/api/history?volunteerId=${encodeURIComponent(volunteerId)}`, { signal, headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`history request failed with ${response.status}`);
  return (await response.json()) as HistoryResponse;
}

async function mutate(action: 'claim' | 'release', shiftId: string, payload: Record<string, unknown>): Promise<MutationOutcome> {
  let response: Response;
  try {
    response = await fetch(`/api/shifts/${encodeURIComponent(shiftId)}/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, status: 0, code: 'NETWORK', message: '当前网络不可用，操作未送达。' };
  }
  const body = await readJson(response) as { receipt?: unknown; error?: { code?: string; message?: string } } | null;
  if (response.ok && body && body.receipt) {
    return { ok: true, status: response.status, receipt: body.receipt as MutationReceipt };
  }
  return {
    ok: false,
    status: response.status,
    code: body?.error?.code ?? 'UNKNOWN',
    message: body?.error?.message ?? '请求失败，请稍后再试。',
  };
}

// Legacy v1.4 clients know nothing about expectedVersion or a durable mutation id.
export function claimShift(shiftId: string, volunteerId: string): Promise<MutationOutcome> {
  return mutate('claim', shiftId, { volunteerId });
}
export function releaseShift(shiftId: string, volunteerId: string): Promise<MutationOutcome> {
  return mutate('release', shiftId, { volunteerId });
}
