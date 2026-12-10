import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { User } from '../types';

/* ==========================================================================
   AXIOS CLIENT DUY NHẤT CỦA ỨNG DỤNG
   --------------------------------------------------------------------------
   Phiên đăng nhập gồm hai phần (xem backend/src/helpers/session.ts):
   • Access token 15 phút — CHỈ giữ trong biến bộ nhớ dưới đây. Không ghi vào
     localStorage nữa: script lạ chạy được trên trang (XSS) không đọc lại được
     token từ ổ đĩa, và token tự mất khi đóng tab.
   • Refresh token — cookie httpOnly do máy chủ đặt, JS không đọc được. Trình
     duyệt tự gửi nó tới /api/auth/refresh (cần withCredentials).

   Hết hạn access token -> interceptor tự làm mới một lần rồi gửi lại request.
   ========================================================================== */

// Đọc API URL theo môi trường (dev/prod) từ biến môi trường Vite hoặc fallback về localhost:5000
const API_URL =
  (import.meta.env.PROD
    ? import.meta.env.VITE_PROD_API_URL || import.meta.env.VITE_API_URL
    : import.meta.env.VITE_DEV_API_URL || import.meta.env.VITE_API_URL) ||
  'http://localhost:5000/api';

/**
 * Các API đọc/ghi cookie phiên (đăng nhập, làm mới, đăng xuất, đổi mật khẩu) phải
 * đi qua CÙNG domain với trang. Frontend (vercel.app) và API (onrender.com) khác
 * domain thì cookie bị coi là cookie bên thứ ba — Safari/iPhone, Chrome ẩn danh…
 * chặn, nên đóng trình duyệt mở lại là mất đăng nhập. Trên production chúng đi
 * qua `/api` của chính trang, Vercel chuyển tiếp sang backend (vercel.json).
 * Các API còn lại vẫn gọi thẳng backend bằng access token, không cần cookie.
 */
const AUTH_URL =
  import.meta.env.VITE_AUTH_URL || (import.meta.env.PROD ? '/api' : API_URL);
const usesSessionCookie = (url = '') => url.startsWith('/auth/') || /^\/users\/\d+\/reset-password/.test(url);

// Header bắt buộc cho /auth/refresh và /auth/logout (chống CSRF, xem middlewares/csrf.ts)
const COMMON_HEADERS = { 'X-Requested-With': 'XMLHttpRequest' };

let accessToken: string | null = null;
export const getAccessToken = () => accessToken;
export const setAccessToken = (token: string | null) => { accessToken = token; };

const SESSION_HINT_KEY = 'lh_has_session';
export const hasSessionHint = (): boolean => {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return true;
  }
};
export const setSessionHint = (active: boolean) => {
  try {
    if (active) localStorage.setItem(SESSION_HINT_KEY, '1');
    else localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    /* chế độ ẩn danh chặn storage: bỏ qua */
  }
};

// AuthContext đăng ký hàm này để đưa người dùng về màn đăng nhập khi phiên chết
let onSessionLost: (() => void) | null = null;
export const setSessionLostHandler = (fn: (() => void) | null) => { onSessionLost = fn; };

const api = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json', ...COMMON_HEADERS },
});

// ─── LÀM MỚI PHIÊN ────────────────────────────────────────────────────────────

export interface SessionPayload {
  token: string;
  user: User;
}

const callRefresh = async (): Promise<SessionPayload | null> => {
  // Dùng axios thuần (không qua interceptor của `api`) để không tự gọi lại chính mình
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await axios.post<SessionPayload>(`${AUTH_URL}/auth/refresh`, null, {
        withCredentials: true,
        headers: COMMON_HEADERS,
      });
      accessToken = res.data.token;
      setSessionHint(true);
      return res.data;
    } catch (err) {
      // 409: tab khác vừa xoay cookie — cookie mới đã về, thử lại một lần
      if (err instanceof AxiosError && err.response?.status === 409 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      accessToken = null;
      setSessionHint(false);
      return null;
    }
  }
  return null;
};

let inflight: Promise<SessionPayload | null> | null = null;

/**
 * Đổi cookie refresh lấy access token mới. Gom mọi lời gọi đồng thời trong
 * một tab thành một request, và xếp hàng giữa các tab bằng Web Locks (nếu
 * trình duyệt có) để hai tab không cùng xoay một cookie.
 */
export const refreshSession = (): Promise<SessionPayload | null> => {
  if (!inflight) {
    const run = () => callRefresh();
    const locked: Promise<SessionPayload | null> =
      typeof navigator !== 'undefined' && navigator.locks
        ? (async () => await navigator.locks.request('lh-session-refresh', run))()
        : run();
    inflight = locked.finally(() => { inflight = null; });
  }
  return inflight;
};

/** Thu hồi phiên trên máy chủ. Lỗi mạng cũng không chặn việc đăng xuất ở máy. */
export const logoutSession = async () => {
  setSessionHint(false);
  try {
    await axios.post(`${AUTH_URL}/auth/logout`, null, { withCredentials: true, headers: COMMON_HEADERS });
  } catch {
    /* vẫn xoá phiên phía trình duyệt */
  } finally {
    accessToken = null;
  }
};

// ─── INTERCEPTOR ──────────────────────────────────────────────────────────────

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  if (usesSessionCookie(config.url)) config.baseURL = AUTH_URL;
  return config;
});

type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean };

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config as RetriableConfig | undefined;
    const url = config?.url ?? '';
    const isAuthCall = /\/auth\/(login|register|refresh|logout)/.test(url);

    if (error.response?.status === 401 && config && !config._retried && !isAuthCall) {
      config._retried = true;
      const session = await refreshSession();
      if (session) {
        config.headers.Authorization = `Bearer ${session.token}`;
        return api(config);
      }
      onSessionLost?.();
    }
    return Promise.reject(error);
  }
);

export default api;

export { API_URL };
