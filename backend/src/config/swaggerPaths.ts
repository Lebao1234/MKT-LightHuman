import { z, type ZodType } from 'zod';
import type { Router } from 'express';
import {
  createTaskSchema,
  listTasksQuerySchema,
  taskShareDocxQuerySchema,
  updateTaskSchema,
} from '../schemas/task';
import { changeRoleSchema, createUserSchema, resetPasswordSchema, updatePermissionsSchema, updateUserSchema } from '../schemas/auth';
import {
  bulkChannelMetricsSchema,
  bulkPostMetricsSchema,
  channelMetricAggregateQuerySchema,
  createCampaignSchema,
  createChannelMetricSchema,
  createChannelSchema,
  createNoteSchema,
  createPostMetricSchema,
  createPostSchema,
  listCampaignsQuerySchema,
  listChannelsQuerySchema,
  listNotesQuerySchema,
  listPostsQuerySchema,
  metricRangeQuerySchema,
  overviewQuerySchema,
  setAssigneesSchema,
  updateCampaignSchema,
  updateChannelSchema,
  updateNoteSchema,
  updatePostChannelSchema,
  updatePostSchema,
} from '../schemas/media';
import {
  cloneKpiSchema,
  createKpiSchema,
  createSupportRequestSchema,
  leaderWeeklyQuerySchema,
  listKpisQuerySchema,
  monthlyOverviewQuerySchema,
  tasksByDueQuerySchema,
  updateKpiSchema,
  updateSupportRequestSchema,
} from '../schemas/management';
import {
  bulkCreateAssetsSchema,
  bulkDeleteAssetsSchema,
  createAssetSchema,
  recordUsageSchema,
  updateAssetSchema,
} from '../schemas/asset';
import { bulkIdsSchema } from '../schemas/common';
import { createTeamReportSchema, previewTeamReportQuerySchema } from '../schemas/teamReport';

/* ==========================================================================
   TÀI LIỆU OPENAPI CHO CÁC API NGHIỆP VỤ (mọi route dưới /api, trừ /api/auth)
   --------------------------------------------------------------------------
   Thân request và query KHÔNG viết tay: sinh thẳng từ đúng schema Zod mà
   routes/api.ts dùng để validate (z.toJSONSchema), nên tài liệu không thể lệch
   với validation. Muốn thêm route: thêm vào routes/api.ts rồi khai báo một dòng
   trong ROUTE_DOCS; khi khởi động (ngoài production) server cảnh báo nếu có
   route chưa được khai báo — xem findUndocumentedRoutes().

   Các route /auth/* vẫn được mô tả bằng JSDoc @swagger trong routes/authRoute.ts.
   ========================================================================== */

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

interface RouteDoc {
  method: Method;
  /** Đường dẫn kiểu Express, tính từ /api (vd '/posts/:id'). */
  path: string;
  tag: string;
  summary: string;
  description?: string;
  body?: ZodType;
  query?: ZodType;
  /** multipart/form-data: tên trường tệp + các trường chữ đi kèm. */
  upload?: { field: string; fields?: Record<string, string> };
  /** Quyền cần có (một trong các quyền) — hoặc 'admin' nếu chỉ admin. */
  perm?: string[] | 'admin';
  /** Mô tả phản hồi thành công. */
  ok?: string;
  /** Schema phản hồi (tham chiếu components/schemas). */
  okRef?: string;
  okStatus?: number;
  /** Route công khai, không cần đăng nhập (không nằm trong router /api). */
  public?: boolean;
}

const MEDIA = ['media.view', 'media.manage'];
const KPI = ['media.view', 'media.manage', 'media.kpi'];
const TASKS = ['tasks.view', 'tasks.team'];
const RESOURCES = ['resources.view', 'resources.manage'];

// Query của GET /assets: controller đọc thẳng req.query, chưa có schema Zod.
const listAssetsQueryDoc = z.object({
  type: z.enum(['IMAGE', 'VIDEO', 'DOCUMENT', 'AUDIO']).optional().describe('Mặc định DOCUMENT'),
  category: z.string().optional(),
  search: z.string().optional(),
  scope: z.enum(['mine', 'team']).optional().describe('mine = của tôi (mặc định), team = cả team'),
  page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).optional(),
});

