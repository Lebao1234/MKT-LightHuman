import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Copy, Download, ExternalLink, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import { roleLabel } from '../../constants/roles';
import { Avatar } from '../Media/MediaUi';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { confirmDialog, notify } from '../../lib/notify';
import { TASK_STATUS_COLOR, TASK_STATUS_LABEL, TASK_TYPE_LABEL, type TaskStatus, type TaskType } from '../../types/task';

/* ==========================================================================
   CÀI ĐẶT → NGƯỜI DÙNG → CHI TIẾT (chỉ admin)
   --------------------------------------------------------------------------
   Thông tin tài khoản · mã QR lớn · việc trong tuần — đúng dữ liệu file DOCX
   mà người quét QR nhận được, để admin kiểm tra trước khi in / gửi mã.
   ========================================================================== */

interface WeekTask {
  id: number;
  title: string;
  type: TaskType;
  status: TaskStatus;
  all_day: boolean;
  start_at: string | null;
  end_at: string | null;
  due_at: string | null;
  location: string | null;
  collaborating: boolean;
}

interface UserDetail {
  id: number;
  name: string | null;
  email: string;
  role: string;
  approved: boolean;
  avatar_url: string | null;
  permissions: string[];
  url: string;
  qr: string;
  week: { start: string; tasks: WeekTask[]; carried_over: WeekTask[] };
}

const TZ = 'Asia/Ho_Chi_Minh';
const DAY_MS = 86_400_000;
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString('vi-VN', { timeZone: TZ, ...o });
const hhmm = (iso: string) => fmt(iso, { hour: '2-digit', minute: '2-digit', hour12: false });
const dayTitle = (iso: string) => fmt(iso, { weekday: 'long', day: '2-digit', month: '2-digit' });
const ddmm = (iso: string) => fmt(iso, { day: '2-digit', month: '2-digit' });

const anchor = (t: WeekTask) => t.start_at ?? t.due_at ?? t.end_at;
const timeText = (t: WeekTask) =>
  t.all_day ? 'Cả ngày' : t.start_at ? (t.end_at ? `${hhmm(t.start_at)} – ${hhmm(t.end_at)}` : hhmm(t.start_at)) : t.due_at ? `Hạn ${hhmm(t.due_at)}` : '—';
const isLate = (t: WeekTask, now: number) => {
  const d = t.due_at ?? t.end_at ?? t.start_at;
  return t.status !== 'DONE' && t.status !== 'CANCELLED' && d !== null && new Date(d).getTime() < now;
};

const slug = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const StatusText: React.FC<{ t: WeekTask; now: number }> = ({ t, now }) =>
  isLate(t, now) ? (
    <span className="font-medium text-danger">Trễ hạn</span>
  ) : (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: TASK_STATUS_COLOR[t.status] }} />
      {TASK_STATUS_LABEL[t.status]}
    </span>
  );

const TaskLine: React.FC<{ t: WeekTask; now: number; when: string }> = ({ t, now, when }) => (
  <li className="grid grid-cols-[88px_minmax(0,1fr)_auto] items-baseline gap-3 py-2.5 text-[13px] sm:grid-cols-[96px_minmax(0,1fr)_120px_110px]">
    <span className="tnum text-fg-subtle">{when}</span>
    <span className="min-w-0">
      <span className={t.status === 'DONE' ? 'text-fg-subtle line-through decoration-fg-faint' : 'font-medium text-fg'}>{t.title}</span>
      {(t.location || t.collaborating) && (
        <span className="mt-0.5 block text-xs text-fg-faint">{[t.location, t.collaborating && 'Phối hợp'].filter(Boolean).join(' · ')}</span>
      )}
    </span>
    <span className="hidden text-xs text-fg-subtle sm:block">{TASK_TYPE_LABEL[t.type] ?? 'Công việc'}</span>
    <span className="text-xs text-fg-body"><StatusText t={t} now={now} /></span>
  </li>
);

