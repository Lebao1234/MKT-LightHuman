import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Minus, Search, ShieldCheck, UserRound, UserRoundCog, Hourglass, Users } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/reports/Panel';
import { pageTitle, toolbarSearch, toolbarSelect } from '../../components/common/ui';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { ROLE, ROLE_LABEL } from '../../constants/roles';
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
const ROLE_ORDER: RoleKey[] = ['user', 'leader', 'admin'];

type Cell = true | false | string;
type MatrixRow = { label: string } & Record<RoleKey, Cell>;

const MATRIX: { group: string; rows: MatrixRow[] }[] = [
  {
    group: 'Truyền thông',
    rows: [
      { label: 'Xem bài đăng, chiến dịch, kênh, số liệu', user: true, leader: true, admin: true },
      { label: 'Tạo bài đăng, chiến dịch, kênh', user: true, leader: true, admin: true },
      { label: 'Sửa bài đăng, nhập số liệu bài', user: 'Người phụ trách / thực hiện', leader: true, admin: true },
      { label: 'Xoá bài đăng', user: 'Người phụ trách', leader: true, admin: true },
      { label: 'Sửa / xoá chiến dịch, kênh; số liệu kênh', user: 'Người phụ trách', leader: true, admin: true },
      { label: 'Giao chiến dịch, kênh cho người khác', user: false, leader: true, admin: true },
      { label: 'Sửa / xoá ghi chú dòng thời gian', user: 'Ghi chú của mình', leader: true, admin: true },
      { label: 'Gỡ tin nhắn của người khác', user: false, leader: true, admin: true },
    ],
  },
  {
    group: 'Công việc',
    rows: [
      { label: 'Tạo việc, giao việc cho đồng nghiệp', user: true, leader: true, admin: true },
      { label: 'Xem / sửa việc', user: 'Việc mình tạo hoặc được giao', leader: 'Cả team', admin: 'Cả team' },
      { label: 'Đổi người thực hiện, xoá việc', user: 'Việc mình tạo', leader: 'Cả team', admin: 'Cả team' },
      { label: 'Báo cáo tiến độ của cả team', user: false, leader: true, admin: true },
    ],
  },
  {
    group: 'Tài nguyên',
    rows: [
      { label: 'Xem kho tài nguyên & tệp', user: 'Của mình', leader: 'Cả team', admin: 'Cả team' },
      { label: 'Sửa / xoá tài nguyên', user: 'Của mình', leader: 'Cả team', admin: 'Cả team' },
    ],
  },
  {
    group: 'Quản trị tài khoản',
    rows: [
      { label: 'Duyệt tài khoản mới', user: false, leader: false, admin: true },
      { label: 'Tạo, xoá người dùng', user: false, leader: false, admin: true },
      { label: 'Đổi vai trò người dùng', user: false, leader: false, admin: true },
      { label: 'Đặt lại mật khẩu', user: 'Của chính mình', leader: 'Của chính mình', admin: true },
      { label: 'Đăng nhập khi chưa được duyệt', user: false, leader: false, admin: true },
    ],
  },
];

const ROLE_HINT: Record<RoleKey, string> = {
  user: 'Sửa nội dung mình phụ trách / được giao',
  leader: 'Toàn quyền nội dung, không quản trị tài khoản',
  admin: 'Toàn quyền, kể cả quản trị tài khoản',
};

const CONFIRM_MESSAGE: Record<RoleKey, string> = {
  user: 'Người này chỉ còn sửa được nội dung mình phụ trách hoặc được giao, và chỉ thấy việc của mình.',
  leader: 'Người này sửa / xoá được mọi bài đăng, chiến dịch, kênh và xem việc, kho tài nguyên của cả team — nhưng không quản trị tài khoản.',
  admin: 'Người này có toàn quyền, kể cả duyệt, xoá tài khoản và đổi vai trò người khác.',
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
  return r === 'admin' || r === 'leader' ? r : 'user';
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

  const counts = useMemo(() => ({
    admin: users.filter((u) => roleOf(u) === 'admin').length,
    leader: users.filter((u) => roleOf(u) === 'leader').length,
    user: users.filter((u) => roleOf(u) === 'user').length,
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

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div>
          <h1 className={pageTitle}>Phân quyền & Vai trò</h1>
          <p className="mt-1 text-sm text-fg-subtle">Mỗi vai trò được làm gì, và ai đang giữ vai trò nào.</p>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <RoleCard icon={UserRoundCog} label={ROLE_LABEL.admin} count={counts.admin} note={ROLE_HINT.admin} />
          <RoleCard icon={Users} label={ROLE_LABEL.leader} count={counts.leader} note={ROLE_HINT.leader} />
          <RoleCard icon={UserRound} label={ROLE_LABEL.user} count={counts.user} note={ROLE_HINT.user} />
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
                    return (
                      <TableRow key={u.id}>
                        <TableCell>
                          <div className="min-w-0">
                            <div className="truncate font-medium text-fg">{u.name}{isMe && <span className="ml-1.5 text-2xs font-normal text-fg-faint">(bạn)</span>}</div>
                            <div className="truncate text-xs text-fg-subtle">{u.email}</div>
                          </div>
                        </TableCell>
                        <TableCell>
                          {u.approved
                            ? <StatusBadge label="Đang hoạt động" color="#12805c" />
                            : <StatusBadge label="Chờ duyệt" color="#b26a00" />}
                        </TableCell>
                        <TableCell>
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
          <p className="text-2xs text-fg-faint">Duyệt hoặc xoá tài khoản ở mục Quản trị người dùng.</p>
        </section>
      </div>
    </AppLayout>
  );
};

export default RolesPage;
