import { Request, Response } from 'express';
import { prisma } from '../config/db';
import { AuthRequest } from '../middlewares/auth';
import { parseId, formatUserId } from '../helpers/parseId';
import { supabase } from '../config/supabase';
import { cleanFileNameForStorage } from '../helpers/fileUtils';
import { invalidateUserStatus } from '../helpers/userStatusCache';
import { hashPassword, verifyPassword } from '../helpers/password';
import { revokeAllSessions, startSession } from '../helpers/session';
import { USER_SAFE_SELECT } from '../helpers/userSelect';
import { Prisma } from '@prisma/client';
import { validBody } from '../middlewares/validate';
import { disconnectUserSockets } from '../sockets/socketManager';
import { DEFAULT_USER_PERMISSIONS, PERMISSION_GROUPS } from '../helpers/permissions';
import type { ChangeRoleInput, CreateUserInput, ResetPasswordInput, UpdatePermissionsInput, UpdateUserInput } from '../schemas/auth';

// Prisma ném P2025 khi update/delete không tìm thấy bản ghi. Đó là 404 chứ
// không phải lỗi hệ thống.
const isRecordNotFound = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025';

class LastAdminError extends Error {}

const LAST_ADMIN_MESSAGE = 'Không thể thực hiện: đây là quản trị viên cuối cùng của hệ thống.';

/**
 * Chặn mọi thao tác làm hệ thống mất quản trị viên cuối cùng (hạ quyền hoặc
 * xoá). Mất admin cuối cùng thì không ai duyệt được tài khoản mới, và cách
 * duy nhất để cứu là sửa thẳng trong cơ sở dữ liệu.
 *
 * Chạy trong cùng transaction với thao tác ghi, để hai admin cùng hạ quyền
 * nhau một lúc không lọt qua được cả hai lần đếm.
 */
const assertKeepsAnAdmin = async (tx: Prisma.TransactionClient, targetId: number) => {
  const target = await tx.user.findUnique({ where: { id: targetId }, select: { role: true } });
  if (target?.role !== 'admin') return;

  const otherAdmins = await tx.user.count({ where: { role: 'admin', id: { not: targetId } } });
  if (otherAdmins === 0) throw new LastAdminError(LAST_ADMIN_MESSAGE);
};

// ─── Tạo người dùng mới ────────────────────────────────────────────────────────
export const createUser = async (req: Request, res: Response) => {
  const { email, password, role, approved, name } = validBody<CreateUserInput>(req);

  try {
    const duplicate = await prisma.user.findUnique({ where: { email } });
    if (duplicate) {
      return res.status(400).json({ error: `Người dùng đã tồn tại với Email này.` });
    }

    const hashedPassword = await hashPassword(password);

    const newUser = await prisma.user.create({
      data: {
        name: name || '',
        email,
        password: hashedPassword,
        role: role ?? 'user',
        approved: approved !== undefined ? Boolean(approved) : false,
        // leader/admin đã có toàn quyền nội dung theo vai trò, chỉ user cần danh sách quyền
        permissions: (role ?? 'user') === 'user' ? DEFAULT_USER_PERMISSIONS : [],
      },
      select: USER_SAFE_SELECT,
    });

    return res.status(201).json({
      ...newUser,
      displayId: formatUserId(newUser.id)
    });
  } catch (err) {
    console.error('Lỗi tạo người dùng:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi tạo người dùng.' });
  }
};

// ─── Lấy danh sách tất cả người dùng ──────────────────────────────────────────
export const getUsers = async (req: Request, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { id: 'desc' },
      select: USER_SAFE_SELECT,
    });
    const formattedUsers = users.map(u => ({ ...u, displayId: formatUserId(u.id) }));
    return res.json(formattedUsers);
  } catch (err) {
    console.error('Lỗi lấy danh sách người dùng:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi lấy danh sách.' });
  }
};

// ─── Lấy danh sách user chờ duyệt ─────────────────────────────────────────────
export const getPendingUsers = async (req: Request, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      where: { approved: false },
      select: USER_SAFE_SELECT,
    });
    const formattedUsers = users.map(u => ({ ...u, displayId: formatUserId(u.id) }));
    return res.json(formattedUsers);
  } catch (err) {
    console.error('Lỗi lấy danh sách người dùng chờ duyệt:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi lấy danh sách.' });
  }
};

