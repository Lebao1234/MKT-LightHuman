import { createHash, randomBytes, randomUUID } from 'crypto';
import type { CookieOptions, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { RefreshSession } from '../models/RefreshSession';
import { getUserStatus } from './userStatusCache';
import { HttpError } from './http';
import { MSG } from '../constants/messages';

/* ==========================================================================
   PHIÊN ĐĂNG NHẬP: ACCESS TOKEN + REFRESH TOKEN
   --------------------------------------------------------------------------
   • Access token  — JWT 15 phút, chỉ chứa id người dùng. Frontend giữ trong
     bộ nhớ (không localStorage), gửi qua header Authorization.
   • Refresh token — chuỗi ngẫu nhiên 384 bit trong cookie httpOnly (JS trên
     trang không đọc được), chỉ gửi tới /api/auth. Hạn 30 ngày, xoay vòng mỗi
     lần dùng, lưu băm ở MongoDB (models/RefreshSession) để thu hồi được.

   Đăng xuất / đổi mật khẩu / xoá tài khoản thu hồi phiên ngay trên máy chủ;
   access token đã phát ra còn sống tối đa 15 phút.
   ========================================================================== */

export const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const REFRESH_COOKIE = 'lh_rt';
const COOKIE_PATH = '/api/auth';

const jwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error(MSG.JWT_NOT_CONFIGURED);
  return secret;
};

// ─── ACCESS TOKEN ─────────────────────────────────────────────────────────────

/** Chỉ ký id + loại token. Tên, email, vai trò luôn đọc từ CSDL khi cần. */
export const signAccessToken = (userId: number): string =>
  jwt.sign({ id: userId, typ: 'access' }, jwtSecret(), { expiresIn: ACCESS_TOKEN_TTL });

export interface AccessClaims {
  id: number;
  iat?: number;
}

/** Giải mã access token; ném lỗi nếu sai chữ ký, hết hạn, hoặc không phải access token. */
export const verifyAccessToken = (token: string): AccessClaims => {
  const decoded = jwt.verify(token, jwtSecret()) as jwt.JwtPayload;
  // Token kiểu cũ (7 ngày, không có `typ`) không còn được nhận
  if (decoded.typ !== 'access') throw new Error('Không phải access token.');
  const id = Number(decoded.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Token thiếu định danh.');
  return { id, iat: typeof decoded.iat === 'number' ? decoded.iat : undefined };
};

// ─── COOKIE ───────────────────────────────────────────────────────────────────

/**
 * SameSite:
 *   - 'lax' (mặc định): frontend và API cùng site (cùng tên miền gốc, hoặc
 *     Vercel rewrite /api về backend). An toàn nhất.
 *   - 'none': frontend và API khác site (vd. *.vercel.app gọi *.onrender.com).
 *     Bắt buộc kèm Secure; Safari có thể chặn cookie bên thứ ba.
 */
const cookieOptions = (): CookieOptions => {
  const sameSite = (process.env.COOKIE_SAMESITE || 'lax').toLowerCase() as 'lax' | 'strict' | 'none';
  const secure = sameSite === 'none' || process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true';
  return { httpOnly: true, secure, sameSite, path: COOKIE_PATH };
};

const setRefreshCookie = (res: Response, raw: string) =>
  res.cookie(REFRESH_COOKIE, raw, { ...cookieOptions(), maxAge: REFRESH_TTL_MS });

export const clearRefreshCookie = (res: Response) => res.clearCookie(REFRESH_COOKIE, cookieOptions());

/** Đọc cookie mà không cần thêm thư viện cookie-parser. */
export const readRefreshCookie = (req: Request): string | null => {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === REFRESH_COOKIE) {
      const value = decodeURIComponent(part.slice(idx + 1).trim());
      return value || null;
    }
  }
  return null;
};

// ─── REFRESH SESSION ──────────────────────────────────────────────────────────

const hashToken = (raw: string) => createHash('sha256').update(raw).digest('hex');

const assertStore = () => {
  // 1 = connected. Không có MongoDB thì không có phiên — báo rõ thay vì treo.
  if (mongoose.connection.readyState !== 1) {
    throw new HttpError(503, 'Máy chủ phiên đăng nhập chưa sẵn sàng. Vui lòng thử lại sau.');
  }
};

