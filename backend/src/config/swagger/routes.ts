import { z } from 'zod';
import type { ApiSection } from './openapi';
import { loginSchema, registerSchema } from '../../schemas/auth';
import { changeRoleSchema, createUserSchema, resetPasswordSchema, updatePermissionsSchema, updateUserSchema } from '../../schemas/auth';
import { createTaskSchema, listTasksQuerySchema, updateTaskSchema } from '../../schemas/task';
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
  reviewPostSchema,
  setAssigneesSchema,
  updateCampaignSchema,
  updateChannelSchema,
  updateNoteSchema,
  updatePostChannelSchema,
  updatePostSchema,
} from '../../schemas/media';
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
} from '../../schemas/management';
import { channelDocumentListQuerySchema, saveChannelDocumentSchema, syncChannelDocumentSchema } from '../../schemas/channelDocument';
import { bulkCreateAssetsSchema, bulkDeleteAssetsSchema, createAssetSchema, recordUsageSchema, updateAssetSchema } from '../../schemas/asset';
import { bulkIdsSchema } from '../../schemas/common';
import { emailPreferencesSchema, pushSubscribeSchema, pushUnsubscribeSchema } from '../../schemas/notification';
import {
  createContactSchema,
  createCustomerSchema,
  listCustomersQuerySchema,
  updateContactSchema,
  updateCustomerSchema,
} from '../../schemas/customer';
import { createTeamReportSchema, previewTeamReportQuerySchema } from '../../schemas/teamReport';
import { listAuditLogsQuerySchema } from '../../schemas/audit';

/* ==========================================================================
   DANH MỤC API — đọc file này để biết hệ thống có những API nào.
   --------------------------------------------------------------------------
   Mỗi nhóm (section) = một mục trong Swagger UI. Mỗi route viết dạng
       'PHƯƠNG_THỨC /đường-dẫn': { summary, body?, query?, perm?, ... }
   với đường dẫn tính từ /api, cú pháp Express (':id').

   - body / query: truyền đúng schema Zod mà route dùng trong validate(),
     tài liệu sinh thẳng từ đó nên không lệch với validation.
   - perm: quyền cần có. Không ghi thì lấy `perm` của nhóm.
       'all'   = mọi tài khoản đã duyệt
       'admin' = chỉ admin
       'managers' = admin hoặc leader
       [...]   = cần một trong các quyền (admin luôn có)
   - auth: 'bearer' (mặc định) | 'cookie' (refresh token) | 'none' (công khai)
   - status: mã thành công (mặc định 200). returns: tên schema phản hồi trong
     RESPONSE_SCHEMAS (openapi.ts).

   Thêm route mới ở routes/api.ts hoặc routes/authRoute.ts thì khai báo thêm
   một dòng ở đây; ngoài production, server cảnh báo route nào bị quên.
   ========================================================================== */

// Bộ quyền dùng lại nhiều lần
const MEDIA = ['media.view', 'media.manage'];
const KPI = ['media.view', 'media.manage', 'media.kpi'];
const TASKS = ['tasks.view', 'tasks.team'];
const RESOURCES = ['resources.view', 'resources.manage'];
const CUSTOMERS = ['customers.view', 'customers.manage'];
const CUSTOMER_EDIT_NOTE = 'Chỉ người phụ trách khách hàng hoặc quản lý (admin, leader, customers.manage).';
// Chặn ở route bằng authorizeRoles(['admin', 'leader']) — không qua quyền chi tiết
const MANAGERS = 'managers' as const;

// ?format=docx trên link QR công khai: trả file Word thay vì trang web
const publicQrQuery = z.object({
  format: z.enum(['docx']).optional().describe('Bỏ trống: trang web. `docx`: tải file Word'),
});

const BULK_DELETE_NOTE =
  'Mỗi ID đi qua đúng kiểm tra quyền của API xoá đơn. ID không có quyền / không tồn tại được bỏ qua và trả về trong `failed`.';

