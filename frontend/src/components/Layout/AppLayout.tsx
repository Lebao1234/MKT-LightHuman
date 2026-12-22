import React from 'react';
import { Sidebar } from './Sidebar';
import { NotificationBell } from '../NotificationBell';
import { TaskDock } from './TaskDock';
import { useTheme } from '../ThemeProvider';
import { useSidebar } from '../../context/SidebarContext';
import { Sun, Moon, Search, PanelLeftClose, PanelLeftOpen, Menu, Eye } from 'lucide-react';
import { useReadOnly } from '../../hooks/useReadOnly';
import { useLocation, useNavigate } from 'react-router-dom';

interface AppLayoutProps {
  children: React.ReactNode;
}

// Tên trang hiển thị bên trái thanh trên cùng, thay cho việc lặp lại
// tên tài khoản (đã có ở đáy sidebar). Sắp xếp từ cụ thể → tổng quát.
const ROUTE_TITLES: readonly [string, string][] = [
  ['/reports/monthly', 'Báo cáo tháng'],
  ['/kpis',            'Kế hoạch KPI'],
  ['/media/posts/notebook', 'Sổ bài đăng'],
  ['/media/posts',     'Bài đăng'],
  ['/media/metrics',   'Số liệu'],
  ['/media/campaigns', 'Chiến dịch'],
  ['/media/channels',  'Kênh truyền thông'],
  ['/media/kpis',      'Kế hoạch KPI'],
  ['/media',           'Truyền thông'],
  ['/admin/dashboard', 'Quản trị người dùng'],
  ['/admin/roles',     'Phân quyền & Vai trò'],
  ['/tasks/by-due',    'Task theo hạn'],
  ['/tasks/my-tasks',  'Việc của tôi'],
  ['/tasks/board',     'Bảng Kanban'],
  ['/tasks/calendar',  'Lịch công việc'],
  ['/tasks/reports',   'Báo cáo tiến độ'],
  ['/tasks',           'Công việc'],
  ['/resources',       'Tài nguyên thương hiệu'],
  ['/settings',        'Cài đặt'],
];

const pageTitle = (pathname: string): string =>
  ROUTE_TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ??
  (pathname.includes('profile') ? 'Hồ sơ cá nhân' : 'Trang chủ');

export const AppLayout: React.FC<AppLayoutProps> = ({ children }) => {
  const { theme, toggleTheme } = useTheme();
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const location = useLocation();
  const { collapsed, toggleSidebar, isMobile, mobileOpen } = useSidebar();

  const isDark = theme === 'dark' || theme === 'luxury-dark';

  return (
    // Khung ngoài cùng mang màu của sidebar; phần nội dung là một tấm bo góc
    // đặt lùi vào trong 8px. Nhờ vậy chỗ sidebar gặp nội dung là một góc bo liền
    // mạch thay cho hai đường kẻ cắt nhau thành góc vuông. Cuộn dọc diễn ra bên
    // trong <main>, nên góc bo và thanh trên cùng luôn đứng yên.
    <div className="flex h-dvh overflow-hidden bg-panel font-sans text-fg transition-colors">
      <a href="#main-content" className="skip-link">Bỏ qua tới nội dung chính</a>
      <Sidebar />

      <div className={`flex min-w-0 flex-1 flex-col p-0 transition-[margin] duration-200 lg:py-2 lg:pr-2 ${collapsed ? 'lg:ml-20' : 'lg:ml-64'}`}>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-line bg-canvas lg:rounded-card lg:border">
          {/* Thanh trên cùng */}
          <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-3 sm:px-4 lg:px-6">
            {isMobile ? (
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Mở menu điều hướng"
                aria-expanded={mobileOpen}
                aria-controls="app-sidebar"
                className="-ml-1 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-control text-fg-muted transition hover:bg-raised hover:text-fg"
              >
                <Menu className="h-5 w-5" strokeWidth={1.8} />
              </button>
            ) : (
              <button
                type="button"
                onClick={toggleSidebar}
                title={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
                aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
                className="-ml-1 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-control text-fg-subtle transition hover:bg-raised hover:text-fg"
              >
                {collapsed
                  ? <PanelLeftOpen className="h-[18px] w-[18px]" strokeWidth={1.7} />
                  : <PanelLeftClose className="h-[18px] w-[18px]" strokeWidth={1.7} />}
              </button>
            )}

            <div className="min-w-0 truncate text-md font-semibold text-fg">{pageTitle(location.pathname)}</div>

            <div className="ml-1 hidden h-5 w-px bg-line sm:block" />

            <div className="relative ml-1 hidden w-[320px] sm:block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" strokeWidth={1.9} />
              <input
                type="text"
                placeholder="Tìm bài đăng, video…"
                defaultValue={new URLSearchParams(location.search).get('search') ?? ''}
                aria-label="Tìm bài đăng"
                className="h-9 w-full rounded-control border border-line bg-canvas pl-8 pr-3 text-sm
                  text-fg placeholder-fg-faint transition hover:border-line-strong"
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  const target = e.currentTarget.value.trim();
                  navigate(target ? `/media/posts?search=${encodeURIComponent(target)}` : '/media/posts');
                }}
              />
            </div>

            <div className="ml-auto flex items-center gap-2">
              {readOnly && (
                <span
                  className="hidden items-center gap-1.5 rounded-full border border-brand/30 bg-brand-soft px-3 py-1 text-xs font-medium text-brand-text sm:inline-flex"
                  title="Tài khoản Ban lãnh đạo: xem được mọi thứ của team, không thêm, sửa hay xoá dữ liệu"
                >
                  <Eye className="h-3.5 w-3.5" /> Chế độ xem
                </span>
              )}
              <button
                onClick={toggleTheme}
                title={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
                aria-label={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
                className="flex h-9 w-9 items-center justify-center rounded-control border border-line
                  bg-surface text-fg-muted transition hover:border-line-strong hover:text-fg"
              >
                {isDark ? <Sun className="h-4 w-4" strokeWidth={1.7} /> : <Moon className="h-4 w-4" strokeWidth={1.7} />}
              </button>

              <NotificationBell />
            </div>
          </header>

          <main id="main-content" tabIndex={-1} className="custom-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pt-5 pb-24 sm:px-5 sm:pt-6 lg:px-7 focus:outline-none">
            {/* Giới hạn bề rộng để màn hình rất rộng không kéo bảng và biểu đồ ra quá mức đọc được */}
            <div className="mx-auto w-full max-w-[1560px]">{children}</div>
          </main>
        </div>
      </div>

      <TaskDock />
    </div>
  );
};
