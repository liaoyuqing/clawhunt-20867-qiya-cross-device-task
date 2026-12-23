import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import type { ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { evaluateClaim, evaluateRelease, type ShiftState } from '@qiya/domain';
import {
  API_CONTRACT,
  claimRequestSchema,
  releaseRequestSchema,
  rosterQuerySchema,
  historyQuerySchema,
  errorMessages,
  type ErrorCode,
  type MutationReceipt,
} from '@qiya/contracts';
import { openDatabase, resolveTargetRoot } from './db.js';
import { readRoster, readHistory, getVolunteer, getShift, qualifiedShelters, heldShifts } from './read.js';
import { errorResult, type ErrorResult } from './types.js';

type Action = 'claim' | 'release';
const rootDir = resolveTargetRoot();
const { db } = openDatabase(rootDir, process.env.QIYA_DB_PATH);
const app = Fastify({ logger: false });
const sseClients = new Set<{ raw: ServerResponse }>();

function sendError(reply: FastifyReply, status: number, code: ErrorCode, message: string) {
  return reply.code(status).send({ ok: false, error: { code, message } });
}

function isErrorResult(value: unknown): value is ErrorResult {
  return typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false;
}

function toShiftState(shift: NonNullable<ReturnType<typeof getShift>>): ShiftState {
  return { id: shift.id, shelterId: shift.shelter_id, date: shift.date, slotId: shift.slot_id, closed: Boolean(shift.closed), holderId: shift.holder_id, version: shift.version };
}

function payloadHashOf(action: Action, shiftId: string, volunteerId: string, expectedVersion: number): string {
  return createHash('sha256').update(JSON.stringify([action, shiftId, volunteerId, expectedVersion])).digest('hex');
}

function staleReply(reply: FastifyReply, shift: NonNullable<ReturnType<typeof getShift>>) {
  const holder = shift.holder_id ? getVolunteer(db, shift.holder_id) : undefined;
  return reply.code(409).send({
    ok: false,
    error: {
      code: 'STALE_VERSION',
      message: errorMessages.STALE_VERSION,
      current: { shiftId: shift.id, version: shift.version, holderId: shift.holder_id, holderName: holder?.name ?? null },
    },
  });
}

function broadcast(payload: unknown): void {
  const frame = `event: roster\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of [...sseClients]) {
    try { client.raw.write(frame); } catch { sseClients.delete(client); }
  }
}

app.get('/api/health', async () => ({ ok: true, service: 'qiya-api', contract: API_CONTRACT }));

app.get('/api/roster', async (request, reply) => {
  const parsed = rosterQuerySchema.safeParse(request.query);
  if (!parsed.success) return sendError(reply, 400, 'VALIDATION', errorMessages.VALIDATION);
  return readRoster(db, parsed.data.volunteerId ?? 'V01');
});

app.get('/api/history', async (request, reply) => {
  const parsed = historyQuerySchema.safeParse(request.query);
  if (!parsed.success) return sendError(reply, 400, 'VALIDATION', errorMessages.VALIDATION);
  return readHistory(db, parsed.data.volunteerId ?? 'V01');
});

// Server-sent events wake both desktop and phone so every accepted mutation is propagated without polling.
app.get('/api/events', async (request, reply) => {
  reply.hijack();
  const raw = reply.raw;
  raw.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    'connection': 'keep-alive',
    'x-accel-buffering': 'no',
  });
  raw.write('retry: 1500\n\n');
  raw.write('event: hello\ndata: {"ok":true}\n\n');
  const client = { raw };
  sseClients.add(client);
  const heartbeat = setInterval(() => { try { raw.write(': keep-alive\n\n'); } catch { /* closed */ } }, 15000);
  heartbeat.unref();
  request.raw.on('close', () => { clearInterval(heartbeat); sseClients.delete(client); });
});

async function handleMutation(request: FastifyRequest, reply: FastifyReply, action: Action) {
  const { shiftId } = request.params as { shiftId: string };
  const parsed = (action === 'claim' ? claimRequestSchema : releaseRequestSchema).safeParse(request.body);
  if (!parsed.success) return sendError(reply, 400, 'VALIDATION', errorMessages.VALIDATION);
  const { volunteerId, expectedVersion, clientMutationId } = parsed.data;
  const payloadHash = payloadHashOf(action, shiftId, volunteerId, expectedVersion);
  let committed: MutationReceipt | null = null;
  try {
    db.exec('BEGIN IMMEDIATE');
    const prior = db.prepare('SELECT payload_hash, receipt_json FROM mutation_receipts WHERE volunteer_id = ? AND mutation_id = ?').get(volunteerId, clientMutationId) as { payload_hash: string; receipt_json: string } | undefined;
    if (prior) {
      db.exec('ROLLBACK');
      if (prior.payload_hash !== payloadHash) return sendError(reply, 409, 'IDEMPOTENCY_PAYLOAD_MISMATCH', errorMessages.IDEMPOTENCY_PAYLOAD_MISMATCH);
      return reply.code(200).send({ ok: true, receipt: JSON.parse(prior.receipt_json) as MutationReceipt });
    }
    const shift = getShift(db, shiftId);
    if (!shift) throw errorResult(404, 'SHIFT_NOT_FOUND', errorMessages.SHIFT_NOT_FOUND);
    if (shift.version !== expectedVersion) {
      db.exec('ROLLBACK');
      return staleReply(reply, shift);
    }
    if (action === 'claim') {
      const volunteer = getVolunteer(db, volunteerId);
      if (!volunteer) throw errorResult(403, 'NOT_QUALIFIED', errorMessages.NOT_QUALIFIED);
      const result = evaluateClaim({ shift: toShiftState(shift), volunteerId, qualifiedShelterIds: qualifiedShelters(db, volunteerId), heldShifts: heldShifts(db, volunteerId), dailyLimit: volunteer.daily_limit });
      if (!result.ok) throw errorResult(result.status, result.code, result.message);
    } else {
      const result = evaluateRelease({ shift: toShiftState(shift), volunteerId });
      if (!result.ok) throw errorResult(result.status, result.code, result.message);
    }
    const acceptedAt = new Date().toISOString();
    const holderId = action === 'claim' ? volunteerId : null;
    const newVersion = expectedVersion + 1;
    const changed = db.prepare('UPDATE shifts SET holder_id = ?, version = ? WHERE id = ? AND version = ?').run(holderId, newVersion, shiftId, expectedVersion);
    if (changed.changes !== 1) throw errorResult(409, 'STALE_VERSION', errorMessages.STALE_VERSION);
    const receipt: MutationReceipt = { mutationId: clientMutationId, action, shiftId, volunteerId, holderId, version: newVersion, acceptedAt };
    db.prepare('INSERT INTO mutation_receipts (volunteer_id, mutation_id, payload_hash, action, shift_id, receipt_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(volunteerId, clientMutationId, payloadHash, action, shiftId, JSON.stringify(receipt), acceptedAt);
    db.exec('COMMIT');
    committed = receipt;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
    if (isErrorResult(error)) {
      if (error.code === 'STALE_VERSION') {
        const current = getShift(db, shiftId);
        if (current) return staleReply(reply, current);
      }
      return sendError(reply, error.status, error.code, error.message);
    }
    throw error;
  }
  if (committed) broadcast({ type: 'roster-changed', shiftId: committed.shiftId, version: committed.version, action, at: committed.acceptedAt });
  return reply.code(200).send({ ok: true, receipt: committed });
}

app.post('/api/shifts/:shiftId/claim', async (request, reply) => handleMutation(request, reply, 'claim'));
app.post('/api/shifts/:shiftId/release', async (request, reply) => handleMutation(request, reply, 'release'));

const webDist = path.join(rootDir, 'apps', 'web', 'dist');
const indexHtml = path.join(webDist, 'index.html');
const mimeTypes: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

app.get('/assets/*', async (request, reply) => {
  const wildcard = (request.params as { '*': string })['*'];
  const safeName = path.basename(wildcard);
  const file = path.join(webDist, 'assets', safeName);
  if (!fs.existsSync(file)) return reply.code(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'asset not found' } });
  return reply.type(mimeTypes[path.extname(safeName)] ?? 'application/octet-stream').header('cache-control', 'public, max-age=31536000, immutable').send(fs.readFileSync(file));
});

app.get('/sw.js', async (_request, reply) => {
  const file = path.join(webDist, 'sw.js');
  if (!fs.existsSync(file)) return reply.code(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'service worker not built' } });
  return reply.type('text/javascript; charset=utf-8').header('cache-control', 'no-cache').header('service-worker-allowed', '/').send(fs.readFileSync(file));
});

app.setNotFoundHandler(async (request, reply) => {
  if (request.url.startsWith('/api/') || request.method !== 'GET' || !fs.existsSync(indexHtml)) {
    return reply.code(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'resource not found' } });
  }
  return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(fs.readFileSync(indexHtml, 'utf8'));
});

const port = Number(process.env.PORT ?? 3210);
const host = process.env.HOST ?? '127.0.0.1';
await app.listen({ port, host });
process.stdout.write(`qiya-api v2 listening on port ${port}\n`);

async function shutdown() {
  for (const client of sseClients) { try { client.raw.end(); } catch { /* closed */ } }
  sseClients.clear();
  try { await app.close(); } catch { /* already closed */ }
  try { db.close(); } catch { /* already closed */ }
  process.exit(0);
}
process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGINT', () => { void shutdown(); });