// ─── Lấy chi tiết người dùng ──────────────────────────────────────────────────
export const getUserById = async (req: Request, res: Response) => {
  const parsedId = parseId(req.params.id);
  if (parsedId === null) {
    return res.status(400).json({ error: 'ID nhân viên không hợp lệ.' });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: parsedId },
      select: USER_SAFE_SELECT,
    });

    if (!user) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng này.' });
    }

    return res.json({ ...user, displayId: formatUserId(user.id) });
  } catch (err) {
    console.error('Lỗi lấy chi tiết người dùng:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi lấy chi tiết.' });
  }
};

// ─── Cập nhật người dùng chung ────────────────────────────────────────────────
export const updateUser = async (req: AuthRequest, res: Response) => {
  const parsedId = parseId(req.params.id);
  if (parsedId === null) {
    return res.status(400).json({ error: 'ID nhân viên không hợp lệ.' });
  }

  if (!req.user) {
    return res.status(401).json({ error: 'Chưa xác thực' });
  }

  // Normal user cannot update other users
  if (req.user.role !== 'admin' && req.user.id !== parsedId) {
    return res.status(403).json({ error: 'Bạn không có quyền cập nhật thông tin người khác.' });
  }

  // `password` KHÔNG nằm trong danh sách này, và updateUserSchema dùng .strict()
  // nên payload chứa `password` bị từ chối ngay ở middleware validate. Đổi mật
  // khẩu chỉ còn một đường duy nhất: PATCH /users/:id/reset-password.
  const { email, role, approved, name, avatar_url } = validBody<UpdateUserInput>(req);

  // Normal user cannot change their own role or approved status
  if (req.user.role !== 'admin' && (role !== undefined || approved !== undefined)) {
    return res.status(403).json({ error: 'Bạn không có quyền thay đổi role hoặc trạng thái phê duyệt.' });
  }

  try {
    if (email) {
      const duplicate = await prisma.user.findFirst({
        where: {
          email,
          NOT: { id: parsedId }
        }
      });

      if (duplicate) {
        return res.status(400).json({ error: `Không thể cập nhật. Email đã được sử dụng bởi người khác.` });
      }
    }

    const dataToUpdate: Prisma.UserUpdateInput = { email, role, approved, name };
    if (avatar_url !== undefined) {
      dataToUpdate.avatar_url = avatar_url;
    }

    const updatedUser = await prisma.$transaction(async (tx) => {
      if (role !== undefined && role !== 'admin') await assertKeepsAnAdmin(tx, parsedId);
      return tx.user.update({
        where: { id: parsedId },
        data: dataToUpdate,
        select: USER_SAFE_SELECT,
      });
    });

    // Payload có thể chứa role/approved — bỏ bản đệm cũ để thay đổi có hiệu lực
    // ngay ở request kế tiếp thay vì phải đợi hết TTL.
    invalidateUserStatus(parsedId);

    // Thu hồi duyệt thì cắt luôn kết nối realtime (thông báo) đang mở
    if (approved === false && updatedUser.role !== 'admin') {
      disconnectUserSockets(parsedId);
      await revokeAllSessions(parsedId);
    }

    return res.json({ ...updatedUser, displayId: formatUserId(updatedUser.id) });
  } catch (err) {
    if (err instanceof LastAdminError) {
      return res.status(400).json({ error: err.message });
    }
    if (isRecordNotFound(err)) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng này.' });
    }
    console.error('Lỗi cập nhật người dùng:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi cập nhật.' });
  }
};

// ─── Xóa người dùng ───────────────────────────────────────────────────────────
export const deleteUser = async (req: AuthRequest, res: Response) => {
  const parsedId = parseId(req.params.id);
  if (parsedId === null) {
    return res.status(400).json({ error: 'ID nhân viên không hợp lệ.' });
  }

  try {
    if (req.user && parsedId === req.user.id) {
      return res.status(400).json({ error: 'Không thể tự xóa chính mình.' });
    }

    // Mọi quan hệ đã khai báo onDelete (xem schema.prisma): việc cá nhân xoá
    // theo, dữ liệu chung của team ở lại với người tạo = null. Trước đây xoá
    // một người từng viết ghi chú luôn rơi vào lỗi khoá ngoại 500.
    await prisma.$transaction(async (tx) => {
      await assertKeepsAnAdmin(tx, parsedId);
      await tx.user.delete({ where: { id: parsedId } });
    });
    invalidateUserStatus(parsedId);
    disconnectUserSockets(parsedId);
    await revokeAllSessions(parsedId);

    return res.json({ message: 'Xóa người dùng thành công.' });
  } catch (err) {
    if (err instanceof LastAdminError) {
      return res.status(400).json({ error: err.message });
    }
    if (isRecordNotFound(err)) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng này.' });
    }
    console.error('Lỗi xóa người dùng:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi xóa.' });
  }
};

