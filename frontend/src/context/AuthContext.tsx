import React, { createContext, useContext, useState, useCallback, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { User } from '../types';
import { hasSessionHint, logoutSession, refreshSession, setAccessToken, setSessionHint, setSessionLostHandler } from '../services/api';

/* ==========================================================================
   PHIÊN ĐĂNG NHẬP PHÍA TRÌNH DUYỆT
   --------------------------------------------------------------------------
   Không còn đọc / ghi token hay hồ sơ người dùng ở localStorage. Khi mở app,
   gọi /auth/refresh một lần: cookie httpOnly còn hạn thì nhận lại access token
   + hồ sơ mới nhất từ máy chủ; hết hạn thì về màn đăng nhập.
   Access token nằm trong services/api.ts (bộ nhớ), không đưa vào React state —
   nó đổi mỗi 15 phút và không thành phần nào cần render lại vì điều đó.
   ========================================================================== */

interface AuthContextType {
  user: User | null;
  /** true trong lúc khôi phục phiên khi mới mở app */
  loading: boolean;
  login: (token: string, userData: User) => void;
  /** Thay access token mà không điều hướng — dùng sau khi tự đổi mật khẩu. */
  replaceToken: (token: string) => void;
  logout: () => void;
  updateUser: (userData: Partial<User>) => void;
}

// Khoá của bản CRM cũ: token 7 ngày nằm trên ổ đĩa — dọn đi ở lần mở đầu tiên
const LEGACY_KEYS = ['crm_token', 'crm_user'];

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const clearPrivateStorage = useCallback(() => {
    try {
      localStorage.removeItem('sid_user_phone');
    } catch {
      /* chế độ ẩn danh chặn storage: bỏ qua */
    }
  }, []);

  // Khôi phục phiên từ cookie refresh khi mở app / tải lại trang
  useEffect(() => {
    try {
      LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
    } catch {
      /* chế độ ẩn danh chặn storage: bỏ qua */
    }
    if (!hasSessionHint()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUser(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    refreshSession().then((session) => {
      if (cancelled) return;
      setUser(session?.user ?? null);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  // Phiên chết giữa chừng (refresh thất bại) -> về màn đăng nhập
  useEffect(() => {
    setSessionLostHandler(() => {
      setAccessToken(null);
      queryClient.clear();
      clearPrivateStorage();
      setUser(null);
      navigate('/login', { replace: true });
    });
    return () => setSessionLostHandler(null);
  }, [navigate, queryClient, clearPrivateStorage]);

  const login = useCallback((newToken: string, userData: User) => {
    queryClient.clear();
    setAccessToken(newToken);
    setSessionHint(true);
    setUser(userData);
    // Mọi vai trò vào Trang chủ; quản trị người dùng nằm trong menu Cài đặt
    navigate('/', { replace: true });
  }, [navigate, queryClient]);

  /**
   * Đổi mật khẩu của chính mình thu hồi mọi phiên; máy chủ mở phiên mới cho
   * thiết bị đang dùng (cookie mới) và trả access token mới trong response.
   */
  const replaceToken = useCallback((newToken: string) => {
    setAccessToken(newToken);
  }, []);

  const logout = useCallback(() => {
    // Xoá phiên và cache ở máy ngay, thu hồi trên máy chủ chạy nền
    queryClient.clear();
    clearPrivateStorage();
    setUser(null);
    void logoutSession();
    navigate('/login', { replace: true });
  }, [navigate, queryClient, clearPrivateStorage]);

  const updateUser = useCallback((userData: Partial<User>) => {
    setUser((prev) => (prev ? { ...prev, ...userData } : prev));
  }, []);

  const contextValue = useMemo(
    () => ({ user, loading, login, replaceToken, logout, updateUser }),
    [user, loading, login, replaceToken, logout, updateUser]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {loading ? (
        <div className="flex min-h-dvh items-center justify-center bg-canvas" role="status" aria-label="Đang khôi phục phiên đăng nhập">
          <span className="h-6 w-6 animate-spin rounded-full border-2 border-line border-t-brand" />
        </div>
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth phải được dùng trong AuthProvider');
  }
  return context;
};