const BULK_DELETE_NOTE =
  'Mỗi ID đi qua đúng kiểm tra quyền của API xoá đơn. ID không có quyền / không tồn tại được bỏ qua và trả về trong `failed`.';

export const ROUTE_DOCS: RouteDoc[] = [
  // ─── Người dùng ────────────────────────────────────────────────────────────
  { method: 'get', path: '/users', tag: 'Users', summary: 'Danh sách người dùng', description: 'Mọi tài khoản đã duyệt đều gọi được (dùng cho chọn người, @mention).' },
  { method: 'get', path: '/users/pending', tag: 'Users', summary: 'Danh sách tài khoản chờ duyệt', perm: 'admin' },
  { method: 'post', path: '/users', tag: 'Users', summary: 'Tạo tài khoản', body: createUserSchema, perm: 'admin', okStatus: 201 },
  { method: 'get', path: '/users/:id', tag: 'Users', summary: 'Chi tiết người dùng' },
  { method: 'put', path: '/users/:id', tag: 'Users', summary: 'Cập nhật hồ sơ', description: 'Chính chủ sửa hồ sơ của mình; admin sửa được mọi tài khoản.', body: updateUserSchema },
  { method: 'post', path: '/users/:id/avatar', tag: 'Users', summary: 'Tải ảnh đại diện', upload: { field: 'avatar' } },
  { method: 'delete', path: '/users/:id', tag: 'Users', summary: 'Xoá tài khoản', perm: 'admin' },
  { method: 'patch', path: '/users/:id/approve', tag: 'Users', summary: 'Duyệt tài khoản', perm: 'admin' },
  { method: 'patch', path: '/users/:id/role', tag: 'Users', summary: 'Đổi vai trò', body: changeRoleSchema, perm: 'admin' },
  { method: 'patch', path: '/users/:id/permissions', tag: 'Users', summary: 'Đặt quyền chi tiết', body: updatePermissionsSchema, perm: 'admin' },
  { method: 'patch', path: '/users/:id/reset-password', tag: 'Users', summary: 'Đổi / đặt lại mật khẩu', description: 'Đường đổi mật khẩu duy nhất. Chính chủ phải nhập mật khẩu cũ; admin đặt lại cho người khác. Mọi token cũ mất hiệu lực.', body: resetPasswordSchema },
  { method: 'get', path: '/permissions/groups', tag: 'Users', summary: 'Danh sách nhóm quyền chi tiết' },

  // ─── Kênh ──────────────────────────────────────────────────────────────────
  { method: 'get', path: '/channels', tag: 'Channels', summary: 'Danh sách kênh', query: listChannelsQuerySchema, perm: MEDIA },
  { method: 'post', path: '/channels', tag: 'Channels', summary: 'Tạo kênh', body: createChannelSchema, perm: MEDIA, okStatus: 201 },
  { method: 'get', path: '/channels/:id', tag: 'Channels', summary: 'Chi tiết kênh', perm: MEDIA },
  { method: 'put', path: '/channels/:id', tag: 'Channels', summary: 'Cập nhật kênh', body: updateChannelSchema, perm: MEDIA },
  { method: 'delete', path: '/channels/:id', tag: 'Channels', summary: 'Xoá kênh', perm: MEDIA },
  { method: 'get', path: '/channels/:id/metrics', tag: 'Metrics', summary: 'Số liệu theo ngày của một kênh', query: metricRangeQuerySchema, perm: MEDIA },
  { method: 'get', path: '/channels/:id/metrics/aggregate', tag: 'Metrics', summary: 'Tổng hợp số liệu của một kênh', query: channelMetricAggregateQuerySchema, perm: MEDIA },

  // ─── Chiến dịch ────────────────────────────────────────────────────────────
  { method: 'get', path: '/campaigns', tag: 'Campaigns', summary: 'Danh sách chiến dịch (phân trang)', query: listCampaignsQuerySchema, perm: MEDIA },
  { method: 'post', path: '/campaigns', tag: 'Campaigns', summary: 'Tạo chiến dịch', body: createCampaignSchema, perm: MEDIA, okStatus: 201 },
  { method: 'get', path: '/campaigns/:id', tag: 'Campaigns', summary: 'Chi tiết chiến dịch', perm: MEDIA },
  { method: 'put', path: '/campaigns/:id', tag: 'Campaigns', summary: 'Cập nhật chiến dịch', description: 'Chỉ chủ chiến dịch hoặc quản lý.', body: updateCampaignSchema, perm: MEDIA },
  { method: 'delete', path: '/campaigns/:id', tag: 'Campaigns', summary: 'Xoá chiến dịch', description: 'Bài đăng và việc được giữ lại, chỉ bỏ liên kết.', perm: MEDIA, okStatus: 204, ok: 'Đã xoá' },
  { method: 'post', path: '/campaigns/bulk-delete', tag: 'Campaigns', summary: 'Xoá nhiều chiến dịch', description: BULK_DELETE_NOTE, body: bulkIdsSchema, perm: MEDIA, okRef: 'BulkDeleteResult' },

  // ─── Bài đăng ──────────────────────────────────────────────────────────────
  { method: 'get', path: '/posts', tag: 'Posts', summary: 'Danh sách bài đăng (phân trang, lọc)', query: listPostsQuerySchema, perm: MEDIA },
  { method: 'post', path: '/posts', tag: 'Posts', summary: 'Tạo bài đăng', body: createPostSchema, perm: MEDIA, okStatus: 201 },
  { method: 'get', path: '/posts/:id', tag: 'Posts', summary: 'Chi tiết bài đăng', perm: MEDIA },
  { method: 'put', path: '/posts/:id', tag: 'Posts', summary: 'Cập nhật bài đăng', description: 'Chủ bài, người thực hiện hoặc quản lý.', body: updatePostSchema, perm: MEDIA },
  { method: 'delete', path: '/posts/:id', tag: 'Posts', summary: 'Xoá bài đăng', description: 'Chủ bài hoặc quản lý (người thực hiện không xoá được). Xoá kèm tệp đính kèm.', perm: MEDIA },
  { method: 'post', path: '/posts/bulk-delete', tag: 'Posts', summary: 'Xoá nhiều bài đăng', description: BULK_DELETE_NOTE, body: bulkIdsSchema, perm: MEDIA, okRef: 'BulkDeleteResult' },
  { method: 'put', path: '/posts/:id/assignees', tag: 'Posts', summary: 'Đặt danh sách người thực hiện', body: setAssigneesSchema, perm: MEDIA },
  { method: 'put', path: '/posts/:id/channels/:channelId', tag: 'Posts', summary: 'Cập nhật bài trên một kênh (link, ngày đăng)', body: updatePostChannelSchema, perm: MEDIA },
  { method: 'patch', path: '/posts/:id/channels/:channelId', tag: 'Posts', summary: 'Cập nhật một phần bài trên một kênh', body: updatePostChannelSchema, perm: MEDIA },
  { method: 'get', path: '/posts/:id/metrics', tag: 'Metrics', summary: 'Số liệu của một bài đăng', query: metricRangeQuerySchema, perm: MEDIA },
  { method: 'post', path: '/posts/:id/documents', tag: 'Posts', summary: 'Tải tệp đính kèm cho bài đăng', upload: { field: 'file' }, perm: MEDIA, okStatus: 201 },
  { method: 'delete', path: '/posts/:id/documents/:documentId', tag: 'Posts', summary: 'Xoá tệp đính kèm', perm: MEDIA },
  { method: 'get', path: '/tags', tag: 'Posts', summary: 'Danh sách tag bài đăng', perm: MEDIA },

  // ─── Số liệu ───────────────────────────────────────────────────────────────
  { method: 'post', path: '/metrics/posts', tag: 'Metrics', summary: 'Nhập số liệu cho một bài', body: createPostMetricSchema, perm: MEDIA, okStatus: 201 },
  { method: 'post', path: '/metrics/posts/bulk', tag: 'Metrics', summary: 'Nhập số liệu nhiều bài', body: bulkPostMetricsSchema, perm: MEDIA },
  { method: 'delete', path: '/metrics/posts/:metricId', tag: 'Metrics', summary: 'Xoá một dòng số liệu bài', perm: MEDIA },
  { method: 'post', path: '/metrics/channels', tag: 'Metrics', summary: 'Nhập số liệu kênh theo ngày (ghi đè nếu đã có)', body: createChannelMetricSchema, perm: MEDIA },
  { method: 'post', path: '/metrics/channels/bulk', tag: 'Metrics', summary: 'Nhập số liệu kênh hàng loạt', body: bulkChannelMetricsSchema, perm: MEDIA },
  { method: 'get', path: '/metrics/channels/summary', tag: 'Metrics', summary: 'Tổng hợp số liệu mọi kênh', query: channelMetricAggregateQuerySchema, perm: MEDIA },

  // ─── Ghi chú timeline ──────────────────────────────────────────────────────
  { method: 'get', path: '/notes', tag: 'Notes', summary: 'Ghi chú của một bài đăng / chiến dịch', query: listNotesQuerySchema, perm: MEDIA },
  { method: 'post', path: '/notes', tag: 'Notes', summary: 'Thêm ghi chú (hỗ trợ @mention)', body: createNoteSchema, perm: MEDIA, okStatus: 201 },
  { method: 'get', path: '/notes/mentionable', tag: 'Notes', summary: 'Danh sách người có thể @mention' },
  { method: 'put', path: '/notes/:id', tag: 'Notes', summary: 'Sửa ghi chú', body: updateNoteSchema, perm: MEDIA },
  { method: 'delete', path: '/notes/:id', tag: 'Notes', summary: 'Xoá ghi chú', perm: MEDIA },

  // ─── Báo cáo ───────────────────────────────────────────────────────────────
  { method: 'get', path: '/reports/overview', tag: 'Reports', summary: 'Tổng quan truyền thông', query: overviewQuerySchema, perm: MEDIA },
  { method: 'get', path: '/reports/tasks-by-due', tag: 'Reports', summary: 'Việc theo hạn', query: tasksByDueQuerySchema, perm: TASKS },
  { method: 'get', path: '/reports/leader-weekly', tag: 'Reports', summary: 'Báo cáo tuần cho leader', query: leaderWeeklyQuerySchema, perm: ['tasks.team'] },
  { method: 'get', path: '/reports/monthly-overview', tag: 'Reports', summary: 'Tổng quan tháng', query: monthlyOverviewQuerySchema, perm: MEDIA },

  // ─── KPI ───────────────────────────────────────────────────────────────────
  { method: 'get', path: '/kpis', tag: 'KPIs', summary: 'KPI theo tuần / tháng', query: listKpisQuerySchema, perm: KPI },
  { method: 'post', path: '/kpis', tag: 'KPIs', summary: 'Tạo KPI', body: createKpiSchema, perm: KPI, okStatus: 201 },
  { method: 'post', path: '/kpis/clone', tag: 'KPIs', summary: 'Sao chép KPI từ kỳ trước', body: cloneKpiSchema, perm: KPI },
  { method: 'put', path: '/kpis/:id', tag: 'KPIs', summary: 'Cập nhật KPI', body: updateKpiSchema, perm: KPI },
  { method: 'delete', path: '/kpis/:id', tag: 'KPIs', summary: 'Xoá KPI', description: 'Chủ KPI hoặc người quản lý KPI.', perm: KPI },
  { method: 'post', path: '/kpis/bulk-delete', tag: 'KPIs', summary: 'Xoá nhiều KPI', description: BULK_DELETE_NOTE, body: bulkIdsSchema, perm: KPI, okRef: 'BulkDeleteResult' },

  // ─── Cần hỗ trợ ────────────────────────────────────────────────────────────
  { method: 'get', path: '/support-requests', tag: 'Support Requests', summary: 'Danh sách yêu cầu hỗ trợ', perm: MEDIA },
  { method: 'post', path: '/support-requests', tag: 'Support Requests', summary: 'Tạo yêu cầu hỗ trợ', body: createSupportRequestSchema, perm: ['media.manage'], okStatus: 201 },
  { method: 'put', path: '/support-requests/:id', tag: 'Support Requests', summary: 'Cập nhật yêu cầu hỗ trợ', body: updateSupportRequestSchema, perm: ['media.manage'] },
  { method: 'delete', path: '/support-requests/:id', tag: 'Support Requests', summary: 'Xoá yêu cầu hỗ trợ', perm: ['media.manage'] },

  // ─── Công việc ─────────────────────────────────────────────────────────────
  { method: 'get', path: '/tasks/summary', tag: 'Tasks', summary: 'Đếm nhanh việc của tôi (cho badge)' },
  { method: 'get', path: '/tasks', tag: 'Tasks', summary: 'Danh sách việc', description: 'Việc là dữ liệu cá nhân: chỉ thấy việc mình tạo / được giao / phối hợp (quản lý tasks.team thấy cả team).', query: listTasksQuerySchema, perm: TASKS },
  { method: 'post', path: '/tasks', tag: 'Tasks', summary: 'Tạo việc / lịch hẹn', body: createTaskSchema, perm: TASKS, okStatus: 201 },
  { method: 'put', path: '/tasks/:id', tag: 'Tasks', summary: 'Cập nhật việc', body: updateTaskSchema, perm: TASKS },
  { method: 'delete', path: '/tasks/:id', tag: 'Tasks', summary: 'Xoá việc', description: 'Người tạo hoặc quản lý.', perm: TASKS },
  { method: 'get', path: '/tasks/share', tag: 'Tasks', summary: 'QR lịch công việc tuần của tôi', description: 'Trả `{ qr }` — ảnh PNG (có logo) dạng data URL; không trả link, file chỉ lấy được bằng cách quét. Mọi tài khoản đều có sẵn mã (DB tự sinh khi tạo user).', perm: TASKS },
  { method: 'get', path: '/team-reports', tag: 'Team reports', summary: 'Các mã QR báo cáo team đã tạo', description: 'Mới nhất trước. `qr` là ảnh PNG (có logo); mã đã thu hồi có `qr = null`.', perm: 'admin' },
  { method: 'get', path: '/team-reports/preview', tag: 'Team reports', summary: 'Xem trước số liệu kỳ báo cáo', description: 'Số việc / đã xong / trễ của từng thành viên, số KPI và chiến dịch trong kỳ.', query: previewTeamReportQuerySchema, perm: 'admin' },
  { method: 'post', path: '/team-reports', tag: 'Team reports', summary: 'Tạo mã QR báo cáo team', description: '`period=DAY`: đúng ngày `date`. `period=WEEK`: tuần (thứ Hai–Chủ nhật) chứa `date`.', body: createTeamReportSchema, perm: 'admin', okStatus: 201 },
  { method: 'delete', path: '/team-reports/:id', tag: 'Team reports', summary: 'Thu hồi mã QR báo cáo team', description: 'Link trong QR trả trang 404.', perm: 'admin' },
  { method: 'get', path: '/public/team-report/:token', tag: 'Team reports', summary: 'DOCX báo cáo team qua QR (công khai)', description: 'Đích của mã QR báo cáo team. Không cần đăng nhập; 60 lần / 10 phút / IP. Dữ liệu tính lúc quét.', public: true, ok: 'File .docx (inline)' },
  { method: 'get', path: '/users/task-share', tag: 'Users', summary: 'Danh sách người dùng kèm QR lịch công việc tuần', description: 'Mỗi phần tử: thông tin tài khoản + `qr` (PNG data URL, có logo). Tài khoản thiếu mã được cấp luôn.', perm: 'admin' },
  { method: 'get', path: '/users/:id/task-share', tag: 'Users', summary: 'Chi tiết người dùng: tài khoản, QR, việc trong tuần', description: '`week.tasks` là việc trong tuần (gồm việc phối hợp), `week.carried_over` là việc còn tồn từ trước — đúng dữ liệu của file DOCX.', query: taskShareDocxQuerySchema, perm: 'admin' },
  { method: 'post', path: '/users/:id/task-share', tag: 'Users', summary: 'Tạo lại mã QR cho một người dùng', description: 'QR cũ của người đó hết hiệu lực ngay.', perm: 'admin' },
  { method: 'post', path: '/tasks/share', tag: 'Tasks', summary: 'Tạo lại mã QR', description: 'Sinh mã bí mật mới. QR cũ hết hiệu lực ngay.', perm: TASKS },
  { method: 'get', path: '/public/task-week/:token', tag: 'Tasks', summary: 'DOCX lịch công việc tuần qua QR (công khai)', description: 'Đích của mã QR. Không cần đăng nhập; giới hạn 60 lần / 10 phút / IP. Chỉ gồm tên việc, thời gian, loại, trạng thái. Mã sai / đã tạo lại / tài khoản chưa duyệt → trang HTML 404.', public: true, ok: 'File .docx (inline)' },
  { method: 'post', path: '/tasks/bulk-delete', tag: 'Tasks', summary: 'Xoá nhiều việc', description: BULK_DELETE_NOTE, body: bulkIdsSchema, perm: TASKS, okRef: 'BulkDeleteResult' },

  // ─── Ảnh ghi chú cá nhân ───────────────────────────────────────────────────
  { method: 'post', path: '/note-images', tag: 'Assets', summary: 'Tải ảnh minh hoạ cho ghi chú cá nhân', upload: { field: 'file' }, perm: RESOURCES, okStatus: 201 },
  { method: 'delete', path: '/note-images', tag: 'Assets', summary: 'Xoá ảnh ghi chú cá nhân', body: z.object({ url: z.string().describe('URL ảnh đã tải lên') }), perm: RESOURCES },

  // ─── Thông báo ─────────────────────────────────────────────────────────────
  { method: 'get', path: '/notifications', tag: 'Notifications', summary: 'Thông báo của tôi' },
  { method: 'put', path: '/notifications/read-all', tag: 'Notifications', summary: 'Đánh dấu tất cả đã đọc' },
  { method: 'put', path: '/notifications/:id/read', tag: 'Notifications', summary: 'Đánh dấu một thông báo đã đọc' },

  // ─── Kho tài nguyên ────────────────────────────────────────────────────────
  { method: 'get', path: '/assets', tag: 'Assets', summary: 'Danh sách tài nguyên', query: listAssetsQueryDoc, perm: RESOURCES },
  { method: 'post', path: '/assets', tag: 'Assets', summary: 'Thêm tài nguyên (link Google Drive…)', body: createAssetSchema, perm: RESOURCES, okStatus: 201 },
  { method: 'post', path: '/assets/upload', tag: 'Assets', summary: 'Tải tệp lên kho (tối đa 10MB)', upload: { field: 'file', fields: { title: 'Tên tài liệu', description: 'Ghi chú', category: 'Danh mục', tags: 'Tag, phân tách bằng dấu phẩy', type: 'IMAGE | VIDEO | DOCUMENT | AUDIO (mặc định DOCUMENT)' } }, perm: RESOURCES, okStatus: 201 },
  { method: 'post', path: '/assets/bulk', tag: 'Assets', summary: 'Thêm nhiều tài nguyên', body: bulkCreateAssetsSchema, perm: RESOURCES, okStatus: 201 },
  { method: 'put', path: '/assets/:id', tag: 'Assets', summary: 'Cập nhật tài nguyên', body: updateAssetSchema, perm: RESOURCES },
  { method: 'delete', path: '/assets/:id', tag: 'Assets', summary: 'Xoá tài nguyên', perm: RESOURCES },
  { method: 'post', path: '/assets/bulk-delete', tag: 'Assets', summary: 'Xoá nhiều tài nguyên', description: 'Chỉ xoá tài nguyên của mình (quản lý: mọi tài nguyên). Trả về số lượng đã xoá.', body: bulkDeleteAssetsSchema, perm: RESOURCES },
  { method: 'post', path: '/assets/:id/usage', tag: 'Assets', summary: 'Ghi nhận lượt dùng tài nguyên', body: recordUsageSchema, perm: RESOURCES, okStatus: 201 },
];

