import type { MutationReceipt } from '@qiya/contracts';
import type { HistoryResponse, MutationOutcome, PendingMutation, Roster } from './types';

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

export async function sendMutation(pending: PendingMutation): Promise<MutationOutcome> {
  let response: Response;
  try {
    response = await fetch(`/api/shifts/${encodeURIComponent(pending.shiftId)}/${pending.action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        volunteerId: pending.volunteerId,
        expectedVersion: pending.expectedVersion,
        clientMutationId: pending.clientMutationId,
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return { ok: false, status: 0, code: 'NETWORK', message: '当前网络不可用，操作尚未确认。' };
  }
  const body = await readJson(response) as {
    receipt?: unknown;
    error?: { code?: string; message?: string; current?: { shiftId?: string; version?: number; holderId?: string | null; holderName?: string | null } };
  } | null;
  if (response.ok && body && body.receipt) {
    return { ok: true, status: response.status, receipt: body.receipt as MutationReceipt };
  }
  const current = body?.error?.current;
  return {
    ok: false,
    status: response.status,
    code: body?.error?.code ?? 'UNKNOWN',
    message: body?.error?.message ?? '请求失败，请稍后再试。',
    current: current && typeof current.shiftId === 'string' && typeof current.version === 'number'
      ? { shiftId: current.shiftId, version: current.version, holderId: current.holderId ?? null, holderName: current.holderName ?? null }
      : undefined,
  };
}
