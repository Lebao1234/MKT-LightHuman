import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, ChevronRight, Eye, Minus, Search, ShieldCheck, UserRound, UserRoundCog, Hourglass, Users } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/Reports/Panel';
import { Modal } from '../../components/Media/MediaUi';
import { pageTitle, primaryButton, toolbarButton, toolbarSearch, toolbarSelect } from '../../constants/ui';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { ROLE, ROLE_LABEL, PERMISSION_GROUPS, VIEWER_PERMISSIONS, type PermissionKey } from '../../constants/roles';
import { Toggle } from '../../components/common/Toggle';
import { useAuth } from '../../context/AuthContext';
import { useUsers } from '../../hooks/useUsers';
import { confirmDialog, notify } from '../../lib/notify';
import api from '../../services/api';
import type { AdminUser } from '../../types';

/* ==========================================================================
   PHÂN QUYỀN & VAI TRÒ — /admin/roles (chỉ admin)
   --------------------------------------------------------------------------
   Ba vai trò: Nhân viên, Trưởng nhóm, Quản trị viên. Bảng quyền dưới đây chép
   theo kiểm tra thật ở backend (helpers/permissions.ts: isAdmin / isManager,
   TaskController, AssetController). Sửa quyền ở backend thì sửa bảng theo.
   ========================================================================== */

type RoleKey = `${ROLE}`;
const ROLE_ORDER: RoleKey[] = ['viewer', 'user', 'admin'];

type Cell = true | false | string;
type MatrixRow = { label: string } & Record<RoleKey, Cell>;

const MATRIX: { group: string; rows: MatrixRow[] }[] = [
  {
    group: 'Truyền thông',
    rows: [
      { label: 'Xem bài đăng, chiến dịch, kênh, số liệu', user: true, leader: true, admin: true, viewer: 'Chỉ xem' },
      { label: 'Tạo bài đăng, chiến dịch, kênh', user: true, leader: true, admin: true, viewer: false },
      { label: 'Sửa bài đăng, nhập số liệu bài', user: 'Người phụ trách / thực hiện', leader: true, admin: true, viewer: false },
      { label: 'Xoá bài đăng', user: 'Người phụ trách', leader: true, admin: true, viewer: false },
      { label: 'Sửa / xoá chiến dịch, kênh; số liệu kênh', user: 'Người phụ trách', leader: true, admin: true, viewer: false },
      { label: 'Giao chiến dịch, kênh cho người khác', user: false, leader: true, admin: true, viewer: false },
      { label: 'Sửa / xoá ghi chú dòng thời gian', user: 'Ghi chú của mình', leader: true, admin: true, viewer: false },
      { label: 'Gỡ tin nhắn của người khác', user: false, leader: true, admin: true, viewer: false },
    ],
  },
  {
    group: 'Công việc',
    rows: [
      { label: 'Tạo việc, giao việc cho đồng nghiệp', user: true, leader: true, admin: true, viewer: false },
      { label: 'Xem / sửa việc', user: 'Việc mình tạo hoặc được giao', leader: 'Cả team', admin: 'Cả team', viewer: 'Chỉ xem cả team' },
      { label: 'Đổi người thực hiện, xoá việc', user: 'Việc mình tạo', leader: 'Cả team', admin: 'Cả team', viewer: false },
      { label: 'Báo cáo tiến độ của cả team', user: false, leader: true, admin: true, viewer: 'Chỉ xem' },
    ],
  },
  {
    group: 'Tài nguyên',
    rows: [
      { label: 'Xem kho tài nguyên & tệp', user: 'Của mình', leader: 'Cả team', admin: 'Cả team', viewer: 'Chỉ xem cả team' },
      { label: 'Sửa / xoá tài nguyên', user: 'Của mình', leader: 'Cả team', admin: 'Cả team', viewer: false },
    ],
  },
  {
    group: 'Quản trị tài khoản',
    rows: [
      { label: 'Duyệt tài khoản mới', user: false, leader: false, admin: true, viewer: false },
      { label: 'Tạo, xoá người dùng', user: false, leader: false, admin: true, viewer: false },
      { label: 'Đổi vai trò người dùng', user: false, leader: false, admin: true, viewer: false },
      { label: 'Đặt lại mật khẩu', user: 'Của chính mình', leader: 'Của chính mình', admin: true, viewer: 'Của chính mình' },
      { label: 'Đăng nhập khi chưa được duyệt', user: false, leader: false, admin: true, viewer: false },
    ],
  },
];

