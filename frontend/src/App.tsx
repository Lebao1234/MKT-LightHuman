import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, matchPath, useLocation } from 'react-router-dom';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import { SidebarProvider } from './context/SidebarContext';
import { ThemeProvider } from './components/ThemeProvider';
import { GlobalToast } from './components/GlobalToast';
import { FeedbackHost } from './components/common/FeedbackHost';
import { RouteFallback } from './components/RouteFallback';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ROLE, ALL_ROLES, hasAnyPermission, type PermissionKey } from './constants/roles';

/*
 * Mỗi màn hình là một chunk riêng, tải khi người dùng thực sự đi tới đó.
 *
 * Trước đây cả 15 trang đều import tĩnh ở đây, nên chỉ để hiện ô đăng nhập
 * trình duyệt đã phải tải xong mã của Lịch, Báo cáo, Tài nguyên, cộng toàn bộ
 * thư viện mà những trang đó kéo theo. Gói JavaScript đầu tiên vì thế là
 * khoảng 2.1MB cho một màn hình chỉ có hai ô nhập liệu.
 *
 * Hai trang xác thực để import tĩnh: chúng chính là màn hình đầu tiên người
 * dùng nhìn thấy, tách ra chỉ thêm một vòng tải mạng.
 */
import { Login } from './pages/Auth/Login';
import { Register } from './pages/Auth/Register';

const AdminDashboard     = lazy(() => import('./pages/Admin/Dashboard').then(m => ({ default: m.AdminDashboard })));
const TasksPage          = lazy(() => import('./pages/Tasks/TasksPage'));
const MyTasksPage        = lazy(() => import('./pages/Tasks/MyTasksPage'));
const TaskBoardPage      = lazy(() => import('./pages/Tasks/TaskBoardPage'));
const TaskCalendarPage   = lazy(() => import('./pages/Tasks/TaskCalendarPage'));
const TaskReportsPage    = lazy(() => import('./pages/Tasks/TaskReportsPage'));
const TasksByDuePage     = lazy(() => import('./pages/Tasks/TasksByDuePage'));
const UserProfilePage    = lazy(() => import('./pages/User/Profile'));
const AdminProfilePage   = lazy(() => import('./pages/Admin/Profile'));
const MediaOverview      = lazy(() => import('./pages/Media/OverviewPage'));
const ExecutiveDashboard = lazy(() => import('./pages/Executive/ExecutiveDashboardPage'));
const MonthlyReport      = lazy(() => import('./pages/Reports/MonthlyReportPage'));
const PostsPage          = lazy(() => import('./pages/Media/PostsPage'));
const PostNotebookPage   = lazy(() => import('./pages/Media/PostNotebookPage'));
const PostDetailPage     = lazy(() => import('./pages/Media/PostDetailPage'));
const MetricsPage        = lazy(() => import('./pages/Media/MetricsPage'));
const CampaignsPage      = lazy(() => import('./pages/Media/CampaignsPage'));
const CampaignDocPage    = lazy(() => import('./pages/Media/CampaignDocPage'));
const ChannelsPage       = lazy(() => import('./pages/Media/ChannelsPage'));
const KpisPage           = lazy(() => import('./pages/Media/KpisPage'));
const KpiPlanDocPage     = lazy(() => import('./pages/Media/KpiPlanDocPage'));
const SettingsPage       = lazy(() => import('./pages/Settings/SettingsPage').then(m => ({ default: m.SettingsPage })));
const ResourceHubPage    = lazy(() => import('./pages/Resources/ResourceHubPage').then(m => ({ default: m.ResourceHubPage })));
const RolesPage          = lazy(() => import('./pages/Admin/RolesPage'));
const ActivityLogPage    = lazy(() => import('./pages/Admin/ActivityLogPage'));
const CustomersPage      = lazy(() => import('./pages/Customers/CustomersPage'));
const NoAccessPage       = lazy(() => import('./pages/NoAccessPage'));

