import React, { useState, useRef, useEffect } from 'react';
import { hasAnyPermission, isAdminRole, isManagerRole, isViewerRole } from '../../constants/roles';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useSidebar } from '../../context/SidebarContext';
import {
  LayoutDashboard,
  Megaphone,
  ChevronDown,
  CalendarCheck,
  Settings,
  FolderKanban,
  Target,
  LogOut,
  User,
  Building2,
} from 'lucide-react';

import { BrandMark } from '../common/BrandMark';

type IconType = React.ComponentType<{ className?: string; strokeWidth?: number }>;

interface NavChild {
  title: string;
  path: string;
  /** `search` để phân biệt hai mục cùng trang (Bài đăng / Lịch nội dung) */
  activeCheck: (p: string, search: string) => boolean;
}

interface NavItem {
  title: string;
  path: string;
  icon: IconType;
  activeCheck: (p: string) => boolean;
  badgeCount?: number;
  /** Mục con hiện khi mở rộng (menu xổ xuống) */
  children?: NavChild[];
}

interface NavGroup {
  groupTitle: string;
  items: NavItem[];
}

// Lưu trạng thái đóng/mở của các dropdown vào localStorage
const NAV_OPEN_MENUS_KEY = 'lh_nav_open_menus';
const readOpenMenus = (): Record<string, boolean> => {
  try {
    const saved = localStorage.getItem(NAV_OPEN_MENUS_KEY);
    return saved ? JSON.parse(saved) : { '/media': true, '/tasks': true };
  } catch {
    return { '/media': true, '/tasks': true };
  }
};