// ─── Duyệt user (Shortcut cho phê duyệt nhanh) ──────────────────────────────
export const approveUser = async (req: Request, res: Response) => {
  const parsedId = parseId(req.params.id);
  if (parsedId === null) {
    return res.status(400).json({ error: 'ID nhân viên không hợp lệ.' });
  }

  try {
    const user = await prisma.user.update({
      where: { id: parsedId },
      data:  { approved: true },
      select: USER_SAFE_SELECT,
    });

    invalidateUserStatus(parsedId);

    return res.json({
      ...user,
      displayId: formatUserId(user.id)
    });
  } catch (err) {
    if (isRecordNotFound(err)) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng này.' });
    }
    console.error('Lỗi duyệt người dùng:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi duyệt người dùng.' });
  }
};

// ─── Đổi role user (Shortcut) ───────────────────────────────────────────────
export const changeRole = async (req: Request, res: Response) => {
  const parsedId = parseId(req.params.id);
  if (parsedId === null) {
    return res.status(400).json({ error: 'ID nhân viên không hợp lệ.' });
  }

  try {
    const { role } = validBody<ChangeRoleInput>(req);

    const user = await prisma.$transaction(async (tx) => {
      if (role !== 'admin') await assertKeepsAnAdmin(tx, parsedId);
      return tx.user.update({
        where: { id: parsedId },
        data:  { role },
        select: { id: true, name: true, email: true, role: true, approved: true }
      });
    });

    invalidateUserStatus(parsedId);

    return res.json({
      ...user,
      displayId: formatUserId(user.id)
    });
  } catch (err) {
    if (err instanceof LastAdminError) {
      return res.status(400).json({ error: err.message });
    }
    if (isRecordNotFound(err)) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng này.' });
    }
    console.error('Lỗi thay đổi vai trò người dùng:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi thay đổi vai trò.' });
  }
};

// ─── Danh sách nhóm quyền & Cập nhật quyền tính năng theo user ────────────────
export const getPermissionGroups = (_req: Request, res: Response) => {
  return res.json(PERMISSION_GROUPS);
};

export const updatePermissions = async (req: Request, res: Response) => {
  const parsedId = parseId(req.params.id);
  if (parsedId === null) {
    return res.status(400).json({ error: 'ID nhân viên không hợp lệ.' });
  }

  try {
    const { permissions } = validBody<UpdatePermissionsInput>(req);
    const unique = [...new Set(permissions)];

    const user = await prisma.user.update({
      where:  { id: parsedId },
      data:   { permissions: unique },
      select: USER_SAFE_SELECT,
    });

    invalidateUserStatus(parsedId);

    return res.json({
      ...user,
      displayId: formatUserId(user.id),
    });
  } catch (err) {
    if (isRecordNotFound(err)) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng này.' });
    }
    console.error('Lỗi cập nhật quyền người dùng:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi cập nhật quyền.' });
  }
};

/**
 * Đường DUY NHẤT để đặt lại mật khẩu.
 *
 * Độ mạnh của mật khẩu mới do `resetPasswordSchema` gác ở middleware validate,
 * nên hàm này chỉ còn lo hai việc: ai được phép đổi mật khẩu của ai, và dọn
 * sạch các phiên cũ sau khi đổi.
 */
