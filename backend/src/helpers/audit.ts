import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, type PrismaClient } from '@prisma/client';

/*
 * ─── NHẬT KÝ HOẠT ĐỘNG (audit log) ───────────────────────────────────────────
 *
 * Ghi TỰ ĐỘNG mọi thao tác thêm / sửa / xoá trên các model trong AUDITED_MODELS
 * bằng một Prisma query extension — controller không phải nhớ gọi gì cả, nên
 * tính năng mới thêm sau cũng tự được ghi.
 *
 * Luồng:
 *   1. Middleware `auditContext` (gắn ở router /api) mở một AsyncLocalStorage
 *      chứa người thao tác + IP cho mỗi request GHI.
 *   2. Extension chặn create/update/upsert/delete/…Many của model được theo dõi:
 *      đọc trạng thái TRƯỚC (bằng client gốc, không qua extension), chạy câu
 *      lệnh, tính các trường thay đổi rồi đẩy vào hàng đợi của request.
 *   3. Khi response kết thúc với status < 400, hàng đợi được ghi bằng MỘT câu
 *      createMany. Request lỗi (thường kéo theo transaction bị huỷ) thì bỏ hàng
 *      đợi — nhật ký không có dòng "ma" cho thay đổi chưa từng xảy ra.
 *
 * Không có ngữ cảnh (job nền, script nhập liệu, seed) → không ghi: đó là thao
 * tác của hệ thống, không phải của một người.
 *
 * Ghi nhật ký KHÔNG BAO GIỜ được làm hỏng thao tác chính: mọi lỗi ở đây chỉ log.
 */

export interface AuditContext {
  actorId: number;
  ip: string | null;
  pending: Prisma.AuditLogCreateManyInput[];
  /** Đã ghi hàng đợi (response xong) — ghi tiếp phát sinh sau đó thì ghi ngay. */
  flushed: boolean;
  /** Request lỗi: bỏ mọi nhật ký của request này. */
  discarded?: boolean;
}

const storage = new AsyncLocalStorage<AuditContext>();

export const runWithAuditContext = <T>(ctx: AuditContext, fn: () => T): T => storage.run(ctx, fn);
export const getAuditContext = (): AuditContext | undefined => storage.getStore();

/**
 * Model được ghi nhật ký. Chỉ các đối tượng nghiệp vụ có ý nghĩa với con người;
 * cố ý bỏ: bảng nối (PostChannel, PostAssignee, PostTag, TaskCollaborator,
 * AssetUsage), bảng kỹ thuật (RefreshSession, JobRun, Notification, AuditLog)
 * và ChannelDocument (Sổ bài đăng tự lưu vài giây một lần — sẽ làm ngập log;
 * bài đồng bộ từ sổ sang vẫn được ghi ở model Post).
 *
 * Thêm model nghiệp vụ mới → thêm vào đây.
 */
export const AUDITED_MODELS: ReadonlySet<string> = new Set<Prisma.ModelName>([
  'User',
  'Channel',
  'ChannelMetric',
  'Campaign',
  'CampaignPlanShare',
  'Post',
  'PostMetric',
  'PostDocument',
  'Exchange',
  'Task',
  'Asset',
  'Kpi',
  'Customer',
  'CustomerContact',
  'CustomerDocument',
  'TeamReportShare',
  'AdminTool',
]);

/** Trường không đáng ghi (tự đổi theo mỗi lần lưu, hoặc do job hệ thống đặt). */
// `id` đã nằm ở cột entity_id nên không lặp lại trong danh sách thay đổi.
const IGNORED_FIELDS = new Set(['id', 'created_at', 'updated_at', 'version', 'overdue_notified_at']);
/** Trường nhạy cảm: chỉ ghi "đã đổi", không ghi giá trị. */
const SENSITIVE_FIELD = /pass|token|secret|hash/i;
const REDACTED = '[đã ẩn]';
const MAX_TEXT = 500;
/** Trần số dòng đọc trước cho updateMany / deleteMany — đủ cho mọi thao tác hàng loạt của UI. */
const MAX_BULK_ROWS = 500;
const LABEL_FIELDS = ['title', 'name', 'code', 'email'] as const;

