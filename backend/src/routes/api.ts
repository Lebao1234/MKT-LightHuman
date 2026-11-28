import { Router } from 'express';
import * as notificationController from '../controllers/NotificationController';
import * as noteImageController from '../controllers/NoteImageController';
import * as userController from '../controllers/UserController';
import * as taskController from '../controllers/TaskController';
import * as assetController from '../controllers/AssetController';
import * as channelController from '../controllers/ChannelController';
import * as campaignController from '../controllers/CampaignController';
import * as postController from '../controllers/PostController';
import * as metricController from '../controllers/MetricController';
import * as noteController from '../controllers/NoteController';
import * as reportController from '../controllers/ReportController';
import * as kpiController from '../controllers/KpiController';
import * as adminToolController from '../controllers/AdminToolController';
import * as supportRequestController from '../controllers/SupportRequestController';
import { asyncHandler as h } from '../helpers/http';
import { authenticateToken, authorizeRoles, approvedUser } from '../middlewares/auth';
import { validate } from '../middlewares/validate';
import { upload } from '../middlewares/upload';
import {
  createTaskSchema,
  updateTaskSchema,
  listTasksQuerySchema,
} from '../schemas/task';
import { changeRoleSchema, createUserSchema, resetPasswordSchema, updateUserSchema } from '../schemas/auth';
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
  checkAdminToolSchema,
  createAdminToolSchema,
  createKpiSchema,
  createSupportRequestSchema,
  leaderWeeklyQuerySchema,
  listAdminToolsQuerySchema,
  listKpisQuerySchema,
  monthlyOverviewQuerySchema,
  tasksByDueQuerySchema,
  updateAdminToolSchema,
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

const router = Router();

// ─── CỔNG CHẶN CHUNG ──────────────────────────────────────────────────────────
// Mọi route dưới /api đều phải có token hợp lệ VÀ tài khoản đã được duyệt.
// Đặt ở cấp router để không thể quên gắn cho một route mới nào.
router.use(authenticateToken, approvedUser);


// --- USERS ROUTERS (Admin/Manager) ---
// Note: GET /users and GET /users/:id and PUT /users/:id are accessed by normal users too
router.get('/users', userController.getUsers);
router.get('/users/pending', authorizeRoles(['admin']), userController.getPendingUsers);
router.post('/users', authorizeRoles(['admin']), validate({ body: createUserSchema }), userController.createUser);
router.get('/users/:id', userController.getUserById);
router.put('/users/:id', validate({ body: updateUserSchema }), userController.updateUser);
router.post('/users/:id/avatar', upload.single('avatar'), userController.uploadAvatar);
router.delete('/users/:id', authorizeRoles(['admin']), userController.deleteUser);

// Shortcut routes cho thao tác quản trị User (Dùng PATCH vì cập nhật một phần dữ liệu)
router.patch('/users/:id/approve', authorizeRoles(['admin']), userController.approveUser);
router.patch('/users/:id/role', authorizeRoles(['admin']), validate({ body: changeRoleSchema }), userController.changeRole);
router.patch('/users/:id/reset-password', validate({ body: resetPasswordSchema }), userController.resetPassword); // Đường đổi mật khẩu DUY NHẤT; kiểm tra quyền nằm trong controller

// ─── TRUYỀN THÔNG ─────────────────────────────────────────────────────────────
// Xem: mọi tài khoản đã duyệt. Sửa / xoá: kiểm tra trong controller qua
// helpers/permissions (owner, người thực hiện, admin).
// Các handler này ném lỗi thay vì tự trả 500; `h()` chuyển lỗi về handler tập trung.

// Kênh
router.get('/channels', validate({ query: listChannelsQuerySchema }), h(channelController.list));
router.post('/channels', validate({ body: createChannelSchema }), h(channelController.create));
router.get('/channels/:id', h(channelController.getById));
router.put('/channels/:id', validate({ body: updateChannelSchema }), h(channelController.update));
router.delete('/channels/:id', h(channelController.remove));
router.get('/channels/:id/metrics', validate({ query: metricRangeQuerySchema }), h(metricController.listChannelMetrics));
router.get('/channels/:id/metrics/aggregate', validate({ query: channelMetricAggregateQuerySchema }), h(metricController.aggregateChannelMetrics));

// Chiến dịch
router.get('/campaigns', validate({ query: listCampaignsQuerySchema }), h(campaignController.list));
router.post('/campaigns', validate({ body: createCampaignSchema }), h(campaignController.create));
router.get('/campaigns/:id', h(campaignController.getById));
router.put('/campaigns/:id', validate({ body: updateCampaignSchema }), h(campaignController.update));
router.delete('/campaigns/:id', h(campaignController.remove));

// Bài đăng (bài viết, video, reel, ảnh — phân biệt bằng `type`)
router.get('/posts', validate({ query: listPostsQuerySchema }), h(postController.list));
router.post('/posts', validate({ body: createPostSchema }), h(postController.create));
router.get('/posts/:id', h(postController.getById));
router.put('/posts/:id', validate({ body: updatePostSchema }), h(postController.update));
router.delete('/posts/:id', h(postController.remove));
router.put('/posts/:id/assignees', validate({ body: setAssigneesSchema }), h(postController.setAssignees));
router.put('/posts/:id/channels/:channelId', validate({ body: updatePostChannelSchema }), h(postController.updatePostChannel));
router.patch('/posts/:id/channels/:channelId', validate({ body: updatePostChannelSchema }), h(postController.updatePostChannel));
router.get('/posts/:id/metrics', validate({ query: metricRangeQuerySchema }), h(metricController.listPostMetrics));
router.post('/posts/:id/documents', upload.single('file'), h(postController.uploadDocument));
router.delete('/posts/:id/documents/:documentId', h(postController.deleteDocument));
router.get('/tags', h(postController.listTags));

