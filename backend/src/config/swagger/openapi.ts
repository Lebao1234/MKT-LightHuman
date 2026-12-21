import { z, type ZodType } from 'zod';
import type { Router } from 'express';

/* ==========================================================================
   BỘ CHUYỂN DANH MỤC API (routes.ts) -> OpenAPI 3.1
   Thường không cần sửa file này khi thêm route — chỉ sửa routes.ts.
   ========================================================================== */

// ─── Kiểu khai báo dùng trong routes.ts ──────────────────────────────────────

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** 'all' = mọi tài khoản đã duyệt · 'admin' = chỉ admin · 'managers' = admin hoặc leader · [...] = một trong các quyền. */
export type Perm = 'all' | 'admin' | 'managers' | string[];

export interface RouteDoc {
  summary: string;
  description?: string;
  /** Schema Zod của body JSON (đúng schema dùng trong validate()). */
  body?: ZodType;
  /** Schema Zod của query string. */
  query?: ZodType;
  /** multipart/form-data: tên trường tệp + các trường chữ đi kèm (tên -> mô tả). */
  upload?: { field: string; fields?: Record<string, string> };
  /** Ghi đè `perm` của nhóm. */
  perm?: Perm;
  /** Ghi đè `auth` của nhóm. */
  auth?: 'bearer' | 'cookie' | 'none';
  /** Mã HTTP khi thành công (mặc định 200). */
  status?: number;
  /** Mô tả phản hồi thành công (mặc định "Thành công"). */
  ok?: string;
  /** Tên schema phản hồi trong RESPONSE_SCHEMAS. */
  returns?: keyof typeof RESPONSE_SCHEMAS;
  /** Lỗi riêng của route (mã -> mô tả); ghi đè mô tả lỗi mặc định cùng mã. */
  errors?: Record<number, string>;
}

export interface ApiSection {
  /** Tên nhóm hiển thị trong Swagger UI. */
  tag: string;
  description: string;
  /** Quyền mặc định cho mọi route trong nhóm (mặc định 'all'). */
  perm?: Perm;
  /** Cách xác thực mặc định (mặc định 'bearer'). */
  auth?: RouteDoc['auth'];
  /** Khoá dạng 'GET /posts/:id' — đường dẫn tính từ /api. */
  routes: Record<`${Method} /${string}`, RouteDoc>;
}

// ─── Schema phản hồi dùng chung (components.schemas) ─────────────────────────
// Chỉ khai báo những gì route nào đó tham chiếu tới qua `returns`.

const PublicUser = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    displayId: { type: 'string', example: 'NV0001' },
    name: { type: 'string' },
    email: { type: 'string', format: 'email' },
    role: { type: 'string', enum: ['admin', 'leader', 'user', 'viewer'] },
    approved: { type: 'boolean' },
    permissions: { type: 'array', items: { type: 'string' } },
    avatar_url: { type: ['string', 'null'] },
  },
};

export const RESPONSE_SCHEMAS = {
  Error: {
    type: 'object',
    properties: { error: { type: 'string', example: 'Mô tả lỗi' } },
  },
  Message: {
    type: 'object',
    properties: { message: { type: 'string' } },
  },
  PublicUser,
  LoginResponse: {
    type: 'object',
    properties: {
      message: { type: 'string' },
      token: { type: 'string', description: 'Access token JWT, hết hạn sau 15 phút' },
      user: { $ref: '#/components/schemas/PublicUser' },
    },
  },
  RefreshResponse: {
    type: 'object',
    properties: {
      token: { type: 'string', description: 'Access token JWT mới' },
      user: { $ref: '#/components/schemas/PublicUser' },
    },
  },
  Profile: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      name: { type: 'string' },
      email: { type: 'string', format: 'email' },
      role: { type: 'string', enum: ['admin', 'leader', 'user', 'viewer'] },
      permissions: { type: 'array', items: { type: 'string' } },
      avatar_url: { type: ['string', 'null'] },
    },
  },
  BulkDeleteResult: {
    type: 'object',
    properties: {
      deleted: { type: 'array', items: { type: 'integer' }, description: 'ID đã xoá' },
      failed: {
        type: 'array',
        description: 'ID bị bỏ qua kèm lý do',
        items: { type: 'object', properties: { id: { type: 'integer' }, error: { type: 'string' } } },
      },
    },
  },
} as const;

// ─── Chuyển đổi ──────────────────────────────────────────────────────────────

type JsonSchema = Record<string, unknown>;

/** Zod -> JSON Schema phía INPUT (cái client gửi lên), bỏ khoá $schema. */
const zodToJson = (schema: ZodType): JsonSchema => {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as JsonSchema;
  delete json.$schema;
  return json;
};

const splitKey = (key: string) => {
  const [method, path] = key.split(' ');
  return { method: method.toLowerCase(), path };
};

/** '/posts/:id' -> '/posts/{id}' */
const toOpenApiPath = (path: string) => path.replace(/:(\w+)/g, '{$1}');