type Row = Record<string, unknown>;

interface ModelMeta {
  delegate: string;
  idField: string | null;
  scalars: Set<string>;
}

/** Siêu dữ liệu model lấy từ DMMF (một lần lúc khởi động). */
const MODEL_META: ReadonlyMap<string, ModelMeta> = new Map(
  Prisma.dmmf.datamodel.models.map((m) => [
    m.name,
    {
      delegate: m.name.charAt(0).toLowerCase() + m.name.slice(1),
      idField: m.fields.find((f) => f.isId)?.name ?? null,
      scalars: new Set(m.fields.filter((f) => f.kind === 'scalar' || f.kind === 'enum').map((f) => f.name)),
    },
  ])
);

// ─── Chuẩn hoá giá trị để so sánh và lưu JSON ────────────────────────────────

const normalize = (field: string, value: unknown): unknown => {
  if (value === undefined) return undefined;
  if (SENSITIVE_FIELD.test(field)) return value === null ? null : REDACTED;
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (Prisma.Decimal.isDecimal(value)) return (value as Prisma.Decimal).toString();
  if (typeof value === 'string') return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
  if (typeof value === 'object') {
    // Cột Json / mảng: giữ nguyên nếu nhỏ, quá dài thì cắt thành chuỗi
    const json = JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    return json.length > MAX_TEXT ? `${json.slice(0, MAX_TEXT)}…` : JSON.parse(json);
  }
  return value;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Giá trị trường vô hướng mà `data` của câu update sẽ ghi, tính trên `before`.
 * Bỏ qua thao tác quan hệ (connect, create lồng…) — kết quả của câu lệnh sẽ
 * bổ sung cột khoá ngoại tương ứng.
 */
const applyScalarData = (meta: ModelMeta, before: Row, data: unknown): Row => {
  const out: Row = { ...before };
  if (!data || typeof data !== 'object') return out;
  for (const [key, raw] of Object.entries(data as Row)) {
    if (!meta.scalars.has(key) || raw === undefined) continue;
    if (raw === null || typeof raw !== 'object' || raw instanceof Date || Prisma.Decimal.isDecimal(raw) || Array.isArray(raw)) {
      out[key] = raw;
      continue;
    }
    const op = raw as Row;
    const cur = Number(before[key] ?? 0);
    if ('set' in op) out[key] = op.set;
    else if ('increment' in op) out[key] = cur + Number(op.increment);
    else if ('decrement' in op) out[key] = cur - Number(op.decrement);
    else if ('multiply' in op) out[key] = cur * Number(op.multiply);
    else if ('divide' in op) out[key] = cur / Number(op.divide);
    else out[key] = raw; // cột Json nhận object thẳng
  }
  return out;
};

/** Chỉ giữ các cột vô hướng của model (bỏ quan hệ được include/select). */
const pickScalars = (meta: ModelMeta, row: unknown): Row => {
  const out: Row = {};
  if (!row || typeof row !== 'object') return out;
  for (const [k, v] of Object.entries(row as Row)) if (meta.scalars.has(k)) out[k] = v;
  return out;
};

const labelOf = (row: Row | null | undefined): string | null => {
  if (!row) return null;
  for (const k of LABEL_FIELDS) {
    const v = row[k];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 200);
  }
  return null;
};

/** { field: [trước, sau] } cho các trường khác nhau; null nếu không có gì đổi. */
const diff = (before: Row | null, after: Row | null): Record<string, [unknown, unknown]> | null => {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const out: Record<string, [unknown, unknown]> = {};
  for (const k of keys) {
    if (IGNORED_FIELDS.has(k)) continue;
    const a = normalize(k, before ? before[k] : null) ?? null;
    const b = normalize(k, after ? after[k] : null) ?? null;
    // Trường nhạy cảm: so trên giá trị THẬT, chỉ lưu nhãn đã ẩn
    const changed = SENSITIVE_FIELD.test(k) ? !same(before?.[k] ?? null, after?.[k] ?? null) : !same(a, b);
    if (changed) out[k] = [a, b];
  }
  return Object.keys(out).length ? out : null;
};

