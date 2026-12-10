import { Request, Response } from 'express';
import {prisma} from '../config/db';
import { AuthRequest } from '../middlewares/auth';
import { MSG } from '../constants/messages';
import { fakeVerify, hashPassword, verifyPassword } from '../helpers/password';
import { validBody } from '../middlewares/validate';
import type { LoginInput, RegisterInput } from '../schemas/auth';
import { formatUserId } from '../helpers/parseId';
import { endSession, rotateSession, startSession } from '../helpers/session';
import { HttpError } from '../helpers/http';
import { DEFAULT_USER_PERMISSIONS } from '../helpers/permissions';

/** Thông tin người dùng trả về cho frontend sau đăng nhập / làm mới phiên. */
const publicUserSelect = {
  id: true, name: true, email: true, role: true, approved: true, permissions: true, avatar_url: true,
} as const;

type PublicUserRow = { id: number; name: string | null; email: string | null; role: string; approved: boolean; permissions: string[]; avatar_url: string | null };

const toPublicUser = (u: PublicUserRow) => ({
  id:          u.id,
  displayId:   formatUserId(u.id),
  name:        u.name,
  email:       u.email,
  role:        u.role,
  approved:    u.approved,
  permissions: u.permissions,
  avatar_url:  u.avatar_url,
});

// ─── REGISTER ─────────────────────────────────────────────────────────────────
// Luôn trả CÙNG một câu trả lời, dù email đã có tài khoản hay chưa. Bản cũ báo
// "Email đã được sử dụng", nên ai cũng dò được email nào đang có tài khoản.
// Nhánh email trùng vẫn băm mật khẩu để thời gian phản hồi như nhau.
export const register = async (req: Request, res: Response) => {
  const { name, email, password } = validBody<RegisterInput>(req);

  try {
    const hashedPassword = await hashPassword(password);
    const existingUser = await prisma.user.findFirst({ where: { email }, select: { id: true } });

    if (!existingUser) {
      await prisma.user.create({
        data: {
          name,
          email,
          password: hashedPassword,
          role: 'user', // luôn là 'user' — admin phải do admin khác cấp
          // Vẫn chờ admin duyệt mới đăng nhập được; duyệt xong là có sẵn quyền cơ bản
          permissions: DEFAULT_USER_PERMISSIONS,
        },
      });
    }

    return res.status(202).json({ message: MSG.REGISTER_RECEIVED });
  } catch (err) {
    console.error('Lỗi đăng ký:', err);
    return res.status(500).json({ error: MSG.SYSTEM_ERROR });
  }
};

// ─── LOGIN ────────────────────────────────────────────────────────────────────

export const login = async (req: Request, res: Response) => {
  const { email: loginIdentifier, password } = validBody<LoginInput>(req);

  try {
    const user = await prisma.user.findFirst({
      where: {
        email: loginIdentifier
      }
    });

    // Email không tồn tại vẫn phải tốn đúng lượng thời gian của một lần đối
    // chiếu thật, nếu không thì đo thời gian phản hồi là dò ra được tài khoản
    // nào đang tồn tại.
    if (!user) {
      await fakeVerify(password);
      return res.status(401).json({ error: MSG.LOGIN_WRONG });
    }

    const isMatch = await verifyPassword(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: MSG.LOGIN_WRONG });
    }

    // Tài khoản chưa duyệt thì KHÔNG cấp token. Bản cũ vẫn ký và trả token về,
    // rồi trông chờ trình duyệt tự nguyện không dùng nó — mà token đó có thật,
    // hạn bảy ngày, và mở được những route chỉ gắn `authenticateToken`.
    if (user.role !== 'admin' && !user.approved) {
      return res.status(403).json({ error: MSG.LOGIN_PENDING });
    }

    // Mở phiên: refresh token vào cookie httpOnly, access token 15 phút trả về body
    const token = await startSession(req, res, user.id);

    return res.json({ message: MSG.LOGIN_SUCCESS, token, user: toPublicUser(user) });
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error('Lỗi đăng nhập:', err);
    return res.status(500).json({ error: MSG.SYSTEM_ERROR });
  }
};

// ─── REFRESH ──────────────────────────────────────────────────────────────────
// Đổi refresh token (cookie) lấy access token mới, đồng thời xoay vòng cookie.
// Frontend gọi khi mở app (khôi phục phiên) và khi access token hết hạn.
export const refresh = async (req: Request, res: Response) => {
  const result = await rotateSession(req, res);
  if (result.status === 'retry') return res.status(409).json({ error: 'Phiên vừa được làm mới ở tab khác.', retry: true });
  if (result.status === 'invalid') return res.status(401).json({ error: MSG.SESSION_EXPIRED });

  const user = await prisma.user.findUnique({ where: { id: result.userId }, select: publicUserSelect });
  if (!user) return res.status(401).json({ error: MSG.SESSION_EXPIRED });

  return res.json({ token: result.accessToken, user: toPublicUser(user) });
};

// ─── LOGOUT ───────────────────────────────────────────────────────────────────
// Thu hồi phiên trên máy chủ (không chỉ xoá ở trình duyệt).
export const logout = async (req: Request, res: Response) => {
  await endSession(req, res);
  return res.status(204).end();
};

// ─── GET PROFILE (chỉ trả về thông tin của chính mình) ───────────────────────

export const getProfile = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: MSG.UNAUTHORIZED });

  try {
    // Lấy đúng profile của người đang đăng nhập, không phải tất cả users
    const profile = await prisma.user.findUnique({
      where:  { id: user.id },
      select: { id: true, name: true, email: true, role: true, permissions: true, avatar_url: true }
    });

    return res.json(profile);
  } catch (err) {
    console.error('Lỗi lấy profile:', err);
    return res.status(500).json({ error: MSG.SYSTEM_ERROR });
  }
};