// Số liệu (nhập tay + import CSV)
router.post('/metrics/posts', validate({ body: createPostMetricSchema }), h(metricController.createPostMetric));
router.post('/metrics/posts/bulk', validate({ body: bulkPostMetricsSchema }), h(metricController.bulkPostMetrics));
router.delete('/metrics/posts/:metricId', h(metricController.deletePostMetric));
router.post('/metrics/channels', validate({ body: createChannelMetricSchema }), h(metricController.createChannelMetric));
router.post('/metrics/channels/bulk', validate({ body: bulkChannelMetricsSchema }), h(metricController.bulkChannelMetrics));

// Ghi chú timeline (gắn với bài đăng HOẶC chiến dịch) + @mention
router.get('/notes', validate({ query: listNotesQuerySchema }), h(noteController.list));
router.post('/notes', validate({ body: createNoteSchema }), h(noteController.create));
router.get('/notes/mentionable', h(noteController.mentionable));
router.put('/notes/:id', validate({ body: updateNoteSchema }), h(noteController.update));
router.delete('/notes/:id', h(noteController.remove));

// Dashboard & Báo cáo
router.get('/reports/overview', validate({ query: overviewQuerySchema }), h(reportController.overview));
router.get('/reports/tasks-by-due', validate({ query: tasksByDueQuerySchema }), h(reportController.tasksByDue));
router.get('/reports/leader-weekly', validate({ query: leaderWeeklyQuerySchema }), h(reportController.leaderWeekly));
router.get('/reports/monthly-overview', validate({ query: monthlyOverviewQuerySchema }), h(reportController.monthlyOverview));

// ─── KPI THÁNG, TRANG QUẢN TRỊ, CẦN HỖ TRỢ ───────────────────────────────────
router.get('/kpis', validate({ query: listKpisQuerySchema }), h(kpiController.list));
router.post('/kpis', validate({ body: createKpiSchema }), h(kpiController.create));
router.put('/kpis/:id', validate({ body: updateKpiSchema }), h(kpiController.update));
router.delete('/kpis/:id', h(kpiController.remove));

router.get('/admin-tools', validate({ query: listAdminToolsQuerySchema }), h(adminToolController.list));
router.post('/admin-tools', validate({ body: createAdminToolSchema }), h(adminToolController.create));
router.put('/admin-tools/:id', validate({ body: updateAdminToolSchema }), h(adminToolController.update));
router.patch('/admin-tools/:id/check', validate({ body: checkAdminToolSchema }), h(adminToolController.markChecked));
router.delete('/admin-tools/:id', h(adminToolController.remove));

router.get('/support-requests', h(supportRequestController.list));
router.post('/support-requests', validate({ body: createSupportRequestSchema }), h(supportRequestController.create));
router.put('/support-requests/:id', validate({ body: updateSupportRequestSchema }), h(supportRequestController.update));
router.delete('/support-requests/:id', h(supportRequestController.remove));

// --- CÔNG VIỆC & LỊCH HẸN ---
// Việc là dữ liệu cá nhân: controller khoá cứng theo owner, kể cả với admin.
router.get('/tasks/summary', taskController.Summary);
router.get('/tasks', validate({ query: listTasksQuerySchema }), taskController.GetAll);
router.post('/tasks', validate({ body: createTaskSchema }), taskController.Create);
router.put('/tasks/:id', validate({ body: updateTaskSchema }), taskController.Update);
router.delete('/tasks/:id', taskController.Delete);

// Ảnh minh hoạ của ghi chú cá nhân (trang Ghi chú) — lưu riêng dưới notes/{userId}/
// để dọn được khi thay/xoá ảnh. Không đặt dưới /notes/... vì DELETE /notes/:id sẽ nuốt mất.
router.post('/note-images', upload.single('file'), noteImageController.uploadNoteImage);
router.delete('/note-images', noteImageController.deleteNoteImage);

// --- NOTIFICATIONS ROUTERS ---
router.get('/notifications', notificationController.getNotifications);
router.put('/notifications/read-all', notificationController.markAllAsRead);
router.put('/notifications/:id/read', notificationController.markNotificationAsRead);

// --- ASSETS & GOOGLE DRIVE RESOURCES ROUTERS ---
router.get('/assets', assetController.getAssets);
router.post('/assets', validate({ body: createAssetSchema }), assetController.createAsset);
router.post('/assets/upload', upload.single('file'), assetController.uploadAsset);
router.post('/assets/bulk', validate({ body: bulkCreateAssetsSchema }), assetController.bulkCreateAssets);
router.put('/assets/:id', validate({ body: updateAssetSchema }), assetController.updateAsset);
router.delete('/assets/:id', assetController.deleteAsset);
router.post('/assets/bulk-delete', validate({ body: bulkDeleteAssetsSchema }), assetController.bulkDeleteAssets);
router.post('/assets/:id/usage', validate({ body: recordUsageSchema }), assetController.recordAssetUsage);

export default router;
