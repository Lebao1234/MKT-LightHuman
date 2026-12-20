import { prisma } from '../config/db';
import { forbidden, notFound } from './http';

export const ALL_PERMISSIONS = [
  'media.view',
  'media.manage',
  'media.kpi',
  'tasks.view',
  'tasks.team',
  'resources.view',
  'resources.manage',
  'customers.view',
  'customers.manage',
  'admin.users',
  'admin.roles',
] as const;

export type PermissionKey = (typeof ALL_PERMISSIONS)[number];

/**
 * Quyền cơ bản cấp sẵn cho tài khoản vai trò `user` lúc tạo (tự đăng ký hoặc
 * admin tạo): xem Truyền thông, làm việc cá nhân, xem & tạo tài nguyên, xem &
 * thêm khách hàng. Các quyền "quản lý" (…manage, tasks.team, media.kpi,
 * admin.*) vẫn do admin bật.
 */
export const DEFAULT_USER_PERMISSIONS: PermissionKey[] = ['media.view', 'tasks.view', 'resources.view', 'customers.view'];

export interface PermissionGroupDef {
  key: string;
  label: string;
  description: string;
  items: { key: PermissionKey; label: string; description: string }[];
}

export const PERMISSION_GROUPS: PermissionGroupDef[] = [
  {
    key: 'media',
    label: 'Truyền thông',
    description: 'Quản lý bài đăng, video, chiến dịch, kênh, số liệu và KPI.',
    items: [
      { key: 'media.view', label: 'Xem Truyền thông', description: 'Xem Tổng quan, Bài đăng, Video, Chiến dịch, Kênh' },
      { key: 'media.manage', label: 'Quản lý Truyền thông', description: 'Duyệt bài (APPROVED), quản lý mọi bài đăng, chiến dịch, kênh & nhập số liệu' },
      { key: 'media.kpi', label: 'Quản lý KPI tháng', description: 'Xem và thêm/sửa/xoá bảng KPI tháng' },
    ],
  },
  {
    key: 'tasks',
    label: 'Công việc',
    description: 'Quản lý đầu việc, lịch làm việc và báo cáo tiến độ.',
    items: [
      { key: 'tasks.view', label: 'Công việc cá nhân', description: 'Truy cập Danh sách, Task theo hạn, Việc của tôi, Kanban, Lịch' },
      { key: 'tasks.team', label: 'Quản lý việc cả team', description: 'Xem/sửa việc của cả team và Báo cáo tiến độ' },
    ],
  },
  {
    key: 'resources',
    label: 'Tài liệu & Ghi chú',
    description: 'Thư viện tài nguyên thương hiệu, ghi chú và kho tệp.',
    items: [
      { key: 'resources.view', label: 'Xem & tạo tài nguyên', description: 'Truy cập Tài nguyên, Ghi chú, Kho tệp tin' },
      { key: 'resources.manage', label: 'Quản lý tài nguyên team', description: 'Sửa/xoá tài nguyên của mọi thành viên' },
    ],
  },
  {
    key: 'customers',
    label: 'Khách hàng',
    description: 'Thông tin doanh nghiệp, người liên hệ và file của khách hàng.',
    items: [
      { key: 'customers.view', label: 'Xem & thêm khách hàng', description: 'Xem danh sách khách hàng, thêm khách mới và sửa khách mình phụ trách' },
      { key: 'customers.manage', label: 'Quản lý khách hàng', description: 'Sửa / xoá khách hàng của mọi thành viên' },
    ],
  },
  {
    key: 'admin',
    label: 'Hệ thống',
    description: 'Quản trị tài khoản và phân quyền.',
    items: [
      { key: 'admin.users', label: 'Quản trị người dùng', description: 'Duyệt, tạo, xoá và đặt lại mật khẩu người dùng' },
      { key: 'admin.roles', label: 'Phân quyền & Vai trò', description: 'Bật/tắt quyền và đổi vai trò thành viên' },
    ],
  },
];

interface AuthUser {
  id:           number;
  role:         string;
  permissions?: string[];
}

/** Quản trị tài khoản (duyệt, tạo, xoá user, đổi vai trò) — chỉ admin. */
export const isAdmin = (user: { role: string }): boolean => user.role === 'admin';

/** Quản lý NỘI DUNG của cả team: admin và trưởng nhóm (leader). */
export const MANAGER_ROLES = ['admin', 'leader'] as const;
export const isManager = (user: { role: string }): boolean =>
  (MANAGER_ROLES as readonly string[]).includes(user.role);

/**
 * Ban lãnh đạo (`viewer`): CHỈ XEM. Mọi thao tác ghi bị chặn tập trung ở
 * middleware `readOnlyViewer` (cổng API), nên tính năng mới thêm sau này cũng
 * tự động bị chặn mà không cần nhớ kiểm tra riêng.
 */
export const isViewer = (user: { role: string }): boolean => user.role === 'viewer';

/**
 * Quyền "xem" cấp cho Ban lãnh đạo: xem được phạm vi CẢ TEAM (tasks.team cho
 * thấy việc của mọi người). Không cấp các quyền …manage / admin.* để cờ
 * can_edit trả về false và giao diện ẩn nút sửa.
 */
export const VIEWER_PERMISSIONS: PermissionKey[] = ['media.view', 'media.kpi', 'tasks.view', 'tasks.team', 'resources.view', 'customers.view'];