// ─── Ghi vào hàng đợi của request ────────────────────────────────────────────

type Action = 'CREATE' | 'UPDATE' | 'DELETE';

let flushWriter: ((rows: Prisma.AuditLogCreateManyInput[]) => Promise<unknown>) | null = null;

const record = (ctx: AuditContext, model: string, meta: ModelMeta, action: Action, before: Row | null, after: Row | null) => {
  if (ctx.discarded) return;
  const changes = diff(action === 'CREATE' ? null : before, action === 'DELETE' ? null : after);
  if (action === 'UPDATE' && !changes) return; // chỉ "chạm" updated_at — không đáng ghi

  const ref = after ?? before;
  const id = meta.idField && ref ? ref[meta.idField] : undefined;
  const entry: Prisma.AuditLogCreateManyInput = {
    actor_id: ctx.actorId,
    action,
    entity: model,
    entity_id: id === undefined || id === null ? null : String(id),
    entity_label: labelOf(after) ?? labelOf(before),
    changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined,
    ip: ctx.ip,
  };

  if (!ctx.flushed) {
    ctx.pending.push(entry);
  } else {
    // Ghi phát sinh sau khi đã trả response (việc chạy nền của request) — ghi ngay
    flushWriter?.([entry]).catch((err) => console.error('[audit] Không ghi được nhật ký:', err));
  }
};

/** Request thất bại: bỏ hàng đợi và mọi ghi phát sinh sau đó. */
export const discardAuditContext = (ctx: AuditContext): void => {
  ctx.discarded = true;
  ctx.flushed = true;
  ctx.pending.length = 0;
};

/** Ghi toàn bộ hàng đợi của một request (gọi khi response kết thúc thành công). */
export const flushAuditContext = async (ctx: AuditContext): Promise<void> => {
  ctx.flushed = true;
  const rows = ctx.pending.splice(0);
  if (rows.length === 0 || !flushWriter) return;
  try {
    await flushWriter(rows);
  } catch (err) {
    console.error('[audit] Không ghi được nhật ký:', err);
  }
};

// ─── Prisma extension ────────────────────────────────────────────────────────

/**
 * Bọc PrismaClient bằng extension ghi nhật ký. `base` là client GỐC: dùng để
 * đọc trạng thái trước và ghi nhật ký mà không bị chính extension chặn lại.
 */