const ROLE_HINT: Record<RoleKey, string> = {
  user: 'Sửa nội dung mình phụ trách / được giao',
  leader: 'Toàn quyền nội dung, không quản trị tài khoản',
  admin: 'Toàn quyền, kể cả quản trị tài khoản',
  viewer: 'Chỉ xem mọi thứ của team, không sửa, không nhận email',
};

const CONFIRM_MESSAGE: Record<RoleKey, string> = {
  user: 'Người này chỉ còn sửa được nội dung mình phụ trách hoặc được giao, và chỉ thấy việc của mình.',
  leader: 'Người này sửa / xoá được mọi bài đăng, chiến dịch, kênh và xem việc, kho tài nguyên của cả team — nhưng không quản trị tài khoản.',
  admin: 'Người này có toàn quyền, kể cả duyệt, xoá tài khoản và đổi vai trò người khác.',
  viewer: 'Người này xem được bài đăng, chiến dịch, số liệu, KPI, việc và kho tài nguyên của cả team — nhưng KHÔNG thêm, sửa hay xoá được gì, và không nhận email thông báo.',
};

const CellView: React.FC<{ value: Cell }> = ({ value }) =>
  value === true ? (
    <span className="inline-flex items-center text-ok"><Check className="h-4 w-4" strokeWidth={2.2} /><span className="sr-only">Được phép</span></span>
  ) : value === false ? (
    <span className="inline-flex items-center text-fg-empty"><Minus className="h-4 w-4" /><span className="sr-only">Không</span></span>
  ) : (
    <span className="text-xs text-fg-body">{value}</span>
  );

const roleOf = (u: Pick<AdminUser, 'role'>): RoleKey => {
  const r = u.role?.toLowerCase();
  return r === 'admin' || r === 'leader' || r === 'viewer' ? r : 'user';
};

const RoleCard: React.FC<{ icon: React.ComponentType<{ className?: string }>; label: string; count: number; note: string }> = ({ icon: Icon, label, count, note }) => (
  <div className="flex items-center gap-3 rounded-card border border-line bg-surface p-4 shadow-card transition hover:-translate-y-0.5 hover:border-line-strong motion-reduce:hover:translate-y-0">
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-brand-soft text-brand-text"><Icon className="h-5 w-5" /></span>
    <div className="min-w-0">
      <div className="tnum text-xl font-semibold text-fg">{count}</div>
      <div className="text-xs text-fg-subtle">{label}</div>
      <div className="truncate text-2xs text-fg-faint">{note}</div>
    </div>
  </div>
);

