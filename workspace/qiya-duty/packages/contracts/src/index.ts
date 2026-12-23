import { z } from 'zod';

export const API_CONTRACT = 'qiya-duty-legacy-v1';

export const volunteerIdSchema = z.string().regex(/^V0[1-9]$/, 'volunteerId must look like V01');
export const shiftIdSchema = z.string().regex(/^S[123]-D[1-7]-P[1-4]$/, 'shiftId must look like S1-D1-P1');
export const actionSchema = z.enum(['claim', 'release']);

export const rosterQuerySchema = z.object({ volunteerId: volunteerIdSchema.optional() });
export const historyQuerySchema = z.object({ volunteerId: volunteerIdSchema.optional() });

// Legacy v1.4 writes only carried a volunteer id. Unknown fields are ignored by zod's default object policy.
export const claimRequestSchema = z.object({ volunteerId: volunteerIdSchema });
export const releaseRequestSchema = z.object({ volunteerId: volunteerIdSchema });
export type ClaimRequest = z.infer<typeof claimRequestSchema>;
export type ReleaseRequest = z.infer<typeof releaseRequestSchema>;

export const mutationReceiptSchema = z.object({
  mutationId: z.string().min(1),
  action: actionSchema,
  shiftId: shiftIdSchema,
  volunteerId: volunteerIdSchema,
  holderId: volunteerIdSchema.nullable(),
  version: z.number().int().positive(),
  acceptedAt: z.string().datetime({ offset: true }),
});
export type MutationReceipt = z.infer<typeof mutationReceiptSchema>;

export const errorCodeSchema = z.enum([
  'VALIDATION',
  'SHIFT_NOT_FOUND',
  'NOT_QUALIFIED',
  'SHIFT_CLOSED',
  'SHIFT_TAKEN',
  'SHIFT_OVERLAP',
  'DAILY_LIMIT',
  'NOT_HOLDER',
  'STALE_VERSION',
  'IDEMPOTENCY_PAYLOAD_MISMATCH',
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const errorResponseSchema = z.object({
  ok: z.literal(false),
  error: z.object({ code: errorCodeSchema, message: z.string() }),
});
export const mutationSuccessSchema = z.object({ ok: z.literal(true), receipt: mutationReceiptSchema });
export type MutationSuccess = z.infer<typeof mutationSuccessSchema>;
export type MutationError = z.infer<typeof errorResponseSchema>;

export const errorMessages: Record<ErrorCode, string> = {
  VALIDATION: '请求参数不符合契约。',
  SHIFT_NOT_FOUND: '未找到这个班次。',
  NOT_QUALIFIED: '当前志工尚未获得该棚的值守资格。',
  SHIFT_CLOSED: '该班次处于维护封闭中，暂不可领取。',
  SHIFT_TAKEN: '该班次已被其他志工领取。',
  SHIFT_OVERLAP: '同一天同一时段只能值守一个棚，已领取重叠班次。',
  DAILY_LIMIT: '每人每日最多领取 2 班，已达上限。',
  NOT_HOLDER: '只有当前持有人可以释放这个班次。',
  STALE_VERSION: '名单已经变化，请刷新后基于最新版本重试。',
  IDEMPOTENCY_PAYLOAD_MISMATCH: '同一个操作编号被用于不同的请求内容，已拒绝。',
};
