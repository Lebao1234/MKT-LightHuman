import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, RefreshCw, Search } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../../services/api';
import { UserQrDetail } from './UserQrDetail';
import { roleLabel } from '../../constants/roles';
import { Avatar, Modal } from '../Media/MediaUi';
import { EmptyCell, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '../ui/table';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { confirmDialog, notify } from '../../lib/notify';

/* ==========================================================================
   CÀI ĐẶT → NGƯỜI DÙNG (chỉ admin)
   --------------------------------------------------------------------------
   Bảng mọi tài khoản kèm mã QR "Lịch công việc tuần". Mỗi tài khoản có sẵn
   mã từ lúc tạo; quét ra file DOCX việc trong tuần của người đó. Admin tải
   ảnh QR để in / gửi, hoặc tạo mã mới khi QR bị lộ.
   ========================================================================== */

interface UserQrRow {
  id: number;
  name: string | null;
  email: string;
  role: string;
  approved: boolean;
  avatar_url: string | null;
  url: string;
  qr: string;
}

const KEY = ['usersTaskShare'];

const slug = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const downloadQr = (u: UserQrRow) => {
  const a = document.createElement('a');
  a.href = u.qr;
  a.download = `qr-lich-tuan-${slug(u.name || u.email) || u.id}.png`;
  a.click();
};

const copyLink = async (u: UserQrRow) => {
  try {
    await navigator.clipboard.writeText(u.url);
    notify.success('Đã sao chép đường dẫn.');
  } catch {
    notify.error('Trình duyệt không cho sao chép. Hãy mở QR lớn rồi chép thủ công.');
  }
};

const actionBtn =
  'flex h-8 w-8 cursor-pointer items-center justify-center rounded-control text-fg-subtle transition hover:bg-raised hover:text-fg disabled:opacity-50';

/** /settings/users → bảng; /settings/users/:id → chi tiết một người */
export const UsersQrTab: React.FC = () => {
  const { id } = useParams();
  const userId = Number(id);
  if (id && Number.isInteger(userId) && userId > 0) return <UserQrDetail id={userId} />;
  return <UsersQrTable />;
};

const UsersQrTable: React.FC = () => {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<UserQrRow | null>(null);

  const { data: users = [], isLoading, error } = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.get('/users/task-share')).data as UserQrRow[],
    staleTime: 60 * 1000,
  });

  const rotate = useMutation({
    mutationFn: async (id: number) => (await api.post(`/users/${id}/task-share`)).data as { url: string; qr: string },
    onSuccess: (d, id) => {
      qc.setQueryData<UserQrRow[]>(KEY, (old) => old?.map((u) => (u.id === id ? { ...u, ...d } : u)));
      setPreview((p) => (p && p.id === id ? { ...p, ...d } : p));
      notify.success('Đã tạo mã QR mới.');
    },
    onError: (err) => notify.error(err, 'Không tạo được mã mới.'),
  });

  const regenerate = async (u: UserQrRow) => {
    if (!(await confirmDialog({
      title: `Tạo mã QR mới cho ${u.name || u.email}?`,
      message: 'Mã QR cũ của người này (đã in hoặc đã gửi đi) sẽ không mở được nữa.',
      confirmLabel: 'Tạo mã mới',
    }))) return;
    rotate.mutate(u.id);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => (u.name ?? '').toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
  }, [users, search]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-fg">Người dùng và mã QR lịch tuần</p>
          <p className="mt-0.5 max-w-[68ch] text-xs text-fg-subtle">
            Bấm vào một người để xem chi tiết và việc trong tuần. Quét mã sẽ tải về file Word lịch tuần hiện tại của người đó; tài khoản chờ duyệt chưa mở được mã.
          </p>
        </div>
        <div className="relative w-full sm:ml-auto sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên hoặc email…"
            aria-label="Tìm người dùng"
            className="h-8 w-full rounded-control border border-line bg-surface pl-8 pr-3 text-xs text-fg placeholder-fg-faint"
          />
        </div>
      </div>

      {error ? (
        <p className="rounded-control border border-danger/30 bg-danger/5 p-3 text-sm text-danger">
          Không tải được danh sách: {(error as Error).message}
        </p>
      ) : (
        <TableContainer>
          <Table>
            <TableHeader>
              <TableRow className="bg-surface-alt">
                <TableHead className="w-[88px]">Mã QR</TableHead>
                <TableHead>Người dùng</TableHead>
                <TableHead className="hidden sm:table-cell">Vai trò</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead className="w-[120px] text-right"><span className="sr-only">Thao tác</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                [0, 1, 2].map((i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={5}><div className="skeleton h-14 w-full" /></TableCell>
                  </TableRow>
                ))
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-sm text-fg-subtle">
                    {search ? 'Không có ai khớp với từ khoá.' : 'Chưa có người dùng nào.'}
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((u) => (
                  <TableRow key={u.id} className="cursor-pointer" onClick={() => navigate(`/settings/users/${u.id}`)}>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setPreview(u)}
                        title="Xem mã lớn"
                        aria-label={`Xem mã QR của ${u.name || u.email}`}
                        className={`block cursor-pointer rounded-control border border-line bg-white p-1 transition hover:border-line-strong ${u.approved ? '' : 'opacity-50'}`}
                      >
                        <img src={u.qr} alt="" className="h-14 w-14" />
                      </button>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={u.name || u.email} src={u.avatar_url} size={28} />
                        <div className="min-w-0 leading-tight">
                          <Link
                            to={`/settings/users/${u.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="block truncate text-[13px] font-medium text-fg hover:text-brand-text hover:underline"
                          >
                            {u.name || 'Chưa cập nhật tên'}
                          </Link>
                          <div className="truncate text-xs text-fg-subtle">{u.email}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {u.role ? <span className="text-[13px] text-fg-body">{roleLabel(u.role)}</span> : <EmptyCell />}
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-fg-body">
                        <span className={`h-1.5 w-1.5 rounded-full ${u.approved ? 'bg-ok' : 'bg-warn'}`} />
                        {u.approved ? 'Đã duyệt' : 'Chờ duyệt'}
                      </span>
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-0.5">
                        <button type="button" className={actionBtn} onClick={() => downloadQr(u)} title="Tải ảnh QR" aria-label={`Tải ảnh QR của ${u.name || u.email}`}>
                          <Download className="h-4 w-4" />
                        </button>
                        <button type="button" className={actionBtn} onClick={() => copyLink(u)} title="Sao chép link" aria-label={`Sao chép link của ${u.name || u.email}`}>
                          <Copy className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          className={actionBtn}
                          onClick={() => regenerate(u)}
                          disabled={rotate.isPending && rotate.variables === u.id}
                          title="Tạo mã mới"
                          aria-label={`Tạo mã QR mới cho ${u.name || u.email}`}
                        >
                          <RefreshCw className={`h-4 w-4 ${rotate.isPending && rotate.variables === u.id ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {preview && (
        <Modal title={preview.name || preview.email} onClose={() => setPreview(null)}>
          <div className="flex flex-col items-center gap-4 text-center">
            <img src={preview.qr} alt={`Mã QR lịch công việc tuần của ${preview.name || preview.email}`} className="h-64 w-64 rounded-control border border-line bg-white p-2" />
            <p className="text-sm text-fg-subtle">
              {preview.approved
                ? 'Quét mã để tải file Word lịch công việc tuần hiện tại.'
                : 'Tài khoản đang chờ duyệt: mã chỉ mở được sau khi được duyệt.'}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className={primaryButton} onClick={() => downloadQr(preview)}>
                <Download className="h-3.5 w-3.5" /> Tải ảnh QR
              </button>
              <a href={preview.url} className={toolbarButton} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-3.5 w-3.5" /> Mở file DOCX
              </a>
              <button type="button" className={toolbarButton} onClick={() => copyLink(preview)}>
                <Copy className="h-3.5 w-3.5" /> Sao chép link
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
