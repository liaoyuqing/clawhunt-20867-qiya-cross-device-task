import Fastify, { type FastifyReply } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { evaluateClaim, evaluateRelease, type ShiftState } from '@qiya/domain';
import {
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

const rootDir = resolveTargetRoot();
const { db } = openDatabase(rootDir, process.env.QIYA_DB_PATH);
const app = Fastify({ logger: false });

function sendError(reply: FastifyReply, status: number, code: ErrorCode, message: string) {
  return reply.code(status).send({ ok: false, error: { code, message } });
}

function isErrorResult(value: unknown): value is ErrorResult {
  return typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false;
}

function toShiftState(shift: NonNullable<ReturnType<typeof getShift>>): ShiftState {
  return {
    id: shift.id,
    shelterId: shift.shelter_id,
    date: shift.date,
    slotId: shift.slot_id,
    closed: Boolean(shift.closed),
    holderId: shift.holder_id,
    version: shift.version,
  };
}

function rawMutationId(body: unknown): string {
  if (typeof body === 'object' && body !== null) {
    const candidate = (body as { clientMutationId?: unknown }).clientMutationId;
    if (typeof candidate === 'string' && candidate.length >= 8) return candidate;
  }
  return randomUUID();
}

app.get('/api/health', async () => ({ ok: true, service: 'qiya-api', contract: 'qiya-duty-legacy-v1' }));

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

// Legacy v1.4 claim: rules live on the server, but there is no expectedVersion, no idempotency and no cross-tab push.
app.post('/api/shifts/:shiftId/claim', async (request, reply) => {
  const { shiftId } = request.params as { shiftId: string };
  const parsed = claimRequestSchema.safeParse(request.body);
  if (!parsed.success) return sendError(reply, 400, 'VALIDATION', errorMessages.VALIDATION);
  const { volunteerId } = parsed.data;
  const mutationId = rawMutationId(request.body);
  try {
    db.exec('BEGIN IMMEDIATE');
    const shift = getShift(db, shiftId);
    if (!shift) throw errorResult(404, 'SHIFT_NOT_FOUND', errorMessages.SHIFT_NOT_FOUND);
    const volunteer = getVolunteer(db, volunteerId);
    if (!volunteer) throw errorResult(403, 'NOT_QUALIFIED', errorMessages.NOT_QUALIFIED);
    const result = evaluateClaim({
      shift: toShiftState(shift),
      volunteerId,
      qualifiedShelterIds: qualifiedShelters(db, volunteerId),
      heldShifts: heldShifts(db, volunteerId),
      dailyLimit: volunteer.daily_limit,
    });
    if (!result.ok) throw errorResult(result.status, result.code, result.message);
    const acceptedAt = new Date().toISOString();
    db.prepare('UPDATE shifts SET holder_id = ?, version = version + 1 WHERE id = ?').run(volunteerId, shift.id);
    db.exec('COMMIT');
    const receipt: MutationReceipt = { mutationId, action: 'claim', shiftId: shift.id, volunteerId, holderId: volunteerId, version: shift.version + 1, acceptedAt };
    return reply.code(200).send({ ok: true, receipt });
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
    if (isErrorResult(error)) return sendError(reply, error.status, error.code, error.message);
    throw error;
  }
});

app.post('/api/shifts/:shiftId/release', async (request, reply) => {
  const { shiftId } = request.params as { shiftId: string };
  const parsed = releaseRequestSchema.safeParse(request.body);
  if (!parsed.success) return sendError(reply, 400, 'VALIDATION', errorMessages.VALIDATION);
  const { volunteerId } = parsed.data;
  const mutationId = rawMutationId(request.body);
  try {
    db.exec('BEGIN IMMEDIATE');
    const shift = getShift(db, shiftId);
    if (!shift) throw errorResult(404, 'SHIFT_NOT_FOUND', errorMessages.SHIFT_NOT_FOUND);
    const result = evaluateRelease({ shift: toShiftState(shift), volunteerId });
    if (!result.ok) throw errorResult(result.status, result.code, result.message);
    const acceptedAt = new Date().toISOString();
    db.prepare('UPDATE shifts SET holder_id = NULL, version = version + 1 WHERE id = ?').run(shift.id);
    db.exec('COMMIT');
    const receipt: MutationReceipt = { mutationId, action: 'release', shiftId: shift.id, volunteerId, holderId: null, version: shift.version + 1, acceptedAt };
    return reply.code(200).send({ ok: true, receipt });
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
    if (isErrorResult(error)) return sendError(reply, error.status, error.code, error.message);
    throw error;
  }
});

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

app.setNotFoundHandler(async (request, reply) => {
  if (request.url.startsWith('/api/') || request.method !== 'GET' || !fs.existsSync(indexHtml)) {
    return reply.code(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'resource not found' } });
  }
  return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(fs.readFileSync(indexHtml, 'utf8'));
});

const port = Number(process.env.PORT ?? 3210);
const host = process.env.HOST ?? '127.0.0.1';
await app.listen({ port, host });
process.stdout.write(`qiya-api legacy-v1 listening on port ${port}\n`);

async function shutdown() {
  try { await app.close(); } catch { /* already closed */ }
  try { db.close(); } catch { /* already closed */ }
  process.exit(0);
}
process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGINT', () => { void shutdown(); });