const pathParams = (path: string) =>
  [...path.matchAll(/:(\w+)/g)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: name === 'token' ? { type: 'string' } : { type: 'integer', minimum: 1 },
  }));

const queryParams = (schema: ZodType) => {
  const json = zodToJson(schema);
  const props = (json.properties ?? {}) as Record<string, JsonSchema>;
  const required = new Set((json.required as string[] | undefined) ?? []);
  return Object.entries(props).map(([name, s]) => ({
    name,
    in: 'query',
    required: required.has(name),
    ...(typeof s.description === 'string' ? { description: s.description } : {}),
    schema: s,
  }));
};

const permText = (perm: Perm) =>
  perm === 'all' ? 'Mọi tài khoản đã duyệt.'
  : perm === 'admin' ? 'Chỉ admin.'
  : perm === 'managers' ? 'Admin hoặc leader.'
  : `Cần một trong các quyền: ${perm.map((p) => `\`${p}\``).join(', ')} (admin luôn có).`;

const errorResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});

const SECURITY = {
  bearer: [{ bearerAuth: [] }],
  cookie: [{ cookieAuth: [], csrfHeader: [] }],
  none: [],
};

const requestBody = (r: RouteDoc) => {
  if (r.body) {
    return { required: true, content: { 'application/json': { schema: zodToJson(r.body) } } };
  }
  if (r.upload) {
    const textFields = Object.fromEntries(
      Object.entries(r.upload.fields ?? {}).map(([name, description]) => [name, { type: 'string', description }])
    );
    return {
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            required: [r.upload.field],
            properties: { [r.upload.field]: { type: 'string', format: 'binary', description: 'Tệp, tối đa 10MB' }, ...textFields },
          },
        },
      },
    };
  }
  return undefined;
};

/** Các lỗi mặc định suy ra từ khai báo, rồi ghép thêm `errors` riêng của route. */
const responses = (path: string, r: RouteDoc, auth: RouteDoc['auth']) => {
  const status = String(r.status ?? 200);
  const success = r.returns
    ? { description: r.ok ?? 'Thành công', content: { 'application/json': { schema: { $ref: `#/components/schemas/${r.returns}` } } } }
    : { description: r.ok ?? 'Thành công' };

  const defaults: Record<number, string> = {};
  if (r.body || r.query || r.upload) defaults[400] = 'Dữ liệu không hợp lệ';
  if (auth === 'bearer') {
    defaults[401] = 'Chưa đăng nhập / token hết hạn';
    defaults[403] = 'Không có quyền hoặc tài khoản chưa được duyệt';
  }
  if (path.includes(':')) defaults[404] = 'Không tìm thấy';

  const errors = { ...defaults, ...r.errors };
  return {
    [status]: success,
    ...Object.fromEntries(Object.entries(errors).map(([code, desc]) => [code, errorResponse(desc)])),
  };
};

// ─── Hàm xuất ra ngoài ───────────────────────────────────────────────────────

/** Sinh `paths` của OpenAPI từ danh mục. */
export const buildPaths = (sections: ApiSection[]) => {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const section of sections) {
    for (const [key, r] of Object.entries(section.routes)) {
      const { method, path } = splitKey(key);
      const auth = r.auth ?? section.auth ?? 'bearer';
      const perm = r.perm ?? section.perm ?? 'all';
      const parameters = [...pathParams(path), ...(r.query ? queryParams(r.query) : [])];
      const body = requestBody(r);

      const description = auth === 'bearer'
        ? [r.description, `**Quyền:** ${permText(perm)}`].filter(Boolean).join('\n\n')
        : r.description;

      (paths[toOpenApiPath(path)] ??= {})[method] = {
        tags: [section.tag],
        summary: r.summary,
        ...(description ? { description } : {}),
        security: SECURITY[auth],
        ...(parameters.length ? { parameters } : {}),
        ...(body ? { requestBody: body } : {}),
        responses: responses(path, r, auth),
      };
    }
  }

  return paths;
};

/** Danh sách tag (thứ tự hiển thị = thứ tự nhóm trong routes.ts). */
export const buildTags = (sections: ApiSection[]) =>
  sections.map(({ tag, description }) => ({ name: tag, description }));

/**
 * So route thật trong các router với danh mục. Trả về route chưa được khai báo
 * (vd "POST /posts/:id/share") để cảnh báo khi khởi động.
 * `prefix` là phần đường dẫn router được mount thêm sau /api (vd '/auth').
 */
export const findUndocumentedRoutes = (sections: ApiSection[], mounts: Array<{ prefix: string; router: Router }>) => {
  const documented = new Set(sections.flatMap((s) => Object.keys(s.routes)));
  const missing: string[] = [];

  for (const { prefix, router } of mounts) {
    for (const layer of router.stack as Array<{ route?: { path: string; methods: Record<string, boolean> } }>) {
      if (!layer.route) continue;
      for (const method of Object.keys(layer.route.methods)) {
        const key = `${method.toUpperCase()} ${prefix}${layer.route.path}`;
        if (!documented.has(key)) missing.push(key);
      }
    }
  }
  return missing;
};