// Trang chủ = Bảng điều hành, chung cho cả team (mọi vai trò có quyền xem Truyền thông,
// vì số liệu lấy từ các báo cáo truyền thông). Ai không có quyền đó thì chuyển tới
// trang đầu tiên mình được vào.
const HomeRoute = () => {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (hasAnyPermission(user, ['media.view', 'media.manage'])) return <ExecutiveDashboard />;
  if (hasAnyPermission(user, ['tasks.view', 'tasks.team'])) return <Navigate to="/tasks/my-tasks" replace />;
  if (hasAnyPermission(user, ['resources.view', 'resources.manage'])) return <Navigate to="/resources" replace />;
  if (hasAnyPermission(user, ['customers.view', 'customers.manage'])) return <Navigate to="/customers" replace />;
  // Chưa có quyền module nào: nói rõ lý do thay vì âm thầm đẩy về Hồ sơ
  return <NoAccessPage />;
};

// Guard chuyển hướng theo role + quyền tính năng
const PrivateRoute = ({ children, allowedRoles, requiredPermissions }: { 
  children: React.ReactNode, 
  allowedRoles: string[],
  requiredPermissions?: PermissionKey[],
}) => {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  // Sai vai trò / thiếu quyền: giữ nguyên URL và giải thích, không đá ra đăng nhập
  // hay âm thầm chuyển trang (người dùng tưởng hệ thống lỗi).
  if (!allowedRoles.includes(user.role.toLowerCase())) return <NoAccessPage adminOnly />;
  if (requiredPermissions && !hasAnyPermission(user, requiredPermissions)) {
    return <NoAccessPage required={requiredPermissions} />;
  }
  return <>{children}</>;
};

// Chuẩn hoá các route động để Speed Insights gom nhóm chỉ số theo mẫu route
// thay vì tách lẻ theo từng ID bài đăng / chiến dịch / nhân sự.
const PARAMETERIZED_ROUTES = [
  '/media/posts/notebook',
  '/media/posts/:id',
  '/media/campaigns/:id/doc',
  '/kpis/plan/:userId',
] as const;