/** Kiểm tra một quyền tính năng cụ thể. Admin luôn có mọi quyền; Leader mặc định có quyền ngoài admin.*. */
export const hasPermission = (user: Pick<AuthUser, 'role' | 'permissions'>, perm: PermissionKey): boolean => {
  if (user.role === 'admin') return true;
  if (user.role === 'leader' && !perm.startsWith('admin.')) return true;
  if (user.role === 'viewer') return VIEWER_PERMISSIONS.includes(perm);
  return Boolean(user.permissions?.includes(perm));
};

export const hasAnyPermission = (user: Pick<AuthUser, 'role' | 'permissions'>, perms: PermissionKey[]): boolean =>
  perms.some((p) => hasPermission(user, p));

export const isMediaManager = (user: AuthUser): boolean =>
  isManager(user) || hasPermission(user, 'media.manage');

export const isManagerOrOwner = (user: AuthUser, ownerId: number | null): boolean =>
  isMediaManager(user) || (ownerId !== null && user.id === ownerId);

// ─── BÀI ĐĂNG ─────────────────────────────────────────────────────────────────

/** Tải bài đăng kèm danh sách người thực hiện, ném 404 nếu không có. */
export const loadPostAccess = async (postId: number) => {
  const post = await prisma.post.findUnique({
    where:  { id: postId },
    select: { id: true, title: true, owner_id: true, assignees: { select: { user_id: true } } },
  });
  if (!post) throw notFound('Không tìm thấy bài đăng.');
  return post;
};

type PostAccess = Awaited<ReturnType<typeof loadPostAccess>>;

export const canEditPostRecord = (user: AuthUser, post: Pick<PostAccess, 'owner_id' | 'assignees'>): boolean =>
  isManagerOrOwner(user, post.owner_id) || post.assignees.some((a) => a.user_id === user.id);

/** Ném 403 nếu user không được sửa bài; trả về bài để dùng tiếp. */
export const assertCanEditPost = async (user: AuthUser, postId: number) => {
  const post = await loadPostAccess(postId);
  if (!canEditPostRecord(user, post)) {
    throw forbidden('Chỉ người phụ trách, người thực hiện hoặc quản lý được sửa bài đăng này.');
  }
  return post;
};

export const assertCanDeletePost = async (user: AuthUser, postId: number) => {
  const post = await loadPostAccess(postId);
  if (!isManagerOrOwner(user, post.owner_id)) {
    throw forbidden('Chỉ người phụ trách hoặc quản lý được xoá bài đăng.');
  }
  return post;
};

// ─── CHIẾN DỊCH & KÊNH ────────────────────────────────────────────────────────

export const assertCanEditCampaign = async (user: AuthUser, campaignId: number) => {
  const campaign = await prisma.campaign.findUnique({
    where:  { id: campaignId },
    select: { id: true, name: true, owner_id: true },
  });
  if (!campaign) throw notFound('Không tìm thấy chiến dịch.');
  if (!isManagerOrOwner(user, campaign.owner_id)) {
    throw forbidden('Chỉ người phụ trách hoặc quản lý được sửa chiến dịch này.');
  }
  return campaign;
};

export const assertCanEditChannel = async (user: AuthUser, channelId: number) => {
  const channel = await prisma.channel.findUnique({
    where:  { id: channelId },
    select: { id: true, name: true, owner_id: true },
  });
  if (!channel) throw notFound('Không tìm thấy kênh.');
  if (!isManagerOrOwner(user, channel.owner_id)) {
    throw forbidden('Chỉ người phụ trách hoặc quản lý được sửa kênh này.');
  }
  return channel;
};

/**
 * Kiểm tra kênh / chiến dịch được gắn vào bài có tồn tại. Đây là dữ liệu chung
 * của team nên chỉ cần tồn tại, không cần là của mình.
 */
export const assertRefsExist = async (refs: { channel_id?: number | null; campaign_id?: number | null }) => {
  if (refs.channel_id) {
    const found = await prisma.channel.findUnique({ where: { id: refs.channel_id }, select: { id: true } });
    if (!found) throw notFound('Không tìm thấy kênh.');
  }
  if (refs.campaign_id) {
    const found = await prisma.campaign.findUnique({ where: { id: refs.campaign_id }, select: { id: true } });
    if (!found) throw notFound('Không tìm thấy chiến dịch.');
  }
};

// ─── KHÁCH HÀNG ───────────────────────────────────────────────────────────────

/** Sửa / xoá được mọi khách hàng: admin, leader, hoặc người được bật customers.manage. */
export const isCustomerManager = (user: AuthUser): boolean =>
  isManager(user) || hasPermission(user, 'customers.manage');

export const canEditCustomerRecord = (user: AuthUser, ownerId: number | null): boolean =>
  isCustomerManager(user) || (ownerId !== null && ownerId === user.id);

/** Ném 404 nếu không có khách hàng, 403 nếu không được sửa; trả về khách hàng. */
export const assertCanEditCustomer = async (user: AuthUser, customerId: number) => {
  const customer = await prisma.customer.findUnique({
    where:  { id: customerId },
    select: { id: true, name: true, owner_id: true },
  });
  if (!customer) throw notFound('Không tìm thấy khách hàng.');
  if (!canEditCustomerRecord(user, customer.owner_id)) {
    throw forbidden('Chỉ người phụ trách hoặc quản lý được sửa khách hàng này.');
  }
  return customer;
};
