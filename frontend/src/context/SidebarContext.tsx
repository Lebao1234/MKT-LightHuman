import React, { createContext, useContext, useCallback, useEffect, useState, useSyncExternalStore } from 'react';

const STORAGE_KEY = 'sidebar_collapsed';

interface SidebarContextType {
  /** Thu gọn trên màn hình rộng (lưu localStorage). Trên màn hẹp luôn là false. */
  collapsed: boolean;
  /** Màn hình hẹp hơn breakpoint `lg` (1024px): sidebar thành ngăn kéo trượt. */
  isMobile: boolean;
  /** Ngăn kéo đang mở (chỉ có ý nghĩa khi isMobile). */
  mobileOpen: boolean;
  setMobileOpen: (value: boolean) => void;
  /** Màn rộng: thu gọn/mở rộng. Màn hẹp: mở/đóng ngăn kéo. */
  toggleSidebar: () => void;
  setCollapsed: (value: boolean) => void;
}

const MOBILE_QUERY = '(max-width: 1023.98px)';

const subscribeMobile = (onChange: () => void) => {
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
};
const getMobile = () => window.matchMedia(MOBILE_QUERY).matches;

const SidebarContext = createContext<SidebarContextType | undefined>(undefined);

const readStored = (): boolean => {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    // localStorage có thể bị chặn (private mode) — mặc định mở rộng sidebar
    return false;
  }
};

/**
 * Trạng thái thu gọn sidebar được chia sẻ giữa Sidebar và AppLayout.
 *
 * Trước đây mỗi component tự đọc localStorage và AppLayout phải setInterval
 * 300ms để dò thay đổi. Dùng context thì hai bên luôn đồng bộ tức thì và
 * không còn timer chạy nền suốt vòng đời trang.
 */
export const SidebarProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [collapsed, setCollapsedState] = useState<boolean>(readStored);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, String(collapsed));
    } catch {
      // Không lưu được thì bỏ qua, trạng thái vẫn đúng trong phiên hiện tại
    }
  }, [collapsed]);

  // Đồng bộ khi người dùng mở nhiều tab
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue !== null) {
        setCollapsedState(e.newValue === 'true');
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Màn hẹp: sidebar cố định 256px chiếm gần hết màn hình điện thoại (390px),
  // nên ở dưới `lg` nó chuyển thành ngăn kéo, mặc định đóng.
  const isMobile = useSyncExternalStore(subscribeMobile, getMobile, () => false);
  const [drawerOpen, setMobileOpen] = useState(false);
  // Quay lại màn rộng thì ngăn kéo coi như đóng (không cần effect reset state)
  const mobileOpen = isMobile && drawerOpen;

  const toggleSidebar = useCallback(() => {
    if (getMobile()) setMobileOpen(prev => !prev);
    else setCollapsedState(prev => !prev);
  }, []);
  const setCollapsed = useCallback((value: boolean) => setCollapsedState(value), []);

  return (
    <SidebarContext.Provider
      value={{ collapsed: !isMobile && collapsed, isMobile, mobileOpen, setMobileOpen, toggleSidebar, setCollapsed }}
    >
      {children}
    </SidebarContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useSidebar = () => {
  const context = useContext(SidebarContext);
  if (!context) {
    throw new Error('useSidebar phải được dùng trong SidebarProvider');
  }
  return context;
};