// Query của GET /assets: controller đọc thẳng req.query, chưa có schema Zod.
const listAssetsQuery = z.object({
  type: z.enum(['IMAGE', 'VIDEO', 'DOCUMENT', 'AUDIO']).optional().describe('Mặc định DOCUMENT'),
  category: z.string().optional(),
  search: z.string().optional(),
  scope: z.enum(['mine', 'team']).optional().describe('mine = của tôi (mặc định), team = cả team'),
  page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).optional(),
});

export const API_SECTIONS: ApiSection[] = [
  // ─── Xác thực (routes/authRoute.ts, mount tại /api/auth) ────────────────────
  {
    tag: 'Authentication',
    description: 'Đăng ký, đăng nhập, làm mới phiên, đăng xuất, hồ sơ của tôi',
    auth: 'none',
    routes: {
      'POST /auth/register': {
        summary: 'Đăng ký tài khoản (chờ admin duyệt)',
        description: 'Luôn trả cùng một câu trả lời dù email đã tồn tại hay chưa (chống dò email).',
        body: registerSchema,
        status: 202,
        returns: 'Message',
        errors: { 429: 'Quá nhiều yêu cầu từ mạng này' },
      },
      'POST /auth/login': {
        summary: 'Đăng nhập',
        description: 'Trả access token (15 phút) và đặt cookie refresh token `lh_rt`.',
        body: loginSchema,
        returns: 'LoginResponse',
        errors: { 401: 'Sai email hoặc mật khẩu', 403: 'Tài khoản chưa được duyệt', 429: 'Quá nhiều lần đăng nhập sai' },
      },
      'POST /auth/refresh': {
        summary: 'Làm mới access token',
        description: 'Dùng cookie `lh_rt`; cookie được xoay vòng mỗi lần gọi.',
        auth: 'cookie',
        returns: 'RefreshResponse',
        errors: { 401: 'Phiên hết hạn', 403: 'Sai Origin / thiếu header X-Requested-With', 409: 'Tab khác vừa làm mới phiên — gọi lại' },
      },
      'POST /auth/logout': {
        summary: 'Đăng xuất (thu hồi phiên trên máy chủ)',
        auth: 'cookie',
        status: 204,
        ok: 'Đã đăng xuất',
        errors: { 403: 'Sai Origin / thiếu header X-Requested-With' },
      },
      'GET /auth/profile': { summary: 'Hồ sơ của tôi', auth: 'bearer', perm: 'all', returns: 'Profile' },
    },
  },

  // ─── Người dùng ────────────────────────────────────────────────────────────
  {
    tag: 'Users',
    description: 'Tài khoản và phân quyền',
    perm: 'all',
    routes: {
      'GET /users': { summary: 'Danh sách người dùng', description: 'Dùng cho chọn người, @mention.' },
      'GET /users/pending': { summary: 'Tài khoản chờ duyệt', perm: 'admin' },
      'POST /users': { summary: 'Tạo tài khoản', body: createUserSchema, perm: 'admin', status: 201 },
      'GET /users/:id': { summary: 'Chi tiết người dùng' },
      'PUT /users/:id': { summary: 'Cập nhật hồ sơ', description: 'Chính chủ sửa hồ sơ của mình; admin sửa được mọi tài khoản.', body: updateUserSchema },
      'POST /users/:id/avatar': { summary: 'Tải ảnh đại diện', upload: { field: 'avatar' } },
      'DELETE /users/:id': { summary: 'Xoá tài khoản', perm: 'admin' },
      'PATCH /users/:id/approve': { summary: 'Duyệt tài khoản', perm: 'admin' },
      'PATCH /users/:id/role': { summary: 'Đổi vai trò', body: changeRoleSchema, perm: 'admin' },
      'PATCH /users/:id/permissions': { summary: 'Đặt quyền chi tiết', body: updatePermissionsSchema, perm: 'admin' },
      'PATCH /users/:id/reset-password': {
        summary: 'Đổi / đặt lại mật khẩu',
        description: 'Chính chủ phải nhập mật khẩu cũ; admin đặt lại cho người khác. Mọi token cũ mất hiệu lực.',
        body: resetPasswordSchema,
      },
      'GET /permissions/groups': { summary: 'Danh sách nhóm quyền chi tiết' },
      'GET /auth/dashboard': { summary: 'Toàn bộ tài khoản (bản cũ của GET /users)', perm: 'admin' },
    },
  },

  // ─── Kênh ──────────────────────────────────────────────────────────────────
  {
    tag: 'Channels',
    description: 'Quản lý kênh truyền thông',
    perm: MEDIA,
    routes: {
      'GET /channels': { summary: 'Danh sách kênh', query: listChannelsQuerySchema },
      'POST /channels': { summary: 'Tạo kênh', body: createChannelSchema, status: 201 },
      'GET /channels/:id': { summary: 'Chi tiết kênh' },
      'PUT /channels/:id': { summary: 'Cập nhật kênh', body: updateChannelSchema },
      'DELETE /channels/:id': { summary: 'Xoá kênh' },
      'GET /social-sync/status': { summary: 'Trạng thái tự lấy số liệu Facebook / YouTube', description: 'Kênh đã gắn ID, tình trạng & hạn token từng Fanpage, kết quả lượt gần nhất. Không bao giờ trả token / khoá.' },
      'POST /social-sync/run': { summary: 'Lấy số liệu ngay (quản lý)', description: 'Chạy một lượt đồng bộ và trả kết quả từng kênh. 429 nếu vừa chạy xong chưa tới 1 phút; 400 nếu máy chủ chưa cấu hình khoá.' },
    },
  },

  // ─── Khách hàng ────────────────────────────────────────────────────────────
  {
    tag: 'Customers',
    description: 'Khách hàng: thông tin doanh nghiệp, người liên hệ, file đính kèm',
    perm: CUSTOMERS,
    routes: {
      'GET /customers': {
        summary: 'Danh sách khách hàng (phân trang)',
        description: '`search` tìm theo tên, MST, ngành nghề và tên / SĐT / email người liên hệ. Mỗi dòng kèm người liên hệ chính.',
        query: listCustomersQuerySchema,
      },
      'POST /customers': {
        summary: 'Tạo khách hàng',
        description: 'Có thể gửi kèm `contacts`. Không chọn người chính thì người đầu tiên là người chính. MST trùng trả 409.',
        body: createCustomerSchema,
        status: 201,
      },
      'GET /customers/:id': { summary: 'Chi tiết khách hàng', description: 'Kèm toàn bộ người liên hệ và file đính kèm.' },
      'PUT /customers/:id': { summary: 'Cập nhật khách hàng', description: CUSTOMER_EDIT_NOTE, body: updateCustomerSchema },
      'DELETE /customers/:id': { summary: 'Xoá khách hàng', description: `${CUSTOMER_EDIT_NOTE} Người liên hệ và file xoá theo.` },
      'POST /customers/bulk-delete': { summary: 'Xoá nhiều khách hàng', description: BULK_DELETE_NOTE, body: bulkIdsSchema, returns: 'BulkDeleteResult' },
      'POST /customers/:id/contacts': {
        summary: 'Thêm người liên hệ',
        description: `${CUSTOMER_EDIT_NOTE} Người đầu tiên tự thành người liên hệ chính.`,
        body: createContactSchema,
        status: 201,
      },
      'PUT /customers/:id/contacts/:contactId': {
        summary: 'Sửa người liên hệ',
        description: 'Đặt `is_primary: true` thì người chính cũ bị bỏ chọn.',
        body: updateContactSchema,
      },
      'DELETE /customers/:id/contacts/:contactId': { summary: 'Xoá người liên hệ', description: 'Xoá người chính thì người còn lại lâu nhất thành người chính.' },
      'POST /customers/:id/documents': { summary: 'Tải file đính kèm', description: 'Tối đa 10MB; Office, PDF, ảnh, zip.', upload: { field: 'file' }, status: 201 },
      'DELETE /customers/:id/documents/:documentId': { summary: 'Xoá file đính kèm' },
    },
  },

  // ─── Chiến dịch ────────────────────────────────────────────────────────────
  {
    tag: 'Campaigns',
    description: 'Quản lý chiến dịch',
    perm: MEDIA,
    routes: {
      'GET /campaigns': { summary: 'Danh sách chiến dịch (phân trang)', query: listCampaignsQuerySchema },
      'POST /campaigns': { summary: 'Tạo chiến dịch', body: createCampaignSchema, status: 201 },
      'GET /campaigns/:id': { summary: 'Chi tiết chiến dịch' },
      'PUT /campaigns/:id': { summary: 'Cập nhật chiến dịch', description: 'Chỉ chủ chiến dịch hoặc quản lý.', body: updateCampaignSchema },
      'DELETE /campaigns/:id': { summary: 'Xoá chiến dịch', description: 'Bài đăng và việc được giữ lại, chỉ bỏ liên kết.', status: 204, ok: 'Đã xoá' },
      'POST /campaigns/bulk-delete': { summary: 'Xoá nhiều chiến dịch', description: BULK_DELETE_NOTE, body: bulkIdsSchema, returns: 'BulkDeleteResult' },
      'GET /campaigns/:id/plan-shares': {
        summary: 'Các mã QR kế hoạch của chiến dịch',
        description: 'Mới nhất trước. `qr` là ảnh PNG (có logo); mã đã thu hồi có `qr = null`.',
        perm: MANAGERS,
      },
      'POST /campaigns/:id/plan-shares': { summary: 'Tạo mã QR kế hoạch chiến dịch', perm: MANAGERS, status: 201 },
      'DELETE /campaign-plan-shares/:id': { summary: 'Thu hồi mã QR kế hoạch', description: 'Link trong QR trả trang 404.', perm: MANAGERS },
      'GET /public/campaign-plan/:token': {
        summary: 'Trang kế hoạch chiến dịch qua QR (công khai)',
        description: 'Đích của mã QR. Không cần đăng nhập; 60 lần / 10 phút / IP. Không có ngân sách. Dữ liệu tính lúc quét.',
        auth: 'none',
        query: publicQrQuery,
        ok: 'Trang HTML, hoặc file .docx khi `format=docx`',
        errors: { 404: 'Mã không hợp lệ hoặc đã thu hồi (trang HTML)', 429: 'Quá nhiều yêu cầu' },
      },
    },
  },

  // ─── Bài đăng ──────────────────────────────────────────────────────────────
  {
    tag: 'Posts',
    description: 'Bài đăng (bài viết, video, reel, ảnh, story, article), người thực hiện, tệp đính kèm',
    perm: MEDIA,
    routes: {
      'GET /posts': { summary: 'Danh sách bài đăng (phân trang, lọc)', query: listPostsQuerySchema },
      'POST /posts': { summary: 'Tạo bài đăng', body: createPostSchema, status: 201 },
      'GET /posts/:id': { summary: 'Chi tiết bài đăng' },
      'PUT /posts/:id': { summary: 'Cập nhật bài đăng', description: 'Chủ bài, người thực hiện hoặc quản lý.', body: updatePostSchema },
      'DELETE /posts/:id': { summary: 'Xoá bài đăng', description: 'Chủ bài hoặc quản lý (người thực hiện không xoá được). Xoá kèm tệp đính kèm.' },
      'POST /posts/bulk-delete': { summary: 'Xoá nhiều bài đăng', description: BULK_DELETE_NOTE, body: bulkIdsSchema, returns: 'BulkDeleteResult' },
      'PUT /posts/:id/assignees': { summary: 'Đặt danh sách người thực hiện', body: setAssigneesSchema },
      'POST /posts/:id/review': {
        summary: 'Duyệt hoặc trả lại bài đang Chờ duyệt',
        description: 'Chỉ người duyệt (admin, leader, quyền media.manage). Duyệt → APPROVED; trả lại → PRODUCING, bắt buộc có góp ý. Ghi ghi chú vào timeline và báo người phụ trách/người thực hiện. Bài không còn Chờ duyệt → 409.',
        body: reviewPostSchema,
      },
      'PUT /posts/:id/channels/:channelId': { summary: 'Cập nhật bài trên một kênh (link, ngày đăng)', body: updatePostChannelSchema },
      'PATCH /posts/:id/channels/:channelId': { summary: 'Cập nhật một phần bài trên một kênh', body: updatePostChannelSchema },
      'POST /posts/:id/documents': { summary: 'Tải tệp đính kèm', upload: { field: 'file' }, status: 201 },
      'DELETE /posts/:id/documents/:documentId': { summary: 'Xoá tệp đính kèm' },
      'GET /tags': { summary: 'Danh sách tag bài đăng' },
    },
  },

  // ─── Số liệu ───────────────────────────────────────────────────────────────
  {
    tag: 'Metrics',
    description: 'Nhập và xem số liệu (views, reach, impressions, tương tác…)',
    perm: MEDIA,
    routes: {
      'GET /posts/:id/metrics': { summary: 'Số liệu của một bài đăng', query: metricRangeQuerySchema },
      'GET /channels/:id/metrics': { summary: 'Số liệu theo ngày của một kênh', query: metricRangeQuerySchema },
      'GET /channels/:id/metrics/aggregate': { summary: 'Tổng hợp số liệu của một kênh', query: channelMetricAggregateQuerySchema },
      'GET /metrics/channels/summary': { summary: 'Tổng hợp số liệu mọi kênh', query: channelMetricAggregateQuerySchema },
      'GET /channel-documents': { summary: 'Sổ bài đăng: tóm tắt văn bản các kênh trong một tháng', query: channelDocumentListQuerySchema },
      'GET /channels/:id/documents/:year/:month': { summary: 'Sổ bài đăng: văn bản của một kênh trong một tháng' },
      'PUT /channels/:id/documents/:year/:month': { summary: 'Sổ bài đăng: lưu văn bản (409 nếu người khác đã lưu bản mới hơn)', body: saveChannelDocumentSchema },
      'POST /channels/:id/documents/:year/:month/sync': { summary: 'Sổ bài đăng: đồng bộ các bài nhận ra sang Bài đăng (khớp theo link)', body: syncChannelDocumentSchema },
      'POST /metrics/posts': { summary: 'Nhập số liệu cho một bài', body: createPostMetricSchema, status: 201 },
      'POST /metrics/posts/bulk': { summary: 'Nhập số liệu nhiều bài', body: bulkPostMetricsSchema },
      'DELETE /metrics/posts/:metricId': { summary: 'Xoá một dòng số liệu bài' },
      'POST /metrics/channels': { summary: 'Nhập số liệu kênh theo ngày (ghi đè nếu đã có)', body: createChannelMetricSchema },
      'POST /metrics/channels/bulk': { summary: 'Nhập số liệu kênh hàng loạt', body: bulkChannelMetricsSchema },
    },
  },

  // ─── Ghi chú timeline ──────────────────────────────────────────────────────
  {
    tag: 'Notes',
    description: 'Ghi chú timeline gắn với bài đăng / chiến dịch',
    perm: MEDIA,
    routes: {
      'GET /notes': { summary: 'Ghi chú của một bài đăng / chiến dịch', query: listNotesQuerySchema },
      'POST /notes': { summary: 'Thêm ghi chú', body: createNoteSchema, status: 201 },
      'PUT /notes/:id': { summary: 'Sửa ghi chú', body: updateNoteSchema },
      'DELETE /notes/:id': { summary: 'Xoá ghi chú' },
    },
  },

  // ─── Báo cáo ───────────────────────────────────────────────────────────────
  {
    tag: 'Reports',
    description: 'Tổng quan truyền thông, việc theo hạn, báo cáo tuần, tổng quan tháng',
    perm: MEDIA,
    routes: {
      'GET /reports/overview': { summary: 'Tổng quan truyền thông', query: overviewQuerySchema },
      'GET /reports/tasks-by-due': { summary: 'Việc theo hạn', query: tasksByDueQuerySchema, perm: TASKS },
      'GET /reports/leader-weekly': { summary: 'Báo cáo tuần cho leader', query: leaderWeeklyQuerySchema, perm: ['tasks.team'] },
      'GET /reports/monthly-overview': { summary: 'Tổng quan tháng', query: monthlyOverviewQuerySchema },
    },
  },

  // ─── KPI ───────────────────────────────────────────────────────────────────
  {
    tag: 'KPIs',
    description: 'KPI tuần / tháng',
    perm: KPI,
    routes: {
      'GET /kpis': { summary: 'KPI theo tuần / tháng', query: listKpisQuerySchema },
      'POST /kpis': { summary: 'Tạo KPI', body: createKpiSchema, status: 201 },
      'POST /kpis/clone': { summary: 'Sao chép KPI từ kỳ trước', body: cloneKpiSchema },
      'PUT /kpis/:id': { summary: 'Cập nhật KPI', body: updateKpiSchema },
      'DELETE /kpis/:id': { summary: 'Xoá KPI', description: 'Chủ KPI hoặc người quản lý KPI.' },
      'POST /kpis/bulk-delete': { summary: 'Xoá nhiều KPI', description: BULK_DELETE_NOTE, body: bulkIdsSchema, returns: 'BulkDeleteResult' },
    },
  },

  // ─── Cần hỗ trợ ────────────────────────────────────────────────────────────
  {
    tag: 'Support Requests',
    description: 'Yêu cầu hỗ trợ nội bộ',
    perm: ['media.manage'],
    routes: {
      'GET /support-requests': { summary: 'Danh sách yêu cầu hỗ trợ', perm: MEDIA },
      'POST /support-requests': { summary: 'Tạo yêu cầu hỗ trợ', body: createSupportRequestSchema, status: 201 },
      'PUT /support-requests/:id': { summary: 'Cập nhật yêu cầu hỗ trợ', body: updateSupportRequestSchema },
      'DELETE /support-requests/:id': { summary: 'Xoá yêu cầu hỗ trợ' },
    },
  },

  // ─── Công việc ─────────────────────────────────────────────────────────────
  {
    tag: 'Tasks',
    description: 'Công việc & lịch hẹn — chỉ thấy việc mình tạo / được giao / phối hợp (quyền tasks.team thấy cả team)',
    perm: TASKS,
    routes: {
      'GET /tasks/summary': { summary: 'Đếm nhanh việc của tôi (cho badge)', perm: 'all' },
      'GET /tasks': { summary: 'Danh sách việc', query: listTasksQuerySchema },
      'POST /tasks': { summary: 'Tạo việc / lịch hẹn', body: createTaskSchema, status: 201 },
      'PUT /tasks/:id': { summary: 'Cập nhật việc', body: updateTaskSchema },
      'DELETE /tasks/:id': { summary: 'Xoá việc', description: 'Người tạo hoặc quản lý.' },
      'POST /tasks/bulk-delete': { summary: 'Xoá nhiều việc', description: BULK_DELETE_NOTE, body: bulkIdsSchema, returns: 'BulkDeleteResult' },
    },
  },

  // ─── Báo cáo team qua QR ───────────────────────────────────────────────────
  {
    tag: 'Team reports',
    description: 'Mã QR báo cáo team (admin tạo; quét ra trang web, kèm file Word)',
    perm: 'admin',
    routes: {
      'GET /team-reports': { summary: 'Các mã QR đã tạo', description: 'Mới nhất trước. `qr` là ảnh PNG (có logo); mã đã thu hồi có `qr = null`.' },
      'GET /team-reports/preview': {
        summary: 'Xem trước số liệu kỳ báo cáo',
        description: 'Số việc / đã xong / trễ của từng thành viên, số KPI và chiến dịch trong kỳ.',
        query: previewTeamReportQuerySchema,
      },
      'POST /team-reports': {
        summary: 'Tạo mã QR',
        description: '`period=DAY`: đúng ngày `date`. `period=WEEK`: tuần (thứ Hai–Chủ nhật) chứa `date`.',
        body: createTeamReportSchema,
        status: 201,
      },
      'DELETE /team-reports/:id': { summary: 'Thu hồi mã QR', description: 'Link trong QR trả trang 404.' },
      'GET /public/team-report/:token': {
        summary: 'Trang báo cáo team qua QR (công khai)',
        description: 'Đích của mã QR. Không cần đăng nhập; 60 lần / 10 phút / IP. Dữ liệu tính lúc quét.',
        auth: 'none',
        query: publicQrQuery,
        ok: 'Trang HTML, hoặc file .docx khi `format=docx`',
        errors: { 404: 'Mã không hợp lệ hoặc đã thu hồi (trang HTML)', 429: 'Quá nhiều yêu cầu' },
      },
    },
  },

  // ─── Kho tài nguyên ────────────────────────────────────────────────────────
  {
    tag: 'Assets',
    description: 'Kho tài nguyên (ảnh, video, tài liệu, audio) và ảnh của ghi chú cá nhân',
    perm: RESOURCES,
    routes: {
      'GET /assets': { summary: 'Danh sách tài nguyên', query: listAssetsQuery },
      'POST /assets': { summary: 'Thêm tài nguyên (link Google Drive…)', body: createAssetSchema, status: 201 },
      'POST /assets/upload': {
        summary: 'Tải tệp lên kho (tối đa 10MB)',
        upload: {
          field: 'file',
          fields: {
            title: 'Tên tài liệu',
            description: 'Ghi chú',
            category: 'Danh mục',
            tags: 'Tag, phân tách bằng dấu phẩy',
            type: 'IMAGE | VIDEO | DOCUMENT | AUDIO (mặc định DOCUMENT)',
          },
        },
        status: 201,
      },
      'POST /assets/bulk': { summary: 'Thêm nhiều tài nguyên', body: bulkCreateAssetsSchema, status: 201 },
      'PUT /assets/:id': { summary: 'Cập nhật tài nguyên', body: updateAssetSchema },
      'DELETE /assets/:id': { summary: 'Xoá tài nguyên' },
      'POST /assets/bulk-delete': {
        summary: 'Xoá nhiều tài nguyên',
        description: 'Chỉ xoá tài nguyên của mình (quản lý: mọi tài nguyên). Trả về số lượng đã xoá.',
        body: bulkDeleteAssetsSchema,
      },
      'POST /assets/:id/usage': { summary: 'Ghi nhận lượt dùng tài nguyên', body: recordUsageSchema, status: 201 },
      'POST /note-images': { summary: 'Tải ảnh minh hoạ cho ghi chú cá nhân', upload: { field: 'file' }, status: 201 },
      'DELETE /note-images': { summary: 'Xoá ảnh ghi chú cá nhân', body: z.object({ url: z.string().describe('URL ảnh đã tải lên') }) },
    },
  },

  // ─── Nhật ký hoạt động ─────────────────────────────────────────────────────
  {
    tag: 'Audit logs',
    description: 'Ai sửa/xoá gì, lúc nào (ghi tự động qua Prisma extension, giữ 365 ngày)',
    perm: 'managers',
    routes: {
      'GET /audit-logs': {
        summary: 'Nhật ký hoạt động (phân trang theo con trỏ)',
        description: 'Admin, leader và Ban lãnh đạo xem được.',
        query: listAuditLogsQuerySchema,
      },
    },
  },

  // ─── Thông báo ─────────────────────────────────────────────────────────────
  {
    tag: 'Notifications',
    description: 'Thông báo (đẩy realtime qua Socket.io, lưu ở PostgreSQL)',
    perm: 'all',
    routes: {
      'GET /notifications': { summary: 'Thông báo của tôi' },
      'PUT /notifications/read-all': { summary: 'Đánh dấu tất cả đã đọc' },
      'GET /notifications/email-preferences': { summary: 'Tuỳ chọn nhận email của tôi' },
      'PUT /notifications/email-preferences': { summary: 'Lưu các loại email muốn tắt', body: emailPreferencesSchema },
      'PUT /notifications/:id/read': { summary: 'Đánh dấu một thông báo đã đọc' },
      'GET /push/public-key': { summary: 'Khoá công khai VAPID để trình duyệt đăng ký thông báo đẩy', description: 'enabled = false khi server chưa cấu hình VAPID.' },
      'POST /push/subscribe': {
        summary: 'Bật thông báo đẩy cho thiết bị này',
        description: 'endpoint chỉ nhận HTTPS tới push service chính thức (Google, Mozilla, Apple, Microsoft) — chặn SSRF.',
        body: pushSubscribeSchema,
        status: 201,
      },
      'POST /push/unsubscribe': { summary: 'Tắt thông báo đẩy cho thiết bị này', body: pushUnsubscribeSchema },
      'POST /push/test': { summary: 'Gửi thử một thông báo đẩy tới các thiết bị của tôi' },
    },
  },
];