export const Sidebar: React.FC = () => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { collapsed, isMobile, mobileOpen, setMobileOpen } = useSidebar();

  // Màn hẹp: chọn trang xong thì đóng ngăn kéo để thấy nội dung ngay
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, setMobileOpen]);

  useEffect(() => {
    if (!isMobile || !mobileOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobile, mobileOpen, setMobileOpen]);

  const drawerHidden = isMobile && !mobileOpen;

  // Quản lý trạng thái mở/đóng của nhiều dropdown
  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>(readOpenMenus);

  // Giữ scroll position của nav khi route thay đổi (tránh sidebar nhảy lên đầu)
  const navRef = useRef<HTMLElement>(null);
  const savedScrollRef = useRef<number>(0);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const onScroll = () => {
      savedScrollRef.current = nav.scrollTop;
    };
    nav.addEventListener('scroll', onScroll, { passive: true });
    return () => nav.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    nav.scrollTop = savedScrollRef.current;
  }, [location.pathname]);

  // Mục quản trị tài khoản chỉ dành cho admin (trưởng nhóm không có)
  const isAdmin = isAdminRole(user?.role);
  // Trang chủ + Tổng quan truyền thông: admin và Ban lãnh đạo (chỉ xem)
  const canOverview = isAdmin || isViewerRole(user?.role);
  // Nhật ký hoạt động: admin, trưởng nhóm, Ban lãnh đạo
  const canActivityLog = isManagerRole(user?.role) || isViewerRole(user?.role);

  const toggleDropdown = (path: string) => {
    setOpenMenus((prev) => {
      const updated = { ...prev, [path]: !prev[path] };
      try {
        localStorage.setItem(NAV_OPEN_MENUS_KEY, JSON.stringify(updated));
      } catch {
        /* Chế độ ẩn danh: bỏ qua */
      }
      return updated;
    });
  };

  const canMedia     = hasAnyPermission(user, ['media.view', 'media.manage']);
  const canKpi       = hasAnyPermission(user, ['media.view', 'media.manage', 'media.kpi']);
  const canTasks     = hasAnyPermission(user, ['tasks.view', 'tasks.team']);
  const canTaskTeam  = hasAnyPermission(user, ['tasks.team']);
  const canResources = hasAnyPermission(user, ['resources.view', 'resources.manage']);
  const canCustomers = hasAnyPermission(user, ['customers.view', 'customers.manage']);

  const navGroups: NavGroup[] = [
    ...(canMedia || canKpi
      ? [
          {
            groupTitle: 'Tổng quan',
            items: [
              // Trang chủ (Bảng điều hành) cho mọi người có quyền xem Truyền thông
              ...(canMedia
                ? [
                    {
                      title: 'Trang chủ',
                      path: '/',
                      icon: LayoutDashboard,
                      activeCheck: (p: string) => p === '/' || p === '/dashboard' || p === '/reports',
                    },
                  ]
                : []),
              ...(canMedia || isAdmin
                ? [
                    {
                      title: 'Truyền thông',
                      path: '/media',
                      icon: Megaphone,
                      activeCheck: (p: string) => p.startsWith('/media') && !p.startsWith('/media/kpis'),
                      children: [
                        ...(canOverview
                          ? [{ title: 'Tổng quan', path: '/media', activeCheck: (p: string) => p === '/media' }]
                          : []),
                        ...(canMedia
                          ? [
                              { title: 'Bài đăng', path: '/media/posts', activeCheck: (p: string, q: string) => p.startsWith('/media/posts') && !q.includes('view=calendar') },
                              { title: 'Lịch nội dung', path: '/media/posts?view=calendar', activeCheck: (p: string, q: string) => p === '/media/posts' && q.includes('view=calendar') },
                              { title: 'Số liệu', path: '/media/metrics', activeCheck: (p: string) => p === '/media/metrics' },
                              { title: 'Chiến dịch', path: '/media/campaigns', activeCheck: (p: string) => p === '/media/campaigns' },
                              { title: 'Kênh', path: '/media/channels', activeCheck: (p: string) => p === '/media/channels' },
                            ]
                          : []),
                      ],
                    },
                  ]
                : []),
              ...(canKpi
                ? [
                    {
                      title: 'Kế hoạch KPI',
                      path: '/kpis',
                      icon: Target,
                      activeCheck: (p: string) => p === '/kpis' || p === '/media/kpis',
                    },
                  ]
                : []),
            ],
          },
        ]
      : []),
    ...(canTasks
      ? [
          {
            groupTitle: 'Công việc',
            items: [
              {
                title: 'Công việc',
                path: '/tasks',
                icon: CalendarCheck,
                activeCheck: (p: string) => p.startsWith('/tasks'),
                children: [
                  { title: 'Danh sách', path: '/tasks', activeCheck: (p: string) => p === '/tasks' },
                  { title: 'Task theo hạn', path: '/tasks/by-due', activeCheck: (p: string) => p === '/tasks/by-due' },
                  { title: 'Việc của tôi', path: '/tasks/my-tasks', activeCheck: (p: string) => p === '/tasks/my-tasks' },
                  { title: 'Bảng Kanban', path: '/tasks/board', activeCheck: (p: string) => p === '/tasks/board' },
                  { title: 'Lịch công việc', path: '/tasks/calendar', activeCheck: (p: string) => p === '/tasks/calendar' },
                  ...(canTaskTeam ? [{ title: 'Báo cáo tiến độ', path: '/tasks/reports', activeCheck: (p: string) => p === '/tasks/reports' }] : []),
                ],
              },
            ],
          },
        ]
      : []),
    ...(canCustomers
      ? [
          {
            groupTitle: 'Khách hàng',
            items: [
              {
                title: 'Quản lý khách hàng',
                path: '/customers',
                icon: Building2,
                activeCheck: (p: string) => p.startsWith('/customers'),
              },
            ],
          },
        ]
      : []),
    ...(canResources
      ? [
          {
            groupTitle: 'Tài liệu',
            items: [
              {
                title: 'Tài nguyên thương hiệu',
                path: '/resources',
                icon: FolderKanban,
                activeCheck: (p: string) => p.startsWith('/resources'),
              },
            ],
          },
        ]
      : []),
    {
      groupTitle: 'Hệ thống',
      items: [
        {
          title: 'Cài đặt hệ thống',
          path: '/settings',
          icon: Settings,
          activeCheck: (p: string) => p.startsWith('/settings') || p.startsWith('/admin') || p === '/reports/monthly',
          children: [
            { title: 'Cài đặt chung', path: '/settings', activeCheck: (p: string) => p.startsWith('/settings') && p !== '/settings/security' },
            ...(isAdmin
              ? [
                  {
                    title: 'Quản trị người dùng',
                    path: '/admin/dashboard',
                    activeCheck: (p: string) => p === '/admin/dashboard',
                  },
                  {
                    title: 'Phân quyền & Vai trò',
                    path: '/admin/roles',
                    activeCheck: (p: string) => p === '/admin/roles',
                  },
                ]
              : []),
            // Báo cáo tháng (xuất PDF): ai xem được Truyền thông đều dùng được
            ...(canMedia
              ? [{ title: 'Báo cáo tháng', path: '/reports/monthly', activeCheck: (p: string) => p === '/reports/monthly' }]
              : []),
            ...(canActivityLog
              ? [{ title: 'Nhật ký hoạt động', path: '/admin/activity', activeCheck: (p: string) => p === '/admin/activity' }]
              : []),
            { title: 'Bảo mật & Tài khoản', path: '/settings/security', activeCheck: (p: string) => p === '/settings/security' },
          ],
        },
      ],
    },
  ];

  return (
    <>
    {isMobile && mobileOpen && (
      <div
        className="fixed inset-0 z-30 bg-[#0c0d10]/50 animate-fade-in"
        onClick={() => setMobileOpen(false)}
        aria-hidden
      />
    )}
    <aside
      id="app-sidebar"
      inert={drawerHidden}
      aria-hidden={drawerHidden || undefined}
      className={`fixed left-0 top-0 bottom-0 z-40 flex flex-col justify-between bg-panel transition-[width,transform] duration-200 ${
        collapsed ? 'w-20' : 'w-64'
      } ${isMobile ? (mobileOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full') : ''}`}
    >
      <div className="flex flex-col h-full overflow-hidden">
        {/* Logo */}
        <div className={`flex h-16 shrink-0 items-center justify-center mb-4 px-3 mt-4 ${collapsed ? 'px-0' : ''}`}>
          <Link to="/" aria-label="Light Human — Trang chủ" className="flex min-w-0 items-center">
            <BrandMark size={48} compact={collapsed} />
          </Link>
        </div>

        {/* Nhóm điều hướng */}
        <nav ref={navRef as React.RefObject<HTMLElement>} className="flex-1 space-y-5 overflow-y-auto px-3 pb-4 pt-2 custom-scrollbar" aria-label="Điều hướng chính">
          {navGroups.map((group) => (
            <div key={group.groupTitle} className="space-y-0.5">
              {!collapsed && (
                <div className="px-3 pb-1.5 text-xs font-medium text-fg-faint">
                  {group.groupTitle}
                </div>
              )}

              {group.items.map((item) => {
                const IconComp = item.icon;
                const isActive = item.activeCheck(location.pathname);
                const hasChildren = Boolean(item.children?.length);
                const isMenuOpen = openMenus[item.path] ?? false;
                
                // Đang đứng ở trang con thì dropdown đó luôn tự động mở
                const expanded = hasChildren && !collapsed && (isMenuOpen || isActive);

                const rowClass = `group relative flex h-9 w-full items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors duration-150 ${
                  isActive && !hasChildren
                    ? 'bg-brand-soft text-brand-text'
                    : isActive
                      ? 'text-brand-text hover:bg-raised'
                      : 'text-fg-body hover:bg-raised hover:text-fg'
                } ${collapsed ? 'justify-center px-0' : ''}`;

                const inner = (
                  <>
                    <IconComp
                      className={`h-4 w-4 shrink-0 transition-colors ${
                        isActive
                          ? 'text-brand-text'
                          : 'text-fg-subtle group-hover:text-fg'
                      }`}
                      strokeWidth={isActive ? 2 : 1.8}
                    />

                    {!collapsed && (
                      <span className="truncate leading-none">
                        {item.title}
                      </span>
                    )}

                    {hasChildren && !collapsed && (
                      <ChevronDown
                        className={`ml-auto h-3.5 w-3.5 text-fg-faint transition-transform duration-250 ease-out ${
                          expanded ? 'rotate-0' : '-rotate-90'
                        }`}
                      />
                    )}

                    {/* Số tin nhắn badge */}
                    {item.badgeCount && item.badgeCount > 0 ? (
                      <span
                        title={`${item.badgeCount} tin nhắn mới`}
                        className={`flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-2xs font-semibold text-white ${
                          collapsed ? 'absolute right-1.5 top-1.5' : 'ml-auto'
                        }`}
                      >
                        {item.badgeCount > 9 ? '9+' : item.badgeCount}
                      </span>
                    ) : null}

                    {/* Tooltip khi sidebar thu nhỏ */}
                    {collapsed && (
                      <span className="pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-control bg-fg px-2.5 py-1 text-xs font-medium text-canvas shadow-lg opacity-0 transition-opacity group-hover:opacity-100">
                        {item.title}
                      </span>
                    )}
                  </>
                );

                return (
                  <div key={item.title}>
                    {hasChildren && !collapsed ? (
                      <button
                        type="button"
                        onClick={() => toggleDropdown(item.path)}
                        aria-expanded={expanded}
                        className={rowClass}
                      >
                        {inner}
                      </button>
                    ) : (
                      <Link to={item.path} title={collapsed ? item.title : undefined} className={rowClass}>
                        {inner}
                      </Link>
                    )}

                    {/* HIỆU ỨNG TRƯỢT MƯỢT MÀ BẰNG CSS GRID ACCORDION */}
                    {hasChildren && !collapsed && (
                      <div
                        className={`grid transition-[grid-template-rows,opacity] duration-250 ease-out ${
                          expanded
                            ? 'grid-rows-[1fr] opacity-100'
                            : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                        }`}
                        aria-hidden={!expanded}
                      >
                        <div className="overflow-hidden">
                          <div className="ml-[22px] mt-0.5 space-y-0.5 border-l border-line pl-2.5 pt-0.5">
                            {item.children!.map((child) => {
                              const childActive = child.activeCheck(location.pathname, location.search);
                              return (
                                <Link
                                  key={child.path}
                                  to={child.path}
                                  tabIndex={expanded ? 0 : -1}
                                  aria-current={childActive ? 'page' : undefined}
                                  className={`flex h-8 items-center rounded-control px-2.5 text-[13px] transition-colors duration-150 ${
                                    childActive
                                      ? 'bg-brand-soft font-medium text-brand-text'
                                      : 'text-fg-subtle hover:bg-raised hover:text-fg'
                                  }`}
                                >
                                  {child.title}
                                </Link>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Thông tin tài khoản & Đăng xuất */}
        <div className="shrink-0 p-3">
          <div className="flex items-center gap-2.5 rounded-control p-1.5 transition-colors hover:bg-raised">
            <button
              onClick={() => navigate('/settings')}
              title="Cài đặt tài khoản"
              className={`flex min-w-0 flex-1 items-center gap-2.5 text-left ${
                collapsed ? 'justify-center' : ''
              }`}
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft text-xs font-semibold text-brand-text">
                {user?.avatar_url || user?.avatarUrl ? (
                  <img
                    src={user.avatar_url || user.avatarUrl}
                    alt={user.name}
                    className="h-full w-full object-cover"
                  />
                ) : user?.name ? (
                  (user.name.trim().split(/\s+/).pop() || user.name).charAt(0).toUpperCase()
                ) : (
                  <User className="h-4 w-4" />
                )}
              </div>

              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium leading-tight text-fg">
                    {user?.name || 'Tài khoản'}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-fg-subtle">
                    {user?.email || (isAdmin ? 'Quản trị viên' : 'Thành viên')}
                  </span>
                </div>
              )}
            </button>

            {!collapsed && (
              <button
                onClick={logout}
                title="Đăng xuất"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-fg-faint transition hover:bg-danger/10 hover:text-danger"
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.8} />
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
    </>
  );
};