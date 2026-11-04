import { prisma } from '../config/db';
import { forbidden, notFound } from './http';

interface AuthUser {
  id:   number;
  role: string;
}

/**
 * QUY TẮC PHÂN QUYỀN MODULE TRUYỀN THÔNG
 *
 *   Xem   : mọi tài khoản đã duyệt (cổng `approvedUser` ở routes/api.ts).
 *   Sửa   : bài đăng   -> admin, owner, người thực hiện (post_assignees)
 *           chiến dịch -> admin, owner
 *           kênh       -> admin, owner
 *   Xoá   : admin, owner. Người thực hiện KHÔNG được xoá bài.
 *
 * Owner null nghĩa là người tạo đã bị xoá; khi đó chỉ admin còn quyền.
 */

export const isAdmin = (user: { role: string }): boolean => user.role === 'admin';

export const isAdminOrOwner = (user: AuthUser, ownerId: number | null): boolean =>
  user.role === 'admin' || (ownerId !== null && user.id === ownerId);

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
  isAdminOrOwner(user, post.owner_id) || post.assignees.some((a) => a.user_id === user.id);

/** Ném 403 nếu user không được sửa bài; trả về bài để dùng tiếp. */
export const assertCanEditPost = async (user: AuthUser, postId: number) => {
  const post = await loadPostAccess(postId);
  if (!canEditPostRecord(user, post)) {
    throw forbidden('Chỉ người phụ trách, người thực hiện hoặc quản trị viên được sửa bài đăng này.');
  }
  return post;
};

export const assertCanDeletePost = async (user: AuthUser, postId: number) => {
  const post = await loadPostAccess(postId);
  if (!isAdminOrOwner(user, post.owner_id)) {
    throw forbidden('Chỉ người phụ trách hoặc quản trị viên được xoá bài đăng.');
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
  if (!isAdminOrOwner(user, campaign.owner_id)) {
    throw forbidden('Chỉ người phụ trách hoặc quản trị viên được sửa chiến dịch này.');
  }
  return campaign;
};

export const assertCanEditChannel = async (user: AuthUser, channelId: number) => {
  const channel = await prisma.channel.findUnique({
    where:  { id: channelId },
    select: { id: true, name: true, owner_id: true },
  });
  if (!channel) throw notFound('Không tìm thấy kênh.');
  if (!isAdminOrOwner(user, channel.owner_id)) {
    throw forbidden('Chỉ người phụ trách hoặc quản trị viên được sửa kênh này.');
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