export const withAudit = (base: PrismaClient) => {
  flushWriter = (rows) => base.auditLog.createMany({ data: rows });

  const delegateOf = (meta: ModelMeta) => (base as unknown as Record<string, Record<string, (a: unknown) => Promise<unknown>>>)[meta.delegate];

  /** Ngữ cảnh + siêu dữ liệu nếu thao tác này cần ghi; undefined = bỏ qua. */
  const target = (model: string | undefined) => {
    const ctx = getAuditContext();
    if (!ctx || !model || !AUDITED_MODELS.has(model)) return undefined;
    const meta = MODEL_META.get(model);
    return meta ? { ctx, meta } : undefined;
  };

  // Đọc trạng thái trước. Lỗi đọc không được chặn thao tác chính.
  const findOne = async (meta: ModelMeta, where: unknown): Promise<Row | null> => {
    try {
      const row = await delegateOf(meta).findUnique({ where });
      return row ? pickScalars(meta, row) : null; // không thấy (vd. vừa tạo trong cùng transaction)
    } catch (err) {
      console.error('[audit] Không đọc được trạng thái trước:', err);
      return null;
    }
  };
  const findMany = async (meta: ModelMeta, where: unknown): Promise<Row[]> => {
    try {
      const rows = (await delegateOf(meta).findMany({ where, take: MAX_BULK_ROWS })) as unknown[];
      return rows.map((r) => pickScalars(meta, r));
    } catch (err) {
      console.error('[audit] Không đọc được trạng thái trước:', err);
      return [];
    }
  };

  /** Bọc phần ghi nhật ký để lỗi ở đây không bao giờ lan ra thao tác chính. */
  const safely = (fn: () => void) => {
    try {
      fn();
    } catch (err) {
      console.error('[audit] Lỗi khi lập nhật ký:', err);
    }
  };

  return base.$extends({
    name: 'audit-log',
    query: {
      $allModels: {
        async create({ model, args, query }) {
          const t = target(model);
          const result = await query(args);
          if (t) safely(() => record(t.ctx, model, t.meta, 'CREATE', null, { ...pickScalars(t.meta, args.data), ...pickScalars(t.meta, result) }));
          return result;
        },

        async createMany({ model, args, query }) {
          const t = target(model);
          const result = await query(args);
          if (t) {
            const items = (Array.isArray(args.data) ? args.data : [args.data]).slice(0, MAX_BULK_ROWS);
            safely(() => items.forEach((d) => record(t.ctx, model, t.meta, 'CREATE', null, pickScalars(t.meta, d))));
          }
          return result;
        },

        async createManyAndReturn({ model, args, query }) {
          const t = target(model);
          const result = await query(args);
          if (t) safely(() => (result as unknown[]).slice(0, MAX_BULK_ROWS).forEach((r) => record(t.ctx, model, t.meta, 'CREATE', null, pickScalars(t.meta, r))));
          return result;
        },

        async update({ model, args, query }) {
          const t = target(model);
          if (!t) return query(args);
          const before = await findOne(t.meta, args.where);
          const result = await query(args);
          // "Sau" = trước + dữ liệu ghi + cột vô hướng của kết quả (đúng cả khi
          // câu lệnh chạy trong transaction mà client gốc chưa nhìn thấy).
          if (before) safely(() => record(t.ctx, model, t.meta, 'UPDATE', before, { ...applyScalarData(t.meta, before, args.data), ...pickScalars(t.meta, result) }));
          return result;
        },

        async upsert({ model, args, query }) {
          const t = target(model);
          if (!t) return query(args);
          const before = await findOne(t.meta, args.where);
          const result = await query(args);
          safely(() => {
            const after = pickScalars(t.meta, result);
            if (before) record(t.ctx, model, t.meta, 'UPDATE', before, { ...applyScalarData(t.meta, before, args.update), ...after });
            else record(t.ctx, model, t.meta, 'CREATE', null, { ...pickScalars(t.meta, args.create), ...after });
          });
          return result;
        },

        async updateMany({ model, args, query }) {
          const t = target(model);
          if (!t) return query(args);
          const before = await findMany(t.meta, args.where);
          const result = await query(args);
          safely(() => before.forEach((row) => record(t.ctx, model, t.meta, 'UPDATE', row, applyScalarData(t.meta, row, args.data))));
          return result;
        },

        async delete({ model, args, query }) {
          const t = target(model);
          if (!t) return query(args);
          const before = await findOne(t.meta, args.where);
          const result = await query(args);
          // Kết quả của delete là chính dòng bị xoá — chính xác cả khi chạy trong transaction
          safely(() => record(t.ctx, model, t.meta, 'DELETE', { ...(before ?? {}), ...pickScalars(t.meta, result) }, null));
          return result;
        },

        async deleteMany({ model, args, query }) {
          const t = target(model);
          if (!t) return query(args);
          const before = await findMany(t.meta, args?.where);
          const result = await query(args);
          safely(() => before.forEach((row) => record(t.ctx, model, t.meta, 'DELETE', row, null)));
          return result;
        },
      },
    },
  });
};

// ─── Dọn nhật ký cũ ──────────────────────────────────────────────────────────

/** Giữ nhật ký 365 ngày. */
export const AUDIT_RETENTION_DAYS = 365;