export const UserQrDetail: React.FC<{ id: number }> = ({ id }) => {
  const qc = useQueryClient();
  const [week, setWeek] = useState<'current' | 'next'>('current');
  const key = ['usersTaskShare', id, week];

  const { data: u, isLoading, error, dataUpdatedAt } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/users/${id}/task-share?week=${week}`)).data as UserDetail,
    placeholderData: keepPreviousData,
  });

  const rotate = useMutation({
    mutationFn: async () => (await api.post(`/users/${id}/task-share`)).data as { url: string; qr: string },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['usersTaskShare'] });
      notify.success('Đã tạo mã QR mới.');
    },
    onError: (err) => notify.error(err, 'Không tạo được mã mới.'),
  });

  const back = (
    <Link to="/settings/users" className="inline-flex w-fit items-center gap-1.5 text-xs text-fg-subtle hover:text-fg">
      <ArrowLeft className="h-3.5 w-3.5" /> Danh sách người dùng
    </Link>
  );

  if (isLoading) return <div className="flex flex-col gap-4">{back}<div className="skeleton h-64 w-full" /></div>;
  if (error || !u) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <p className="rounded-control border border-danger/30 bg-danger/5 p-3 text-sm text-danger">
          {error instanceof Error ? error.message : 'Không tìm thấy người dùng.'}
        </p>
      </div>
    );
  }

  // Mốc "bây giờ" = lúc tải dữ liệu, để biết việc nào đã trễ
  const now = dataUpdatedAt;
  const display = u.name || u.email;
  const days = Array.from({ length: 7 }, (_, i) => new Date(new Date(u.week.start).getTime() + i * DAY_MS).toISOString());
  const byDay = days
    .map((day) => {
      const s = new Date(day).getTime();
      const items = u.week.tasks
        .filter((t) => {
          const a = anchor(t);
          if (!a) return false;
          const at = Math.max(new Date(a).getTime(), new Date(u.week.start).getTime());
          return at >= s && at < s + DAY_MS;
        })
        .sort((a, b) => new Date(anchor(a)!).getTime() - new Date(anchor(b)!).getTime());
      return { day, items };
    })
    .filter((d) => d.items.length > 0);

  const tasks = u.week.tasks;
  const stats = [
    { label: 'Việc trong tuần', value: tasks.length },
    { label: 'Đã hoàn thành', value: tasks.filter((t) => t.status === 'DONE').length },
    { label: 'Đang làm', value: tasks.filter((t) => t.status === 'IN_PROGRESS' || t.status === 'REVIEW').length },
    { label: 'Trễ hạn', value: tasks.filter((t) => isLate(t, now)).length + u.week.carried_over.length, danger: true },
  ];

  const downloadQr = () => {
    const a = document.createElement('a');
    a.href = u.qr;
    a.download = `qr-lich-tuan-${slug(display) || u.id}.png`;
    a.click();
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(u.url);
      notify.success('Đã sao chép đường dẫn.');
    } catch {
      notify.error('Trình duyệt không cho sao chép.');
    }
  };
  const regenerate = async () => {
    if (!(await confirmDialog({
      title: `Tạo mã QR mới cho ${display}?`,
      message: 'Mã QR cũ của người này (đã in hoặc đã gửi đi) sẽ không mở được nữa.',
      confirmLabel: 'Tạo mã mới',
    }))) return;
    rotate.mutate();
  };

  const weekEnd = new Date(new Date(u.week.start).getTime() + 6 * DAY_MS).toISOString();

  return (
    <div className="flex flex-col gap-4">
      {back}

      {/* Tài khoản */}
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={display} src={u.avatar_url} size={48} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold text-fg">{u.name || 'Chưa cập nhật tên'}</h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle">
            <span>{u.email}</span>
            <span>{roleLabel(u.role)}</span>
            <span className="inline-flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${u.approved ? 'bg-ok' : 'bg-warn'}`} />
              {u.approved ? 'Đã duyệt' : 'Chờ duyệt'}
            </span>
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* Việc trong tuần */}
        <section className="rounded-card border border-line bg-surface">
          <div className="flex flex-wrap items-center gap-3 border-b border-divider px-4 py-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-md font-semibold text-fg">Việc trong tuần</h3>
              <p className="tnum text-xs text-fg-subtle">{ddmm(u.week.start)} – {ddmm(weekEnd)}</p>
            </div>
            <div className="inline-flex rounded-control border border-line bg-surface-alt p-0.5 text-xs">
              {(['current', 'next'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWeek(w)}
                  aria-pressed={week === w}
                  className={`cursor-pointer rounded-[6px] px-3 py-1.5 font-medium ${week === w ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle hover:text-fg'}`}
                >
                  {w === 'current' ? 'Tuần này' : 'Tuần sau'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-px border-b border-divider bg-divider sm:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className="bg-surface px-4 py-3">
                <div className={`tnum text-xl font-semibold ${s.danger && s.value > 0 ? 'text-danger' : 'text-fg'}`}>{s.value}</div>
                <div className="text-xs text-fg-subtle">{s.label}</div>
              </div>
            ))}
          </div>

          <div className="px-4 pb-2">
            {byDay.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle">Tuần này chưa có việc nào được xếp lịch.</p>
            ) : (
              byDay.map(({ day, items }) => (
                <div key={day} className="pt-3">
                  <p className="text-xs font-semibold capitalize text-fg-muted">{dayTitle(day)} <span className="font-normal text-fg-faint">· {items.length} việc</span></p>
                  <ul className="divide-y divide-divider">
                    {items.map((t) => <TaskLine key={t.id} t={t} now={now} when={timeText(t)} />)}
                  </ul>
                </div>
              ))
            )}

            {u.week.carried_over.length > 0 && (
              <div className="mt-2 border-t border-divider pt-3">
                <p className="text-xs font-semibold text-danger">Việc chưa xong từ trước · {u.week.carried_over.length}</p>
                <ul className="divide-y divide-divider">
                  {u.week.carried_over.map((t) => {
                    const d = t.due_at ?? t.end_at ?? t.start_at;
                    return <TaskLine key={t.id} t={t} now={now} when={d ? `Hạn ${ddmm(d)}` : '—'} />;
                  })}
                </ul>
              </div>
            )}
          </div>
        </section>

        {/* Mã QR */}
        <aside className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface p-4 text-center lg:sticky lg:top-0">
          <img src={u.qr} alt={`Mã QR lịch công việc tuần của ${display}`} className={`h-52 w-52 rounded-control border border-line bg-white p-2 ${u.approved ? '' : 'opacity-50'}`} />
          <p className="text-xs text-fg-subtle">
            {u.approved
              ? 'Quét mã để tải file Word lịch công việc tuần hiện tại.'
              : 'Tài khoản đang chờ duyệt: mã chỉ mở được sau khi được duyệt.'}
          </p>
          <button type="button" className={`${primaryButton} w-full justify-center`} onClick={downloadQr}>
            <Download className="h-3.5 w-3.5" /> Tải ảnh QR
          </button>
          <div className="grid w-full grid-cols-2 gap-2">
            <a href={u.url} target="_blank" rel="noopener noreferrer" className={`${toolbarButton} justify-center`}>
              <ExternalLink className="h-3.5 w-3.5" /> Mở DOCX
            </a>
            <button type="button" className={`${toolbarButton} justify-center`} onClick={copyLink}>
              <Copy className="h-3.5 w-3.5" /> Sao chép link
            </button>
          </div>
          <button
            type="button"
            onClick={regenerate}
            disabled={rotate.isPending}
            className="inline-flex cursor-pointer items-center gap-1 text-xs text-fg-subtle hover:text-fg disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${rotate.isPending ? 'animate-spin' : ''}`} /> {rotate.isPending ? 'Đang tạo…' : 'Tạo mã mới'}
          </button>
        </aside>
      </div>
    </div>
  );
};
