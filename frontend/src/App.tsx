import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import { SidebarProvider } from './context/SidebarContext';
import { ThemeProvider } from './components/ThemeProvider';
import { GlobalToast } from './components/GlobalToast';
import { FeedbackHost } from './components/common/FeedbackHost';
import { RouteFallback } from './components/RouteFallback';
import { ROLE, ALL_ROLES } from './constants/roles';

/*
 * Mỗi màn hình là một chunk riêng, tải khi người dùng thực sự đi tới đó.
 *
 * Trước đây cả 15 trang đều import tĩnh ở đây, nên chỉ để hiện ô đăng nhập
 * trình duyệt đã phải tải xong mã của Chat, Lịch, Email, Báo cáo, cộng toàn bộ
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
const PostsPage          = lazy(() => import('./pages/Media/PostsPage'));
const PostDetailPage     = lazy(() => import('./pages/Media/PostDetailPage'));
const MetricsPage        = lazy(() => import('./pages/Media/MetricsPage'));
const CampaignsPage      = lazy(() => import('./pages/Media/CampaignsPage'));
const ChannelsPage       = lazy(() => import('./pages/Media/ChannelsPage'));
const KpisPage           = lazy(() => import('./pages/Media/KpisPage'));
const AdminToolsPage     = lazy(() => import('./pages/Media/AdminToolsPage'));
const SettingsPage       = lazy(() => import('./pages/Settings/SettingsPage').then(m => ({ default: m.SettingsPage })));
const ResourceHubPage    = lazy(() => import('./pages/Resources/ResourceHubPage').then(m => ({ default: m.ResourceHubPage })));
const NotesPage          = lazy(() => import('./pages/Notes/NotesPage'));
const FileLibraryPage    = lazy(() => import('./pages/Resources/FileLibraryPage'));
const RolesPage          = lazy(() => import('./pages/Admin/RolesPage'));

// Guard chuyển hướng theo role
const PrivateRoute = ({ children, allowedRoles }: { 
  children: React.ReactNode, 
  allowedRoles: string[] 
}) => {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  // Sai quyền (user thường mở trang admin) thì về trang chủ, không đá ra màn hình đăng nhập
  if (!allowedRoles.includes(user.role.toLowerCase())) return <Navigate to="/" replace />;
  return <>{children}</>;
};

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SocketProvider>
          <SidebarProvider>
          <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />

            {/* Trang chủ là Tổng quan truyền thông. /dashboard và /reports giữ lại
                để link cũ không gãy. */}
            {['/', '/dashboard', '/reports', '/media'].map((path) => (
              <Route key={path} path={path} element={
                <PrivateRoute allowedRoles={ALL_ROLES}>
                  <MediaOverview />
                </PrivateRoute>
              }/>
            ))}

            {/* Bài đăng và Video là cùng một trang, khác bộ lọc loại nội dung.
                `key` để đổi qua lại giữa hai mục thì trang dựng lại từ đầu. */}
            <Route path="/media/posts" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <PostsPage key="all" variant="all" />
              </PrivateRoute>
            }/>
            <Route path="/media/videos" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <PostsPage key="video" variant="video" />
              </PrivateRoute>
            }/>
            <Route path="/media/posts/:id" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <PostDetailPage />
              </PrivateRoute>
            }/>
            <Route path="/media/metrics" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <MetricsPage />
              </PrivateRoute>
            }/>
            <Route path="/media/campaigns" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <CampaignsPage />
              </PrivateRoute>
            }/>
            <Route path="/media/channels" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <ChannelsPage />
              </PrivateRoute>
            }/>
            <Route path="/media/kpis" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <KpisPage />
              </PrivateRoute>
            }/>
            <Route path="/media/admin-tools" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <AdminToolsPage />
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

            {/* Công việc: 6 trang con, khớp mục xổ xuống "Công việc" ở sidebar */}
            {([
              ['/tasks', <TasksPage />],
              ['/tasks/by-due', <TasksByDuePage />],
              ['/tasks/my-tasks', <MyTasksPage />],
              ['/tasks/board', <TaskBoardPage />],
              ['/tasks/calendar', <TaskCalendarPage />],
              ['/tasks/reports', <TaskReportsPage />],
            ] as const).map(([path, page]) => (
              <Route key={path} path={path} element={
                <PrivateRoute allowedRoles={ALL_ROLES}>{page}</PrivateRoute>
              }/>
            ))}

            <Route path="/resources" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <ResourceHubPage />
              </PrivateRoute>
            }/>
            <Route path="/resources/files" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <FileLibraryPage />
              </PrivateRoute>
            }/>

            {/* Trang Lịch cũ đã gộp vào Công việc → Lịch */}
            <Route path="/calendar" element={<Navigate to="/tasks/calendar" replace />} />

            <Route path="/notes" element={
              <PrivateRoute allowedRoles={ALL_ROLES}>
                <NotesPage />
              </PrivateRoute>
            }/>

            <Route path="/notifications" element={<Navigate to="/" replace />} />

            {/* Mỗi tab Cài đặt một đường dẫn; trang tự đọc tab từ URL */}
            {['/settings', '/settings/security', '/settings/appearance', '/settings/notifications'].map((path) => (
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

          {/* Global toast hiện trên mọi trang */}
          <GlobalToast />
          <FeedbackHost />
          </SidebarProvider>
        </SocketProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;