import { z } from 'zod';
import { AUDITED_MODELS } from '../helpers/audit';
import { dateOnly, enumListQuery } from './common';

export const AUDIT_ACTIONS = ['CREATE', 'UPDATE', 'DELETE'] as const;
const AUDIT_ENTITIES = [...AUDITED_MODELS] as [string, ...string[]];

// GET /audit-logs — phân trang keyset theo id giảm dần (`cursor` = id cuối trang trước)
export const listAuditLogsQuerySchema = z
  .object({
    actor_id:  z.coerce.number().int().positive().optional(),
    entity:    enumListQuery(AUDIT_ENTITIES),
    entity_id: z.string().trim().max(64).optional(),
    action:    enumListQuery(AUDIT_ACTIONS),
    /** Ngày theo lịch VN, tính cả hai đầu */
    from:      dateOnly.optional(),
    to:        dateOnly.optional(),
    cursor:    z.coerce.number().int().positive().optional(),
    limit:     z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'Ngày bắt đầu phải trước ngày kết thúc.', path: ['from'] });

export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
