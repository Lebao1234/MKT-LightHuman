/**
 * Vai trò — khớp enum Role ở backend/prisma/schema.prisma.
 *   admin  : quản trị tài khoản + toàn quyền nội dung
 *   leader : trưởng nhóm — toàn quyền nội dung, xem việc & kho của cả team,
 *            KHÔNG quản trị tài khoản
 *   user   : nhân viên
 *   viewer : Ban lãnh đạo — CHỈ XEM mọi thứ của team, không sửa gì, không nhận email
 */
export enum ROLE {
  ADMIN = 'admin',
  LEADER = 'leader',
  USER = 'user',
  VIEWER = 'viewer',
}

/** Mọi vai trò đã đăng nhập — dùng cho các trang ai cũng vào được. */
export const ALL_ROLES: string[] = [ROLE.ADMIN, ROLE.LEADER, ROLE.USER, ROLE.VIEWER];

export const ROLE_LABEL: Record<string, string> = {
  [ROLE.ADMIN]: 'Quản trị viên',
  [ROLE.LEADER]: 'Trưởng nhóm',
  [ROLE.USER]: 'Nhân viên',
  [ROLE.VIEWER]: 'Ban lãnh đạo',
};

export const roleLabel = (role?: string | null) => ROLE_LABEL[role?.toLowerCase() ?? ''] ?? 'Nhân viên';

/** Ban lãnh đạo: chỉ xem (backend chặn mọi thao tác ghi). Dùng để ẩn nút tạo/sửa/xoá. */
export const isViewerRole = (role?: string | null) => role?.toLowerCase() === ROLE.VIEWER;

/** Quyền xem cấp cho Ban lãnh đạo — khớp VIEWER_PERMISSIONS ở backend/src/helpers/permissions.ts. */
export const VIEWER_PERMISSIONS: string[] = ['media.view', 'media.kpi', 'tasks.view', 'tasks.team', 'resources.view', 'customers.view'];

/** Quản trị tài khoản (duyệt, xoá, đổi vai trò). */
export const isAdminRole = (role?: string | null) => role?.toLowerCase() === ROLE.ADMIN;

/** Quản lý nội dung của cả team (khớp isManager ở backend/src/helpers/permissions.ts). */
export const isManagerRole = (role?: string | null) =>
  role?.toLowerCase() === ROLE.ADMIN || role?.toLowerCase() === ROLE.LEADER;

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
      { key: 'media.view', label: 'Xem Truyền thông', description: 'Xem Tổng quan, Bài đăng (gồm video), Số liệu, Chiến dịch, Kênh' },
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

export const hasPermission = (
  user: { role?: string | null; permissions?: string[] } | null | undefined,
  perm: PermissionKey
): boolean => {
  if (!user) return false;
  const r = user.role?.toLowerCase();
  if (r === ROLE.ADMIN) return true;
  if (r === ROLE.LEADER && !perm.startsWith('admin.')) return true;
  if (r === ROLE.VIEWER) return VIEWER_PERMISSIONS.includes(perm);
  return Boolean(user.permissions?.includes(perm));
};

export const hasAnyPermission = (
  user: { role?: string | null; permissions?: string[] } | null | undefined,
  perms?: PermissionKey[]
): boolean => {
  if (!perms || perms.length === 0) return true;
  return perms.some((p) => hasPermission(user, p));
};