// ══════════════════════════════════════════════════════════════════════════════

type JsonSchema = Record<string, unknown>;

/** Zod -> JSON Schema phía INPUT (cái client gửi lên), bỏ khoá $schema. */
const toSchema = (schema: ZodType): JsonSchema => {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as JsonSchema;
  delete json.$schema;
  return json;
};

const toOpenApiPath = (path: string) => path.replace(/:(\w+)/g, '{$1}');

const pathParams = (path: string) =>
  [...path.matchAll(/:(\w+)/g)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: { type: 'integer', minimum: 1 },
  }));

const queryParams = (schema: ZodType) => {
  const json = toSchema(schema);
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

const permText = (perm: RouteDoc['perm']) =>
  !perm ? 'Mọi tài khoản đã duyệt.'
  : perm === 'admin' ? 'Chỉ admin.'
  : `Cần một trong các quyền: ${perm.map((p) => `\`${p}\``).join(', ')} (admin luôn có).`;

const errorResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});

/** Sinh object `paths` của OpenAPI từ ROUTE_DOCS (đường dẫn tính từ server /api). */
export const buildApiPaths = () => {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const r of ROUTE_DOCS) {
    if (r.public) {
      paths[toOpenApiPath(r.path)] ??= {};
      paths[toOpenApiPath(r.path)][r.method] = {
        tags: [r.tag],
        summary: r.summary,
        description: r.description,
        security: [],
        parameters: pathParams(r.path),
        responses: { 200: { description: r.ok ?? 'Thành công' }, 404: { description: 'Mã không hợp lệ (trang HTML)' }, 429: errorResponse('Quá nhiều yêu cầu') },
      };
      continue;
    }
    const parameters = [...pathParams(r.path), ...(r.query ? queryParams(r.query) : [])];
    const okStatus = String(r.okStatus ?? 200);

    const operation: Record<string, unknown> = {
      tags: [r.tag],
      summary: r.summary,
      description: [r.description, `**Quyền:** ${permText(r.perm)}`].filter(Boolean).join('\n\n'),
      security: [{ bearerAuth: [] }],
      ...(parameters.length ? { parameters } : {}),
      responses: {
        [okStatus]: r.okRef
          ? { description: r.ok ?? 'Thành công', content: { 'application/json': { schema: { $ref: `#/components/schemas/${r.okRef}` } } } }
          : { description: r.ok ?? 'Thành công' },
        ...(r.body || r.query || r.upload ? { 400: errorResponse('Dữ liệu không hợp lệ') } : {}),
        401: errorResponse('Chưa đăng nhập / token hết hạn'),
        403: errorResponse('Không có quyền hoặc tài khoản chưa được duyệt'),
        ...(r.path.includes(':') ? { 404: errorResponse('Không tìm thấy') } : {}),
      },
    };

    if (r.body) {
      operation.requestBody = { required: true, content: { 'application/json': { schema: toSchema(r.body) } } };
    } else if (r.upload) {
      const fields = Object.fromEntries(
        Object.entries(r.upload.fields ?? {}).map(([k, d]) => [k, { type: 'string', description: d }])
      );
      operation.requestBody = {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: [r.upload.field],
              properties: { [r.upload.field]: { type: 'string', format: 'binary', description: 'Tệp, tối đa 10MB' }, ...fields },
            },
          },
        },
      };
    }

    const key = toOpenApiPath(r.path);
    paths[key] ??= {};
    paths[key][r.method] = operation;
  }

  return paths;
};

/** Schema phản hồi dùng chung cho các route trong ROUTE_DOCS. */
export const apiComponentSchemas = {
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
};

/**
 * So route thật trong router với ROUTE_DOCS. Trả về các route chưa được tài
 * liệu hoá (vd "POST /posts/:id/share") để cảnh báo khi khởi động.
 */
export const findUndocumentedRoutes = (router: Router): string[] => {
  const documented = new Set(ROUTE_DOCS.map((r) => `${r.method.toUpperCase()} ${r.path}`));
  const missing: string[] = [];
  for (const layer of router.stack as Array<{ route?: { path: string; methods: Record<string, boolean> } }>) {
    if (!layer.route) continue;
    for (const method of Object.keys(layer.route.methods)) {
      const key = `${method.toUpperCase()} ${layer.route.path}`;
      if (!documented.has(key)) missing.push(key);
    }
  }
  return missing;
};
