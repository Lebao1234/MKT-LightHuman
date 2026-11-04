/**
 * Vai trò — khớp enum Role ở backend/prisma/schema.prisma.
 *   admin  : quản trị tài khoản + toàn quyền nội dung
 *   leader : trưởng nhóm — toàn quyền nội dung, xem việc & kho của cả team,
 *            KHÔNG quản trị tài khoản
 *   user   : nhân viên
 */
export enum ROLE {
  ADMIN = 'admin',
  LEADER = 'leader',
  USER = 'user',
}

/** Mọi vai trò đã đăng nhập — dùng cho các trang ai cũng vào được. */
export const ALL_ROLES: string[] = [ROLE.ADMIN, ROLE.LEADER, ROLE.USER];

export const ROLE_LABEL: Record<string, string> = {
  [ROLE.ADMIN]: 'Quản trị viên',
  [ROLE.LEADER]: 'Trưởng nhóm',
  [ROLE.USER]: 'Nhân viên',
};

export const roleLabel = (role?: string | null) => ROLE_LABEL[role?.toLowerCase() ?? ''] ?? 'Nhân viên';

/** Quản trị tài khoản (duyệt, xoá, đổi vai trò). */
export const isAdminRole = (role?: string | null) => role?.toLowerCase() === ROLE.ADMIN;

/** Quản lý nội dung của cả team (khớp isManager ở backend/src/helpers/permissions.ts). */
export const isManagerRole = (role?: string | null) =>
  role?.toLowerCase() === ROLE.ADMIN || role?.toLowerCase() === ROLE.LEADER;