export const resetPassword = async (req: AuthRequest, res: Response) => {
  const parsedId = parseId(req.params.id);
  if (parsedId === null) {
    return res.status(400).json({ error: 'ID nhân viên không hợp lệ.' });
  }

  if (!req.user) {
    return res.status(401).json({ error: 'Chưa xác thực' });
  }

  try {
    const { newPassword, currentPassword } = validBody<ResetPasswordInput>(req);

    const isSelf = req.user.id === parsedId;

    if (!isSelf && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này' });
    }

    const user = await prisma.user.findUnique({
      where:  { id: parsedId },
      select: { id: true, name: true, email: true, role: true, password: true },
    });
    if (!user) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng' });
    }

    // Đổi mật khẩu của CHÍNH MÌNH luôn phải qua mật khẩu hiện tại — kể cả quản
    // trị viên. Bản cũ miễn trừ cho admin (`req.user.role !== 'admin'`), nghĩa
    // là ai mượn được máy của admin đang mở phiên là đổi được mật khẩu ngay.
    if (isSelf) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Cần nhập mật khẩu hiện tại' });
      }

      const isMatch = await verifyPassword(currentPassword, user.password);
      if (!isMatch) {
        return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng' });
      }

      if (currentPassword === newPassword) {
        return res.status(400).json({ error: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
      }
    } else {
      // Quản trị viên đặt lại hộ người khác: không biết mật khẩu cũ là đúng
      // quy trình, nhưng vẫn phải chặn việc đặt trùng lại mật khẩu đang dùng.
      const isSame = await verifyPassword(newPassword, user.password);
      if (isSame) {
        return res.status(400).json({ error: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
      }
    }

    const changedAt = new Date();

    await prisma.user.update({
      where: { id: parsedId },
      data:  {
        password: await hashPassword(newPassword),
        password_changed_at: changedAt,
      },
    });

    // Bỏ bản đệm để lớp kiểm tra token trong middleware đọc được mốc mới ngay
    // ở request kế tiếp, thay vì đợi hết TTL 60 giây.
    invalidateUserStatus(parsedId);

    // Mốc `password_changed_at` vừa đặt làm vô hiệu MỌI token cũ — kể cả token
    // mà chính người dùng đang cầm. Nếu họ tự đổi mật khẩu của mình thì cấp
    // luôn token mới, để thao tác đổi mật khẩu không tự đá họ ra màn hình đăng
    // nhập. Các thiết bị khác vẫn bị đăng xuất, đúng như mong muốn.
    // Thu hồi mọi phiên (refresh token) của người này trên máy chủ
    await revokeAllSessions(parsedId);

    if (isSelf) {
      // Mở phiên mới cho thiết bị đang dùng: cookie mới + access token mới
      const token = await startSession(req, res, user.id);

      return res.json({
        message: 'Đã đổi mật khẩu thành công. Các thiết bị khác đã được đăng xuất.',
        token,
      });
    }

    return res.json({ message: 'Đã đặt lại mật khẩu thành công.' });
  } catch (err) {
    console.error('Lỗi đặt lại mật khẩu:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi đặt lại mật khẩu.' });
  }
};

// ─── Tải lên ảnh đại diện ──────────────────────────────────────────────────
export const uploadAvatar = async (req: AuthRequest, res: Response) => {
  const parsedId = parseId(req.params.id);
  if (parsedId === null) {
    return res.status(400).json({ error: 'ID nhân viên không hợp lệ.' });
  }

  if (!req.user) {
    return res.status(401).json({ error: 'Chưa xác thực.' });
  }

  if (req.user.role !== 'admin' && req.user.id !== parsedId) {
    return res.status(403).json({ error: 'Bạn không có quyền thay đổi ảnh đại diện của người khác.' });
  }

  const file = req.file;
  if (!file) {
    return res.status(400).json({ error: 'Vui lòng chọn hình ảnh đại diện.' });
  }

  if (!file.mimetype.startsWith('image/')) {
    return res.status(400).json({ error: 'Tệp tải lên phải là hình ảnh (JPEG, PNG, WebP, GIF).' });
  }

  try {
    const fileExt = file.originalname.split('.').pop() || 'png';
    const cleanExt = cleanFileNameForStorage(fileExt);
    const filePath = `avatars/user_${parsedId}_${Date.now()}.${cleanExt}`;

    const { error: uploadError } = await supabase.storage
      .from('attachments')
      .upload(filePath, file.buffer, {
        contentType: file.mimetype,
        cacheControl: '3600',
        upsert: true
      });

    if (uploadError) {
      console.error('Lỗi upload avatar lên Supabase:', uploadError);
      return res.status(500).json({ error: 'Không thể upload ảnh lên Cloud Storage.' });
    }

    const { data: { publicUrl } } = supabase.storage
      .from('attachments')
      .getPublicUrl(filePath);

    let updatedUser;
    try {
      updatedUser = await prisma.user.update({
        where: { id: parsedId },
        data: { avatar_url: publicUrl },
        select: USER_SAFE_SELECT,
      });
    } catch (dbErr) {
      await supabase.storage.from('attachments').remove([filePath]).catch((cleanErr) => {
        console.warn('Cảnh báo: Không thể dọn avatar tạm trên Supabase Storage:', cleanErr);
      });
      throw dbErr;
    }

    return res.json({
      message: 'Cập nhật ảnh đại diện thành công.',
      avatar_url: publicUrl,
      user: {
        ...updatedUser,
        displayId: formatUserId(updatedUser.id)
      }
    });
  } catch (err) {
    console.error('Lỗi cập nhật ảnh đại diện:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi cập nhật ảnh đại diện.' });
  }
};

