import { createHash, createPublicKey, randomBytes, randomUUID, type JsonWebKey } from 'crypto';
import type { CookieOptions, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/db';
import { getUserStatus } from './userStatusCache';
import { MSG } from '../constants/messages';

/* ==========================================================================
   PHIÊN ĐĂNG NHẬP: ACCESS TOKEN + REFRESH TOKEN (PostgreSQL)
   --------------------------------------------------------------------------
   • Access token  — JWT 15 phút, chỉ chứa id người dùng. Frontend giữ trong
     bộ nhớ (không localStorage), gửi qua header Authorization.
     Hỗ trợ ký/xác thực bằng JWT_SECRET, SUPABASE_JWT_SECRET hoặc
     SUPABASE_SECRET_KEY, và xác thực token từ Supabase Auth qua SUPABASE_JWKS_URL.
   • Refresh token — chuỗi ngẫu nhiên 384 bit trong cookie httpOnly (JS trên
     trang không đọc được), chỉ gửi tới /api/auth. Hạn 30 ngày, xoay vòng mỗi
     lần dùng, lưu băm ở PostgreSQL (bảng refresh_sessions) để thu hồi được.
   ========================================================================== */

export const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const REFRESH_COOKIE = 'lh_rt';
const COOKIE_PATH = '/api/auth';

export const getJwtSecret = (): string | undefined =>
  process.env.JWT_SECRET?.trim() ||
  process.env.SUPABASE_JWT_SECRET?.trim() ||
  process.env.SUPABASE_SECRET_KEY?.trim() ||
  undefined;

const jwtSecret = (): string => {
  const secret = getJwtSecret();
  if (!secret || secret.length < 32) throw new Error(MSG.JWT_NOT_CONFIGURED);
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
  if (decoded.typ !== 'access') throw new Error('Không phải access token.');
  const id = Number(decoded.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Token thiếu định danh.');
  return { id, iat: typeof decoded.iat === 'number' ? decoded.iat : undefined };
};

// ─── SUPABASE JWKS FALLBACK ───────────────────────────────────────────────────
type CachedJwks = { fetchedAt: number; keys: Map<string, JsonWebKey> };
let jwksCache: CachedJwks | null = null;
const JWKS_TTL_MS = 10 * 60 * 1000;

const fetchJwksKeys = async (jwksUrl: string, force = false): Promise<Map<string, JsonWebKey>> => {
  if (!force && jwksCache && Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }
  const res = await fetch(jwksUrl);
  if (!res.ok) throw new Error(`Không tải được JWKS (${res.status})`);
  const body = (await res.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  const keys = new Map<string, JsonWebKey>();
  for (const k of body.keys ?? []) {
    if (k.kid) keys.set(k.kid, k);
  }
  jwksCache = { fetchedAt: Date.now(), keys };
  return keys;
};

/**
 * Xác thực JWT do Supabase Auth phát hành thông qua SUPABASE_JWKS_URL (RS256/ES256)
 * hoặc SUPABASE_JWT_SECRET (HS256), sau đó ánh xạ email về user trong bảng `users`.
 */
export const verifyAccessOrSupabaseToken = async (token: string): Promise<AccessClaims> => {
  try {
    return verifyAccessToken(token);
  } catch {
    // Thử xác thực như Supabase Auth JWT nếu có cấu hình JWKS hoặc SUPABASE_JWT_SECRET
  }

  let payload: jwt.JwtPayload | null = null;
  const header = jwt.decode(token, { complete: true })?.header;
  const jwksUrl = process.env.SUPABASE_JWKS_URL?.trim();

  if (jwksUrl && header?.kid) {
    let keys = await fetchJwksKeys(jwksUrl);
    let jwk = keys.get(header.kid);
    if (!jwk) {
      keys = await fetchJwksKeys(jwksUrl, true);
      jwk = keys.get(header.kid);
    }
    if (jwk) {
      const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
      payload = jwt.verify(token, publicKey) as jwt.JwtPayload;
    }
  } else if (process.env.SUPABASE_JWT_SECRET?.trim()) {
    payload = jwt.verify(token, process.env.SUPABASE_JWT_SECRET.trim()) as jwt.JwtPayload;
  }

  if (!payload || typeof payload.email !== 'string') {
    throw new Error('Token không hợp lệ hoặc đã hết hạn.');
  }

  const user = await prisma.user.findUnique({
    where:  { email: payload.email.toLowerCase() },
    select: { id: true },
  });
  if (!user) throw new Error('Tài khoản không tồn tại trong hệ thống.');

  return { id: user.id, iat: typeof payload.iat === 'number' ? payload.iat : undefined };
};

// ─── COOKIE ───────────────────────────────────────────────────────────────────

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

// ─── REFRESH SESSION (PostgreSQL) ─────────────────────────────────────────────

const hashToken = (raw: string) => createHash('sha256').update(raw).digest('hex');

const insertSession = async (req: Request, userId: number, familyId: string) => {
  const raw = randomBytes(48).toString('base64url');
  await prisma.refreshSession.create({
    data: {
      user_id:    userId,
      token_hash: hashToken(raw),
      family_id:  familyId,
      expires_at: new Date(Date.now() + REFRESH_TTL_MS),
      user_agent: req.headers['user-agent']?.slice(0, 300) ?? null,
      ip:         req.ip ?? null,
    },
  });
  return raw;
};

/** Mở phiên mới (đăng nhập, đổi mật khẩu) và đặt cookie. Trả về access token. */
export const startSession = async (req: Request, res: Response, userId: number): Promise<string> => {
  const raw = await insertSession(req, userId, randomUUID());
  setRefreshCookie(res, raw);
  return signAccessToken(userId);
};

const ROTATION_GRACE_MS = 15_000;

export type RotateResult =
  | { status: 'ok'; userId: number; accessToken: string }
  | { status: 'retry' }
  | { status: 'invalid' };

/**
 * Xoay vòng refresh token. `invalid` thì cookie đã bị xoá; `retry` thì cookie
 * được giữ nguyên để lần gọi kế tiếp dùng cookie mới do tab kia nhận về.
 */
export const rotateSession = async (req: Request, res: Response): Promise<RotateResult> => {
  const raw = readRefreshCookie(req);
  if (!raw) return { status: 'invalid' };

  const session = await prisma.refreshSession.findUnique({
    where: { token_hash: hashToken(raw) },
  });
  const fail = (): RotateResult => { clearRefreshCookie(res); return { status: 'invalid' }; };

  if (!session) return fail();

  if (
    session.revoked_at &&
    session.revoked_reason === 'rotated' &&
    Date.now() - session.revoked_at.getTime() < ROTATION_GRACE_MS
  ) {
    return { status: 'retry' };
  }

  if (session.revoked_at) {
    await prisma.refreshSession.updateMany({
      where: { family_id: session.family_id, revoked_at: null },
      data:  { revoked_at: new Date(), revoked_reason: 'reuse' },
    });
    return fail();
  }
  if (session.expires_at.getTime() <= Date.now()) return fail();

  const status = await getUserStatus(session.user_id);
  if (!status) return fail();
  if (status.role !== 'admin' && !status.approved) return fail();
  if (status.passwordChangedAt && session.created_at.getTime() < status.passwordChangedAt.getTime() - 1000) {
    return fail();
  }

  const claimed = await prisma.refreshSession.updateMany({
    where: { id: session.id, revoked_at: null },
    data:  { revoked_at: new Date(), revoked_reason: 'rotated' },
  });
  if (claimed.count !== 1) return { status: 'retry' };

  const next = await insertSession(req, session.user_id, session.family_id);
  setRefreshCookie(res, next);
  return { status: 'ok', userId: session.user_id, accessToken: signAccessToken(session.user_id) };
};

/** Đăng xuất: thu hồi phiên của cookie hiện tại (nếu có) và xoá cookie. */
export const endSession = async (req: Request, res: Response) => {
  const raw = readRefreshCookie(req);
  clearRefreshCookie(res);
  if (!raw) return;
  await prisma.refreshSession.updateMany({
    where: { token_hash: hashToken(raw), revoked_at: null },
    data:  { revoked_at: new Date(), revoked_reason: 'logout' },
  });
};

/** Thu hồi mọi phiên của một người (đổi mật khẩu, xoá tài khoản, bị huỷ duyệt). */
export const revokeAllSessions = async (userId: number) => {
  await prisma.refreshSession.updateMany({
    where: { user_id: userId, revoked_at: null },
    data:  { revoked_at: new Date(), revoked_reason: 'revoked_all' },
  });
};
