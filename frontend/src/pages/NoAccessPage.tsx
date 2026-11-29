import React from 'react';
import { Link } from 'react-router-dom';
import { Lock, Home, UserRound } from 'lucide-react';
import { AppLayout } from '../components/Layout/AppLayout';
import { useAuth } from '../context/AuthContext';
import { PERMISSION_GROUPS, hasAnyPermission, type PermissionKey } from '../constants/roles';

/**
 * Hiện thay cho việc âm thầm chuyển hướng khi người dùng mở một trang mình chưa
 * được cấp quyền. Trước đây nhân viên mới (chưa có quyền nào) bị đẩy về trang
 * Hồ sơ mà không có lời giải thích, nên tưởng hệ thống lỗi.
 *
 * - `required` có giá trị: trang cụ thể cần quyền đó → nói rõ thuộc nhóm nào.
 * - `required` rỗng: tài khoản chưa có quyền module nào (từ trang chủ).
 * - `adminOnly`: trang chỉ dành cho Quản trị viên.
 */
const groupLabelsOf = (required: PermissionKey[]) => {
  const labels = PERMISSION_GROUPS
    .filter((g) => g.items.some((i) => required.includes(i.key)))
    .map((g) => g.label);
  return [...new Set(labels)];
};

const NoAccessPage: React.FC<{ required?: PermissionKey[]; adminOnly?: boolean }> = ({ required = [], adminOnly = false }) => {
  const { user } = useAuth();
  const groups = groupLabelsOf(required);

  // Có quyền ở module nào khác không — để quyết định có nên gợi ý "Về trang chủ"
  const hasSomeAccess = hasAnyPermission(user, [
    'media.view', 'media.manage', 'tasks.view', 'tasks.team', 'resources.view', 'resources.manage',
  ]);

  const title = adminOnly
    ? 'Trang dành cho Quản trị viên'
    : required.length > 0
      ? 'Bạn chưa có quyền truy cập trang này'
      : 'Tài khoản chưa được cấp quyền';

  const description = adminOnly
    ? 'Chỉ Quản trị viên mới mở được trang này.'
    : required.length > 0
      ? <>Trang này thuộc mục <strong className="font-semibold text-fg">{groups.join(', ') || 'chưa xác định'}</strong>. Tài khoản của bạn chưa được cấp quyền này.</>
      : 'Tài khoản của bạn đã được duyệt nhưng chưa được cấp quyền vào module nào (Truyền thông, Công việc, Tài liệu).';

  return (
    <AppLayout>
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="w-full max-w-md rounded-card border border-line bg-surface p-6 text-center shadow-card sm:p-8">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-brand-text">
            <Lock className="h-5 w-5" aria-hidden />
          </div>
          <h1 className="text-lg font-semibold text-fg">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-fg-muted">{description}</p>
          {!adminOnly && (
            <p className="mt-3 text-sm text-fg-muted">
              Hãy liên hệ <strong className="font-semibold text-fg">Quản trị viên</strong> hoặc trưởng nhóm để được cấp quyền.
            </p>
          )}
          <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
            {hasSomeAccess && (
              <Link
                to="/"
                className="inline-flex h-9 items-center justify-center gap-2 rounded-control bg-brand px-4 text-sm font-medium text-white transition hover:bg-brand-hover active:scale-[0.98]"
              >
                <Home className="h-4 w-4" aria-hidden />
                Về trang chủ
              </Link>
            )}
            <Link
              to="/user/profile"
              className="inline-flex h-9 items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-sm font-medium text-fg-body transition hover:border-line-strong hover:bg-surface-alt hover:text-fg"
            >
              <UserRound className="h-4 w-4" aria-hidden />
              Hồ sơ của tôi
            </Link>
          </div>
        </div>
      </div>
    </AppLayout>
  );
};

export default NoAccessPage;