const SpeedInsightsTracker = () => {
  const { pathname } = useLocation();
  const routePattern =
    PARAMETERIZED_ROUTES.find((pattern) => matchPath(pattern, pathname)) ?? pathname;

  return <SpeedInsights route={routePattern} />;
};

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SocketProvider>
          <SidebarProvider>
          <ErrorBoundary>
          <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />

            {/* Trang chủ chỉ dành cho Admin */}
            {['/', '/dashboard', '/reports'].map((path) => (
              <Route key={path} path={path} element={<HomeRoute />} />
            ))}
            <Route path="/reports/monthly" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage']}>
                <MonthlyReport />
              </PrivateRoute>
            }/>
            {/* Link cũ của Bảng điều hành: nay chính là trang chủ */}
            <Route path="/executive" element={<Navigate to="/" replace />} />

            <Route path="/media" element={
              <PrivateRoute allowedRoles={[ROLE.ADMIN, ROLE.VIEWER]}>
                <MediaOverview />
              </PrivateRoute>
            }/>

            {/* Bài đăng gồm mọi loại nội dung (cả video/reel). Mục "Video" riêng đã bỏ:
                link cũ /media/videos chuyển sang Bài đăng lọc sẵn loại Video. */}
            <Route path="/media/posts" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage']}>
                <PostsPage />
              </PrivateRoute>
            }/>
            <Route path="/media/videos" element={<Navigate to="/media/posts?type=VIDEO" replace />} />
            <Route path="/media/posts/notebook" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage']}>
                <PostNotebookPage />
              </PrivateRoute>
            }/>
            <Route path="/media/posts/:id" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage']}>
                <PostDetailPage />
              </PrivateRoute>
            }/>
            <Route path="/media/metrics" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage']}>
                <MetricsPage />
              </PrivateRoute>
            }/>
            <Route path="/media/campaigns" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage']}>
                <CampaignsPage />
              </PrivateRoute>
            }/>
            <Route path="/media/campaigns/:id/doc" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage']}>
                <CampaignDocPage />
              </PrivateRoute>
            }/>
            <Route path="/media/channels" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage']}>
                <ChannelsPage />
              </PrivateRoute>
            }/>
            <Route path="/kpis" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage', 'media.kpi']}>
                <KpisPage />
              </PrivateRoute>
            }/>
            <Route path="/kpis/plan/:userId" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage', 'media.kpi']}>
                <KpiPlanDocPage />
              </PrivateRoute>
            }/>
            <Route path="/media/kpis" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['media.view', 'media.manage', 'media.kpi']}>
                <KpisPage />
              </PrivateRoute>
            }/>

            <Route path="/admin/dashboard" element={
              <PrivateRoute allowedRoles={[ROLE.ADMIN]}>
                <AdminDashboard />
              </PrivateRoute>
            }/>
            <Route path="/admin/roles" element={
              <PrivateRoute allowedRoles={[ROLE.ADMIN]}>
                <RolesPage />
              </PrivateRoute>
            }/>
            <Route path="/admin/activity" element={
              <PrivateRoute allowedRoles={[ROLE.ADMIN, ROLE.LEADER, ROLE.VIEWER]}>
                <ActivityLogPage />
              </PrivateRoute>
            }/>

            {/* Công việc: 6 trang con, khớp mục xổ xuống "Công việc" ở sidebar */}
            {([
              ['/tasks', <TasksPage />, ['tasks.view', 'tasks.team']],
              ['/tasks/by-due', <TasksByDuePage />, ['tasks.view', 'tasks.team']],
              ['/tasks/my-tasks', <MyTasksPage />, ['tasks.view', 'tasks.team']],
              ['/tasks/board', <TaskBoardPage />, ['tasks.view', 'tasks.team']],
              ['/tasks/calendar', <TaskCalendarPage />, ['tasks.view', 'tasks.team']],
              ['/tasks/reports', <TaskReportsPage />, ['tasks.team']],
            ] as const).map(([path, page, perms]) => (
              <Route key={path} path={path} element={
                <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={[...perms]}>{page}</PrivateRoute>
              }/>
            ))}

            <Route path="/resources" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['resources.view', 'resources.manage']}>
                <ResourceHubPage />
              </PrivateRoute>
            }/>

            <Route path="/customers" element={
              <PrivateRoute allowedRoles={ALL_ROLES} requiredPermissions={['customers.view', 'customers.manage']}>
                <CustomersPage />
              </PrivateRoute>
            }/>

            {/* Trang Lịch cũ đã gộp vào Công việc → Lịch */}
            <Route path="/calendar" element={<Navigate to="/tasks/calendar" replace />} />

            <Route path="/notifications" element={<Navigate to="/" replace />} />

            {/* Mỗi tab Cài đặt một đường dẫn; trang tự đọc tab từ URL */}
            {['/settings', '/settings/security', '/settings/appearance', '/settings/notifications', '/settings/team-reports'].map((path) => (
              <Route key={path} path={path} element={
                <PrivateRoute allowedRoles={ALL_ROLES}>
                  <SettingsPage />
                </PrivateRoute>
              }/>
            ))}

            <Route path="/user/profile" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <UserProfilePage />
              </PrivateRoute>
            }/>

            <Route path="/admin/profile" element={
              <PrivateRoute allowedRoles={[ROLE.ADMIN]}>
                <AdminProfilePage />
              </PrivateRoute>
            }/>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
          </ErrorBoundary>

          {/* Global toast hiện trên mọi trang */}
          <GlobalToast />
          <FeedbackHost />
          <SpeedInsightsTracker />
          </SidebarProvider>
        </SocketProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;