export const RolesPage: React.FC = () => {
  const { user: me } = useAuth();
  const { users, loading } = useUsers();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const [search, setSearch] = useState(() => params.get('q') ?? '');
  const [roleFilter, setRoleFilter] = useState<'' | RoleKey>('');
  const [savingId, setSavingId] = useState<number | null>(null);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [draftPerms, setDraftPerms] = useState<PermissionKey[]>([]);

  const counts = useMemo(() => ({
    admin: users.filter((u) => roleOf(u) === 'admin').length,
    leader: users.filter((u) => roleOf(u) === 'leader').length,
    user: users.filter((u) => roleOf(u) === 'user').length,
    viewer: users.filter((u) => roleOf(u) === 'viewer').length,
    pending: users.filter((u) => !u.approved).length,
  }), [users]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rank = (u: AdminUser) => ROLE_ORDER.length - ROLE_ORDER.indexOf(roleOf(u));
    return users
      .filter((u) => !roleFilter || roleOf(u) === roleFilter)
      .filter((u) => !q || u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q))
      .sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name, 'vi'));
  }, [users, search, roleFilter]);

  const changeRole = async (u: AdminUser, role: RoleKey) => {
    if (role === roleOf(u)) return;
    const ok = await confirmDialog({
      title: `Đổi ${u.name} thành ${ROLE_LABEL[role].toLowerCase()}?`,
      message: CONFIRM_MESSAGE[role],
      confirmLabel: 'Đổi vai trò',
      danger: ROLE_ORDER.indexOf(role) < ROLE_ORDER.indexOf(roleOf(u)),
    });
    if (!ok) return;
    setSavingId(u.id);
    try {
      await api.patch(`/users/${u.id}/role`, { role });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      notify.success(`Đã đổi vai trò của ${u.name}.`);
    } catch (err) {
      notify.error(err, 'Không đổi được vai trò.');
    } finally {
      setSavingId(null);
    }
  };

  const openPermissionModal = (u: AdminUser) => {
    setEditingUser(u);
    setDraftPerms([...((u.permissions ?? []) as PermissionKey[])]);
  };

  const hasDraftPermission = (u: AdminUser, perm: PermissionKey): boolean => {
    const r = roleOf(u);
    if (r === 'admin') return true;
    if (r === 'leader' && !perm.startsWith('admin.')) return true;
    if (r === 'viewer') return VIEWER_PERMISSIONS.includes(perm);
    return draftPerms.includes(perm);
  };

  const toggleDraftPermission = (key: PermissionKey, enabled: boolean) => {
    setDraftPerms((prev) => {
      const next = new Set(prev);
      if (enabled) next.add(key);
      else next.delete(key);
      return [...next];
    });
  };

  const toggleDraftGroup = (keys: PermissionKey[], enabled: boolean) => {
    setDraftPerms((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (enabled) next.add(k);
        else next.delete(k);
      }
      return [...next];
    });
  };

  const handleSavePermissions = async () => {
    if (!editingUser) return;
    setSavingId(editingUser.id);
    try {
      await api.patch(`/users/${editingUser.id}/permissions`, { permissions: draftPerms });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      notify.success(`Đã lưu quyền cho ${editingUser.name}.`);
      setEditingUser(null);
    } catch (err) {
      notify.error(err, 'Không lưu được quyền.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div>
          <h1 className={pageTitle}>Phân quyền & Vai trò</h1>
          <p className="mt-1 text-sm text-fg-subtle">Mỗi vai trò được làm gì, và ai đang giữ vai trò nào.</p>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <RoleCard icon={UserRoundCog} label={ROLE_LABEL.admin} count={counts.admin} note={ROLE_HINT.admin} />
          <RoleCard icon={Users} label={ROLE_LABEL.leader} count={counts.leader} note={ROLE_HINT.leader} />
          <RoleCard icon={UserRound} label={ROLE_LABEL.user} count={counts.user} note={ROLE_HINT.user} />
          <RoleCard icon={Eye} label={ROLE_LABEL.viewer} count={counts.viewer} note={ROLE_HINT.viewer} />
          <RoleCard icon={Hourglass} label="Chờ duyệt" count={counts.pending} note="Chưa đăng nhập được cho tới khi duyệt" />
        </div>

        <Panel title="Bảng quyền" subtitle="Theo kiểm tra thực tế ở máy chủ" bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="border-b border-divider text-left text-xs text-fg-subtle">
                  <th className="px-4 py-2.5 font-medium">Chức năng</th>
                  {ROLE_ORDER.map((r) => (
                    <th key={r} className="w-[170px] px-4 py-2.5 font-medium">{ROLE_LABEL[r]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MATRIX.map(({ group, rows: items }) => (
                  <React.Fragment key={group}>
                    <tr className="bg-surface-alt">
                      <td colSpan={4} className="px-4 py-1.5 text-2xs font-semibold uppercase tracking-wide text-fg-faint">{group}</td>
                    </tr>
                    {items.map((r) => (
                      <tr key={r.label} className="border-b border-divider transition-colors last:border-b-0 hover:bg-raised/50">
                        <td className="px-4 py-2.5 text-fg-body">{r.label}</td>
                        {ROLE_ORDER.map((role) => (
                          <td key={role} className="px-4 py-2.5"><CellView value={r[role]} /></td>
                        ))}
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto flex items-center gap-2 text-md font-semibold text-fg">
              <ShieldCheck className="h-4 w-4 text-fg-subtle" /> Thành viên
            </h2>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm tên hoặc email…" className={toolbarSearch} aria-label="Tìm thành viên" />
            </div>
            <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as typeof roleFilter)} className={toolbarSelect} aria-label="Lọc vai trò">
              <option value="">Mọi vai trò</option>
              {[...ROLE_ORDER].reverse().map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </div>

          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Thành viên</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="w-[190px]">Vai trò</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && users.length === 0 ? (
                  <TableRow><TableCell colSpan={3} className="py-8 text-center text-xs text-fg-faint">Đang tải…</TableCell></TableRow>
                ) : rows.length === 0 ? (
                  <TableRow><TableCell colSpan={3} className="py-8 text-center text-xs text-fg-faint">Không có thành viên phù hợp.</TableCell></TableRow>
                ) : (
                  rows.map((u) => {
                    const isMe = u.id === me?.id;
                    const permCount = roleOf(u) === 'admin' ? 'Toàn quyền' : `${(u.permissions ?? []).length} quyền`;
                    return (
                      <TableRow
                        key={u.id}
                        onClick={() => openPermissionModal(u)}
                        className="group cursor-pointer transition-colors hover:bg-raised/70"
                      >
                        <TableCell>
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <div className="min-w-0">
                              <div className="truncate font-medium text-fg group-hover:text-brand-text transition-colors">
                                {u.name}
                                {isMe && <span className="ml-1.5 text-2xs font-normal text-fg-faint">(bạn)</span>}
                              </div>
                              <div className="truncate text-xs text-fg-subtle">{u.email} · <span className="text-brand-text">{permCount}</span></div>
                            </div>
                            <span className="hidden items-center gap-1 text-xs text-fg-faint opacity-0 transition-opacity group-hover:opacity-100 sm:inline-flex">
                              Phân quyền <ChevronRight className="h-3.5 w-3.5" />
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          {u.approved
                            ? <StatusBadge label="Đang hoạt động" color="#12805c" />
                            : <StatusBadge label="Chờ duyệt" color="#b26a00" />}
                        </TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <select
                            value={roleOf(u)}
                            disabled={isMe || savingId === u.id}
                            title={isMe ? 'Không tự đổi vai trò của chính mình' : undefined}
                            onChange={(e) => changeRole(u, e.target.value as RoleKey)}
                            className={`${toolbarSelect} w-full disabled:cursor-not-allowed disabled:opacity-60`}
                            aria-label={`Vai trò của ${u.name}`}
                          >
                            {ROLE_ORDER.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                          </select>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <p className="text-2xs text-fg-faint">Nhấp vào một thành viên để xem quyền hiện tại, bật/tắt công tắc và nhấn Lưu lại. Duyệt hoặc xoá tài khoản ở mục Quản trị người dùng.</p>
        </section>
      </div>

      {editingUser && (
        <Modal
          title={`Phân quyền: ${editingUser.name}`}
          onClose={() => setEditingUser(null)}
          width="lg"
          footer={
            <>
              <button type="button" className={toolbarButton} onClick={() => setEditingUser(null)}>
                Huỷ
              </button>
              {roleOf(editingUser) !== 'admin' && (
                <button
                  type="button"
                  className={primaryButton}
                  disabled={savingId === editingUser.id}
                  onClick={handleSavePermissions}
                >
                  {savingId === editingUser.id ? 'Đang lưu…' : 'Lưu lại'}
                </button>
              )}
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface-alt/50 px-3.5 py-2.5 text-xs">
              <div>
                <span className="font-medium text-fg">{editingUser.email}</span>
                <span className="ml-2 text-fg-subtle">· Vai trò: {ROLE_LABEL[roleOf(editingUser)]}</span>
              </div>
              <span className="text-fg-faint">
                {roleOf(editingUser) === 'admin'
                  ? 'Quản trị viên mặc định có toàn bộ quyền.'
                  : roleOf(editingUser) === 'leader'
                    ? 'Trưởng nhóm mặc định có toàn quyền nội dung (trừ Hệ thống).'
                    : roleOf(editingUser) === 'viewer'
                    ? 'Ban lãnh đạo mặc định chỉ có quyền xem; không bật thêm quyền được.'
                    : 'Bật/tắt các công tắc bên dưới rồi nhấn Lưu lại.'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {PERMISSION_GROUPS.map((group) => {
                const isAdminUser = roleOf(editingUser) === 'admin';
                const groupKeys = group.items.map((i) => i.key);
                const allGroupOn = groupKeys.every((k) => hasDraftPermission(editingUser, k));
                const isGroupLocked = isAdminUser || savingId === editingUser.id || (roleOf(editingUser) === 'leader' && group.key !== 'admin') || roleOf(editingUser) === 'viewer';

                return (
                  <div key={group.key} className="flex flex-col gap-3 rounded-card border border-line bg-surface-alt/30 p-3.5">
                    <div className="flex items-start justify-between gap-3 border-b border-divider pb-2">
                      <div>
                        <h3 className="text-sm font-semibold text-fg">{group.label}</h3>
                        <p className="text-xs text-fg-subtle">{group.description}</p>
                      </div>
                      <Toggle
                        variant="plain"
                        label="Cả nhóm"
                        checked={allGroupOn}
                        disabled={isGroupLocked}
                        onChange={(next) => toggleDraftGroup(groupKeys, next)}
                      />
                    </div>

                    <div className="flex flex-col gap-2">
                      {group.items.map((item) => {
                        const checked = hasDraftPermission(editingUser, item.key);
                        const leaderAuto = roleOf(editingUser) === 'leader' && !item.key.startsWith('admin.');
                        return (
                          <Toggle
                            key={item.key}
                            variant="row"
                            label={item.label}
                            description={item.description}
                            checked={checked}
                            disabled={isAdminUser || savingId === editingUser.id || leaderAuto}
                            onChange={(next) => toggleDraftPermission(item.key, next)}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Modal>
      )}
    </AppLayout>
  );
};

export default RolesPage;