const insertSession = async (req: Request, userId: number, familyId: string) => {
  const raw = randomBytes(48).toString('base64url');
  await RefreshSession.create({
    user_id:    userId,
    token_hash: hashToken(raw),
    family_id:  familyId,
    expires_at: new Date(Date.now() + REFRESH_TTL_MS),
    user_agent: req.headers['user-agent']?.slice(0, 300) ?? null,
    ip:         req.ip ?? null,
  });
  return raw;
};

/** Mở phiên mới (đăng nhập, đổi mật khẩu) và đặt cookie. Trả về access token. */
export const startSession = async (req: Request, res: Response, userId: number): Promise<string> => {
  assertStore();
  const raw = await insertSession(req, userId, randomUUID());
  setRefreshCookie(res, raw);
  return signAccessToken(userId);
};

// Hai tab cùng làm mới bằng một cookie: tab thua thấy phiên "đã bị xoay". Trong
// khoảng ngắn này coi là tranh chấp hợp lệ, KHÔNG phải token bị đánh cắp.
const ROTATION_GRACE_MS = 15_000;

export type RotateResult =
  | { status: 'ok'; userId: number; accessToken: string }
  /** Thua tranh chấp giữa các tab — cookie mới đã về trình duyệt, gọi lại là được */
  | { status: 'retry' }
  | { status: 'invalid' };

/**
 * Xoay vòng refresh token. `invalid` thì cookie đã bị xoá; `retry` thì cookie
 * được giữ nguyên để lần gọi kế tiếp dùng cookie mới do tab kia nhận về.
 */
export const rotateSession = async (req: Request, res: Response): Promise<RotateResult> => {
  const raw = readRefreshCookie(req);
  if (!raw) return { status: 'invalid' };
  assertStore();

  const session = await RefreshSession.findOne({ token_hash: hashToken(raw) });
  const fail = (): RotateResult => { clearRefreshCookie(res); return { status: 'invalid' }; };

  if (!session) return fail();

  // Vừa bị xoay bởi một tab khác của chính người dùng -> bảo client thử lại.
  if (
    session.revoked_at &&
    session.revoked_reason === 'rotated' &&
    Date.now() - session.revoked_at.getTime() < ROTATION_GRACE_MS
  ) {
    return { status: 'retry' };
  }

  // Token đã xoay từ lâu mà vẫn bị dùng lại => có bản sao bị đánh cắp. Thu hồi cả họ.
  if (session.revoked_at) {
    await RefreshSession.updateMany(
      { family_id: session.family_id, revoked_at: null },
      { $set: { revoked_at: new Date(), revoked_reason: 'reuse' } }
    );
    return fail();
  }
  if (session.expires_at.getTime() <= Date.now()) return fail();

  const status = await getUserStatus(session.user_id);
  if (!status) return fail();
  if (status.role !== 'admin' && !status.approved) return fail();
  // Phiên mở trước lần đổi mật khẩu gần nhất không được làm mới
  if (status.passwordChangedAt && session.created_at.getTime() < status.passwordChangedAt.getTime() - 1000) {
    return fail();
  }

  // Đánh dấu thu hồi có điều kiện: hai tab làm mới cùng lúc thì chỉ một tab thắng
  const claimed = await RefreshSession.updateOne(
    { _id: session._id, revoked_at: null },
    { $set: { revoked_at: new Date(), revoked_reason: 'rotated' } }
  );
  if (claimed.modifiedCount !== 1) return { status: 'retry' };

  const next = await insertSession(req, session.user_id, session.family_id);
  setRefreshCookie(res, next);
  return { status: 'ok', userId: session.user_id, accessToken: signAccessToken(session.user_id) };
};

/** Đăng xuất: thu hồi phiên của cookie hiện tại (nếu có) và xoá cookie. */
export const endSession = async (req: Request, res: Response) => {
  const raw = readRefreshCookie(req);
  clearRefreshCookie(res);
  if (!raw || mongoose.connection.readyState !== 1) return;
  await RefreshSession.updateOne(
    { token_hash: hashToken(raw), revoked_at: null },
    { $set: { revoked_at: new Date(), revoked_reason: 'logout' } }
  );
};

/** Thu hồi mọi phiên của một người (đổi mật khẩu, xoá tài khoản, bị huỷ duyệt). */
export const revokeAllSessions = async (userId: number) => {
  if (mongoose.connection.readyState !== 1) return;
  await RefreshSession.updateMany({ user_id: userId, revoked_at: null }, { $set: { revoked_at: new Date(), revoked_reason: 'revoked_all' } });
};
