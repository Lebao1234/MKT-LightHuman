import { Router } from 'express';
import * as notificationController from '../controllers/NotificationController';
import * as pushController from '../controllers/PushController';
import * as noteImageController from '../controllers/NoteImageController';
import * as userController from '../controllers/UserController';
import * as taskController from '../controllers/TaskController';
import * as teamReportController from '../controllers/TeamReportController';
import * as auditLogController from '../controllers/AuditLogController';
import { createTeamReportSchema, previewTeamReportQuerySchema } from '../schemas/teamReport';
import * as assetController from '../controllers/AssetController';
import * as channelController from '../controllers/ChannelController';
import * as channelDocumentController from '../controllers/ChannelDocumentController';
import { channelDocumentListQuerySchema, saveChannelDocumentSchema, syncChannelDocumentSchema } from '../schemas/channelDocument';
import { emailPreferencesSchema, pushSubscribeSchema, pushUnsubscribeSchema } from '../schemas/notification';
import { listAuditLogsQuerySchema } from '../schemas/audit';
import * as campaignController from '../controllers/CampaignController';
import * as campaignPlanShareController from '../controllers/CampaignPlanShareController';
import * as postController from '../controllers/PostController';
import * as metricController from '../controllers/MetricController';
import * as socialSyncController from '../controllers/SocialSyncController';
import * as noteController from '../controllers/NoteController';
import * as reportController from '../controllers/ReportController';
import * as kpiController from '../controllers/KpiController';
import * as supportRequestController from '../controllers/SupportRequestController';
import * as customerController from '../controllers/CustomerController';
import { asyncHandler as h } from '../helpers/http';
import { authenticateToken, authorizeRoles, approvedUser, auditContext, readOnlyViewer, requirePermission } from '../middlewares/auth';
import { validate } from '../middlewares/validate';
import { upload } from '../middlewares/upload';
import {
  createTaskSchema,
  updateTaskSchema,
  listTasksQuerySchema,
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
  reviewPostSchema,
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
import {
  createContactSchema,
  createCustomerSchema,
  listCustomersQuerySchema,
  updateContactSchema,
  updateCustomerSchema,
} from '../schemas/customer';

const router = Router();

// ─── CỔNG CHẶN CHUNG ──────────────────────────────────────────────────────────
// Mọi route dưới /api đều phải có token hợp lệ VÀ tài khoản đã được duyệt.
// Đặt ở cấp router để không thể quên gắn cho một route mới nào.
router.use(authenticateToken, approvedUser);
// Ban lãnh đạo chỉ xem (chặn ghi) + ngữ cảnh nhật ký hoạt động cho request ghi
router.use(readOnlyViewer, auditContext);


// --- USERS ROUTERS (Admin/Manager) ---
// Note: GET /users and GET /users/:id and PUT /users/:id are accessed by normal users too
router.get('/users', userController.getUsers);
router.get('/users/pending', authorizeRoles(['admin']), userController.getPendingUsers);
router.post('/users', authorizeRoles(['admin']), validate({ body: createUserSchema }), userController.createUser);
// QR báo cáo công việc team theo ngày / tuần — chỉ admin
// Nhật ký hoạt động: admin, trưởng nhóm, Ban lãnh đạo (chỉ đọc)
router.get('/audit-logs', authorizeRoles(['admin', 'leader', 'viewer']), validate({ query: listAuditLogsQuerySchema }), h(auditLogController.list));

router.get('/team-reports', authorizeRoles(['admin']), h(teamReportController.list));
router.get('/team-reports/preview', authorizeRoles(['admin']), validate({ query: previewTeamReportQuerySchema }), h(teamReportController.preview));
router.post('/team-reports', authorizeRoles(['admin']), validate({ body: createTeamReportSchema }), h(teamReportController.create));
router.delete('/team-reports/:id', authorizeRoles(['admin']), h(teamReportController.revoke));
router.get('/users/:id', userController.getUserById);
router.put('/users/:id', validate({ body: updateUserSchema }), userController.updateUser);
router.post('/users/:id/avatar', upload.single('avatar'), userController.uploadAvatar);
router.delete('/users/:id', authorizeRoles(['admin']), userController.deleteUser);

// Shortcut routes cho thao tác quản trị User (Dùng PATCH vì cập nhật một phần dữ liệu)
router.patch('/users/:id/approve', authorizeRoles(['admin']), userController.approveUser);
router.patch('/users/:id/role', authorizeRoles(['admin']), validate({ body: changeRoleSchema }), userController.changeRole);
router.patch('/users/:id/permissions', authorizeRoles(['admin']), validate({ body: updatePermissionsSchema }), userController.updatePermissions);
router.patch('/users/:id/reset-password', validate({ body: resetPasswordSchema }), userController.resetPassword); // Đường đổi mật khẩu DUY NHẤT; kiểm tra quyền nằm trong controller
router.get('/permissions/groups', userController.getPermissionGroups);

// ─── TRUYỀN THÔNG ─────────────────────────────────────────────────────────────
// Xem: mọi tài khoản đã duyệt. Sửa / xoá: kiểm tra trong controller qua
// helpers/permissions (owner, người thực hiện, admin).
// Các handler này ném lỗi thay vì tự trả 500; `h()` chuyển lỗi về handler tập trung.

// Kênh
router.get('/channels', requirePermission('media.view', 'media.manage'), validate({ query: listChannelsQuerySchema }), h(channelController.list));
router.post('/channels', requirePermission('media.view', 'media.manage'), validate({ body: createChannelSchema }), h(channelController.create));
router.get('/channels/:id', requirePermission('media.view', 'media.manage'), h(channelController.getById));
router.put('/channels/:id', requirePermission('media.view', 'media.manage'), validate({ body: updateChannelSchema }), h(channelController.update));
router.delete('/channels/:id', requirePermission('media.view', 'media.manage'), h(channelController.remove));
router.get('/channels/:id/metrics', requirePermission('media.view', 'media.manage'), validate({ query: metricRangeQuerySchema }), h(metricController.listChannelMetrics));
router.get('/channels/:id/metrics/aggregate', requirePermission('media.view', 'media.manage'), validate({ query: channelMetricAggregateQuerySchema }), h(metricController.aggregateChannelMetrics));
// Tự lấy số liệu Facebook / YouTube: xem trạng thái (ai xem được Truyền thông) · chạy ngay (quản lý, kiểm trong controller)
router.get('/social-sync/status', requirePermission('media.view', 'media.manage'), h(socialSyncController.status));
router.post('/social-sync/run', requirePermission('media.view', 'media.manage'), h(socialSyncController.run));
// Sổ bài đăng (văn bản theo kênh × tháng) và đồng bộ sang bài đăng
router.get('/channel-documents', requirePermission('media.view', 'media.manage'), validate({ query: channelDocumentListQuerySchema }), h(channelDocumentController.list));
router.get('/channels/:id/documents/:year/:month', requirePermission('media.view', 'media.manage'), h(channelDocumentController.get));
router.put('/channels/:id/documents/:year/:month', requirePermission('media.view', 'media.manage'), validate({ body: saveChannelDocumentSchema }), h(channelDocumentController.save));
router.post('/channels/:id/documents/:year/:month/sync', requirePermission('media.view', 'media.manage'), validate({ body: syncChannelDocumentSchema }), h(channelDocumentController.sync));

// Chiến dịch
router.get('/campaigns', requirePermission('media.view', 'media.manage'), validate({ query: listCampaignsQuerySchema }), h(campaignController.list));
router.post('/campaigns', requirePermission('media.view', 'media.manage'), validate({ body: createCampaignSchema }), h(campaignController.create));
router.get('/campaigns/:id', requirePermission('media.view', 'media.manage'), h(campaignController.getById));
router.put('/campaigns/:id', requirePermission('media.view', 'media.manage'), validate({ body: updateCampaignSchema }), h(campaignController.update));
router.delete('/campaigns/:id', requirePermission('media.view', 'media.manage'), h(campaignController.remove));
router.post('/campaigns/bulk-delete', requirePermission('media.view', 'media.manage'), validate({ body: bulkIdsSchema }), h(campaignController.bulkRemove));
// Mã QR kế hoạch chiến dịch (link công khai) — chỉ admin / leader
router.get('/campaigns/:id/plan-shares', authorizeRoles(['admin', 'leader']), h(campaignPlanShareController.list));
router.post('/campaigns/:id/plan-shares', authorizeRoles(['admin', 'leader']), h(campaignPlanShareController.create));
router.delete('/campaign-plan-shares/:id', authorizeRoles(['admin', 'leader']), h(campaignPlanShareController.revoke));

// Bài đăng (bài viết, video, reel, ảnh — phân biệt bằng `type`)
router.get('/posts', requirePermission('media.view', 'media.manage'), validate({ query: listPostsQuerySchema }), h(postController.list));
router.post('/posts', requirePermission('media.view', 'media.manage'), validate({ body: createPostSchema }), h(postController.create));
router.get('/posts/:id', requirePermission('media.view', 'media.manage'), h(postController.getById));
router.put('/posts/:id', requirePermission('media.view', 'media.manage'), validate({ body: updatePostSchema }), h(postController.update));
router.delete('/posts/:id', requirePermission('media.view', 'media.manage'), h(postController.remove));
router.post('/posts/bulk-delete', requirePermission('media.view', 'media.manage'), validate({ body: bulkIdsSchema }), h(postController.bulkRemove));
router.post('/posts/:id/review', requirePermission('media.view', 'media.manage'), validate({ body: reviewPostSchema }), h(postController.review));
router.put('/posts/:id/assignees', requirePermission('media.view', 'media.manage'), validate({ body: setAssigneesSchema }), h(postController.setAssignees));
router.put('/posts/:id/channels/:channelId', requirePermission('media.view', 'media.manage'), validate({ body: updatePostChannelSchema }), h(postController.updatePostChannel));
router.patch('/posts/:id/channels/:channelId', requirePermission('media.view', 'media.manage'), validate({ body: updatePostChannelSchema }), h(postController.updatePostChannel));
router.get('/posts/:id/metrics', requirePermission('media.view', 'media.manage'), validate({ query: metricRangeQuerySchema }), h(metricController.listPostMetrics));
router.post('/posts/:id/documents', requirePermission('media.view', 'media.manage'), upload.single('file'), h(postController.uploadDocument));
router.delete('/posts/:id/documents/:documentId', requirePermission('media.view', 'media.manage'), h(postController.deleteDocument));
router.get('/tags', requirePermission('media.view', 'media.manage'), h(postController.listTags));

// Số liệu (nhập tay + import CSV)
router.post('/metrics/posts', requirePermission('media.view', 'media.manage'), validate({ body: createPostMetricSchema }), h(metricController.createPostMetric));
router.post('/metrics/posts/bulk', requirePermission('media.view', 'media.manage'), validate({ body: bulkPostMetricsSchema }), h(metricController.bulkPostMetrics));
router.delete('/metrics/posts/:metricId', requirePermission('media.view', 'media.manage'), h(metricController.deletePostMetric));
router.post('/metrics/channels', requirePermission('media.view', 'media.manage'), validate({ body: createChannelMetricSchema }), h(metricController.createChannelMetric));
router.post('/metrics/channels/bulk', requirePermission('media.view', 'media.manage'), validate({ body: bulkChannelMetricsSchema }), h(metricController.bulkChannelMetrics));
router.get('/metrics/channels/summary', requirePermission('media.view', 'media.manage'), validate({ query: channelMetricAggregateQuerySchema }), h(metricController.summaryAllChannels));

// Ghi chú timeline (gắn với bài đăng HOẶC chiến dịch)
router.get('/notes', requirePermission('media.view', 'media.manage'), validate({ query: listNotesQuerySchema }), h(noteController.list));
router.post('/notes', requirePermission('media.view', 'media.manage'), validate({ body: createNoteSchema }), h(noteController.create));
router.put('/notes/:id', requirePermission('media.view', 'media.manage'), validate({ body: updateNoteSchema }), h(noteController.update));
router.delete('/notes/:id', requirePermission('media.view', 'media.manage'), h(noteController.remove));

// Dashboard & Báo cáo
router.get('/reports/overview', requirePermission('media.view', 'media.manage'), validate({ query: overviewQuerySchema }), h(reportController.overview));
router.get('/reports/tasks-by-due', requirePermission('tasks.view', 'tasks.team'), validate({ query: tasksByDueQuerySchema }), h(reportController.tasksByDue));
router.get('/reports/leader-weekly', requirePermission('tasks.team'), validate({ query: leaderWeeklyQuerySchema }), h(reportController.leaderWeekly));
router.get('/reports/monthly-overview', requirePermission('media.view', 'media.manage'), validate({ query: monthlyOverviewQuerySchema }), h(reportController.monthlyOverview));

// ─── KPI TUẦN / THÁNG, TRANG QUẢN TRỊ, CẦN HỖ TRỢ ──────────────────────────
router.get('/kpis', requirePermission('media.view', 'media.manage', 'media.kpi'), validate({ query: listKpisQuerySchema }), h(kpiController.list));
router.post('/kpis', requirePermission('media.view', 'media.manage', 'media.kpi'), validate({ body: createKpiSchema }), h(kpiController.create));
router.post('/kpis/clone', requirePermission('media.view', 'media.manage', 'media.kpi'), validate({ body: cloneKpiSchema }), h(kpiController.cloneFromPrevious));
router.put('/kpis/:id', requirePermission('media.view', 'media.manage', 'media.kpi'), validate({ body: updateKpiSchema }), h(kpiController.update));
router.delete('/kpis/:id', requirePermission('media.view', 'media.manage', 'media.kpi'), h(kpiController.remove));
router.post('/kpis/bulk-delete', requirePermission('media.view', 'media.manage', 'media.kpi'), validate({ body: bulkIdsSchema }), h(kpiController.bulkRemove));

router.get('/support-requests', requirePermission('media.view', 'media.manage'), h(supportRequestController.list));
router.post('/support-requests', requirePermission('media.manage'), validate({ body: createSupportRequestSchema }), h(supportRequestController.create));
router.put('/support-requests/:id', requirePermission('media.manage'), validate({ body: updateSupportRequestSchema }), h(supportRequestController.update));
router.delete('/support-requests/:id', requirePermission('media.manage'), h(supportRequestController.remove));

// ─── KHÁCH HÀNG ───────────────────────────────────────────────────────────────
// Xem & thêm: customers.view. Sửa / xoá (cả người liên hệ, file) kiểm tra trong
// controller: người phụ trách hoặc quản lý (admin, leader, customers.manage).
const CUSTOMERS = requirePermission('customers.view', 'customers.manage');
router.get('/customers', CUSTOMERS, validate({ query: listCustomersQuerySchema }), h(customerController.list));
router.post('/customers', CUSTOMERS, validate({ body: createCustomerSchema }), h(customerController.create));
router.post('/customers/bulk-delete', CUSTOMERS, validate({ body: bulkIdsSchema }), h(customerController.bulkRemove));
router.get('/customers/:id', CUSTOMERS, h(customerController.getById));
router.put('/customers/:id', CUSTOMERS, validate({ body: updateCustomerSchema }), h(customerController.update));
router.delete('/customers/:id', CUSTOMERS, h(customerController.remove));
router.post('/customers/:id/contacts', CUSTOMERS, validate({ body: createContactSchema }), h(customerController.addContact));
router.put('/customers/:id/contacts/:contactId', CUSTOMERS, validate({ body: updateContactSchema }), h(customerController.updateContact));
router.delete('/customers/:id/contacts/:contactId', CUSTOMERS, h(customerController.removeContact));
router.post('/customers/:id/documents', CUSTOMERS, upload.single('file'), h(customerController.uploadDocument));
router.delete('/customers/:id/documents/:documentId', CUSTOMERS, h(customerController.deleteDocument));

// --- CÔNG VIỆC & LỊCH HẸN ---
// Quyền xem/sửa/xoá việc kiểm tra trong controller: người thường theo owner/assignee/cộng tác,
// ai có quyền tasks.team (admin, leader) thì thao tác được việc của cả team.
router.get('/tasks/summary', taskController.Summary);
router.get('/tasks', requirePermission('tasks.view', 'tasks.team'), validate({ query: listTasksQuerySchema }), taskController.GetAll);
router.post('/tasks', requirePermission('tasks.view', 'tasks.team'), validate({ body: createTaskSchema }), taskController.Create);
router.put('/tasks/:id', requirePermission('tasks.view', 'tasks.team'), validate({ body: updateTaskSchema }), taskController.Update);
router.delete('/tasks/:id', requirePermission('tasks.view', 'tasks.team'), taskController.Delete);
router.post('/tasks/bulk-delete', requirePermission('tasks.view', 'tasks.team'), validate({ body: bulkIdsSchema }), taskController.BulkDelete);

// Ảnh minh hoạ của ghi chú cá nhân (trang Ghi chú) — lưu riêng dưới notes/{userId}/
// để dọn được khi thay/xoá ảnh. Không đặt dưới /notes/... vì DELETE /notes/:id sẽ nuốt mất.
router.post('/note-images', requirePermission('resources.view', 'resources.manage'), upload.single('file'), noteImageController.uploadNoteImage);
router.delete('/note-images', requirePermission('resources.view', 'resources.manage'), noteImageController.deleteNoteImage);

// --- NOTIFICATIONS ROUTERS ---
router.get('/notifications', notificationController.getNotifications);
router.put('/notifications/read-all', notificationController.markAllAsRead);
router.get('/notifications/email-preferences', notificationController.getEmailPreferences);
router.put('/notifications/email-preferences', validate({ body: emailPreferencesSchema }), notificationController.updateEmailPreferences);
router.put('/notifications/:id/read', notificationController.markNotificationAsRead);

// Thông báo đẩy (Web Push) — thiết bị của chính người đang đăng nhập
router.get('/push/public-key', h(pushController.publicKey));
router.post('/push/subscribe', validate({ body: pushSubscribeSchema }), h(pushController.subscribe));
router.post('/push/unsubscribe', validate({ body: pushUnsubscribeSchema }), h(pushController.unsubscribe));
router.post('/push/test', h(pushController.test));

// --- ASSETS & GOOGLE DRIVE RESOURCES ROUTERS ---
router.get('/assets', requirePermission('resources.view', 'resources.manage'), assetController.getAssets);
router.post('/assets', requirePermission('resources.view', 'resources.manage'), validate({ body: createAssetSchema }), assetController.createAsset);
router.post('/assets/upload', requirePermission('resources.view', 'resources.manage'), upload.single('file'), assetController.uploadAsset);
router.post('/assets/bulk', requirePermission('resources.view', 'resources.manage'), validate({ body: bulkCreateAssetsSchema }), assetController.bulkCreateAssets);
router.put('/assets/:id', requirePermission('resources.view', 'resources.manage'), validate({ body: updateAssetSchema }), assetController.updateAsset);
router.delete('/assets/:id', requirePermission('resources.view', 'resources.manage'), assetController.deleteAsset);
router.post('/assets/bulk-delete', requirePermission('resources.view', 'resources.manage'), validate({ body: bulkDeleteAssetsSchema }), assetController.bulkDeleteAssets);
router.post('/assets/:id/usage', requirePermission('resources.view', 'resources.manage'), validate({ body: recordUsageSchema }), assetController.recordAssetUsage);

export default router;
