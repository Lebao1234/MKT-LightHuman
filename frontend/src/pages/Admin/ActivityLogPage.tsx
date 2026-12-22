import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, History, Loader2, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Avatar, EmptyState } from '../../components/Media/MediaUi';
import { pageTitle, toolbarButton, toolbarControl, toolbarSelect } from '../../constants/ui';
import { ROLE_LABEL } from '../../constants/roles';
import { useAuditLogs } from '../../hooks/useAuditLogs';
import { useUsers } from '../../hooks/useUsers';
import { formatDate, formatDateTime } from '../../utils/datetime';
import { CAMPAIGN_STATUS_LABEL, POST_STATUS_LABEL } from '../../types/media';
import { TASK_PRIORITY_LABEL, TASK_STATUS_LABEL } from '../../types/task';
import {
  AUDIT_ACTION_LABEL,
  AUDIT_ENTITY_LABEL,
  type AuditAction,
  type AuditEntity,
  type AuditLogEntry,
  type AuditLogFilters,
} from '../../types/audit';

/* ─── Hiển thị tên trường & giá trị cho người đọc ─────────────────────────── */

const FIELD_LABEL: Record<string, string> = {
  title: 'Tiêu đề',
  name: 'Tên',
  code: 'Mã',
  email: 'Email',
  status: 'Trạng thái',
  priority: 'Ưu tiên',
  type: 'Loại',
  description: 'Mô tả',
  content: 'Nội dung',
  note: 'Ghi chú',
  url: 'Link',
  file_url: 'Tệp',
  platform: 'Nền tảng',
  due_at: 'Hạn',
  start_at: 'Bắt đầu',
  end_at: 'Kết thúc',
  start_date: 'Ngày bắt đầu',
  end_date: 'Ngày kết thúc',
  published_at: 'Ngày đăng',
  scheduled_at: 'Lên lịch',
  completed_at: 'Hoàn thành lúc',
  owner_id: 'Người phụ trách',
  assignee_id: 'Người thực hiện',
  writer_id: 'Người viết',
  channel_id: 'Kênh',
  campaign_id: 'Chiến dịch',
  post_id: 'Bài đăng',
  customer_id: 'Khách hàng',
  role: 'Vai trò',
  approved: 'Đã duyệt',
  permissions: 'Quyền',
  avatar_url: 'Ảnh đại diện',
  password: 'Mật khẩu',
  password_changed_at: 'Đổi mật khẩu lúc',
  email_opt_out: 'Email đã tắt',
  budget: 'Ngân sách',
  spent: 'Đã chi',
  followers: 'Người theo dõi',
  views: 'Lượt xem',
  reach: 'Tiếp cận',
  target: 'Mục tiêu',
  actual: 'Thực tế',
  remind_before_minutes: 'Nhắc trước (phút)',
  id: 'Mã định danh',
};

const USER_FIELDS = new Set(['owner_id', 'assignee_id', 'writer_id', 'created_by', 'uploaded_by']);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

const statusLabel = (entity: AuditEntity, v: string): string => {
  const maps: Record<string, Record<string, string>> = {
    Task: TASK_STATUS_LABEL,
    Post: POST_STATUS_LABEL,
    Campaign: CAMPAIGN_STATUS_LABEL,
  };
  return maps[entity]?.[v] ?? v;
};

const formatValue = (field: string, value: unknown, entity: AuditEntity, userName: (id: number) => string | null): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (USER_FIELDS.has(field) && (typeof value === 'number' || typeof value === 'string')) {
    return userName(Number(value)) ?? `#${value}`;
  }
  if (typeof value === 'string') {
    if (field === 'status') return statusLabel(entity, value);
    if (field === 'priority') return (TASK_PRIORITY_LABEL as Record<string, string>)[value] ?? value;
    if (field === 'role') return ROLE_LABEL[value] ?? value;
    if (ISO_DATE.test(value)) return formatDateTime(value);
    return value;
  }
  if (Array.isArray(value)) return value.length ? value.map(String).join(', ') : '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

/** Trang chi tiết của đối tượng (nếu có) — không gắn link cho đối tượng đã xoá. */
const entityLink = (e: AuditLogEntry): string | null => {
  if (e.action === 'DELETE' || !e.entity_id) return null;
  switch (e.entity) {
    case 'Post': return `/media/posts/${e.entity_id}`;
    case 'Campaign': return `/media/campaigns/${e.entity_id}`;
    case 'Customer': return `/customers?id=${e.entity_id}`;
    case 'Channel': return '/media/channels';
    case 'Kpi': return '/media/kpis';
    case 'Task': return '/tasks';
    default: return null;
  }
};

const ACTION_STYLE: Record<AuditAction, { icon: React.ComponentType<{ className?: string }>; chip: string; verb: string }> = {
  CREATE: { icon: Plus, chip: 'bg-ok/10 text-ok', verb: 'đã thêm' },
  UPDATE: { icon: Pencil, chip: 'bg-brand-soft text-brand-text', verb: 'đã sửa' },
  DELETE: { icon: Trash2, chip: 'bg-danger/10 text-danger', verb: 'đã xoá' },
};

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

const dayHeading = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (dayKey(iso) === dayKey(today.toISOString())) return 'Hôm nay';
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return 'Hôm qua';
  return formatDate(d);
};

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

/* ─── Một dòng nhật ký ────────────────────────────────────────────────────── */

const LogRow: React.FC<{ entry: AuditLogEntry; userName: (id: number) => string | null }> = ({ entry, userName }) => {
  const [open, setOpen] = useState(false);
  const style = ACTION_STYLE[entry.action];
  const Icon = style.icon;
  const changes = Object.entries(entry.changes ?? {});
  const link = entityLink(entry);
  const label = entry.entity_label ?? (entry.entity_id ? `#${entry.entity_id}` : '');

  return (
    <li className="border-b border-divider last:border-b-0">
      <div className="flex items-start gap-3 px-4 py-3">
        <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${style.chip}`} aria-hidden>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-5 text-fg-body">
            <span className="inline-flex items-center gap-1.5 align-middle">
              <Avatar name={entry.actor?.name} src={entry.actor?.avatar_url} size={18} />
              <b className="font-semibold text-fg">{entry.actor?.name ?? 'Tài khoản đã xoá'}</b>
            </span>{' '}
            {style.verb} <span className="text-fg-subtle">{AUDIT_ENTITY_LABEL[entry.entity] ?? entry.entity}</span>{' '}
            {label &&
              (link ? (
                <Link to={link} className="font-medium text-fg underline decoration-line-strong underline-offset-2 hover:decoration-fg">
                  {label}
                </Link>
              ) : (
                <span className="font-medium text-fg">{label}</span>
              ))}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-fg-faint">
            <span title={formatDateTime(entry.created_at)}>{timeOf(entry.created_at)}</span>
            {changes.length > 0 && (
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                className="inline-flex cursor-pointer items-center gap-1 font-medium text-fg-subtle hover:text-fg"
              >
                {entry.action === 'UPDATE' ? `${changes.length} thay đổi` : 'Xem chi tiết'}
                <ChevronDown className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} />
              </button>
            )}
          </div>

          {open && changes.length > 0 && (
            <div className="mt-2.5 overflow-x-auto rounded-control border border-line">
              <table className="w-full min-w-[420px] text-[12.5px]">
                <thead>
                  <tr className="bg-surface-alt text-left text-[11px] uppercase tracking-wide text-fg-subtle">
                    <th className="w-[28%] px-3 py-1.5 font-medium">Trường</th>
                    {entry.action !== 'CREATE' && <th className="px-3 py-1.5 font-medium">{entry.action === 'DELETE' ? 'Giá trị trước khi xoá' : 'Trước'}</th>}
                    {entry.action !== 'DELETE' && <th className="px-3 py-1.5 font-medium">{entry.action === 'CREATE' ? 'Giá trị' : 'Sau'}</th>}
                  </tr>
                </thead>
                <tbody>
                  {changes.map(([field, [before, after]]) => (
                    <tr key={field} className="border-t border-divider align-top">
                      <td className="px-3 py-1.5 text-fg-subtle">{FIELD_LABEL[field] ?? field}</td>
                      {entry.action !== 'CREATE' && (
                        <td className={`break-words px-3 py-1.5 ${entry.action === 'UPDATE' ? 'text-danger/80 line-through decoration-danger/40' : 'text-fg-body'}`}>
                          {formatValue(field, before, entry.entity, userName)}
                        </td>
                      )}
                      {entry.action !== 'DELETE' && (
                        <td className={`break-words px-3 py-1.5 ${entry.action === 'UPDATE' ? 'font-medium text-ok' : 'text-fg-body'}`}>
                          {formatValue(field, after, entry.entity, userName)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </li>
  );
};

/* ─── Trang ───────────────────────────────────────────────────────────────── */

const EMPTY_FILTERS: AuditLogFilters = {};

const ActivityLogPage: React.FC = () => {
  const [filters, setFilters] = useState<AuditLogFilters>(EMPTY_FILTERS);
  const { users } = useUsers();
  const { data, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage } = useAuditLogs(filters);

  const userName = useMemo(() => {
    const byId = new Map(users.map((u) => [u.id, u.name || u.email]));
    return (id: number) => byId.get(id) ?? null;
  }, [users]);

  const entries = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data]);
  const groups = useMemo(() => {
    const out: { key: string; heading: string; items: AuditLogEntry[] }[] = [];
    for (const e of entries) {
      const key = dayKey(e.created_at);
      const last = out[out.length - 1];
      if (last?.key === key) last.items.push(e);
      else out.push({ key, heading: dayHeading(e.created_at), items: [e] });
    }
    return out;
  }, [entries]);

  const set = <K extends keyof AuditLogFilters>(key: K, value: AuditLogFilters[K]) =>
    setFilters((f) => ({ ...f, [key]: value || undefined }));
  const filtered = Object.values(filters).some(Boolean);

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div>
          <h1 className={pageTitle}>Nhật ký hoạt động</h1>
          <p className="mt-1 text-sm text-fg-subtle">Ai đã thêm, sửa hay xoá gì trong hệ thống, và lúc nào. Lưu trong 365 ngày.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Người thao tác" className={toolbarSelect} value={filters.actor_id ?? ''} onChange={(e) => set('actor_id', e.target.value ? Number(e.target.value) : undefined)}>
            <option value="">Mọi người</option>
            {[...users].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'vi')).map((u) => (
              <option key={u.id} value={u.id}>{u.name || u.email}</option>
            ))}
          </select>
          <select aria-label="Loại đối tượng" className={toolbarSelect} value={filters.entity ?? ''} onChange={(e) => set('entity', (e.target.value || undefined) as AuditEntity | undefined)}>
            <option value="">Mọi đối tượng</option>
            {(Object.keys(AUDIT_ENTITY_LABEL) as AuditEntity[]).map((k) => (
              <option key={k} value={k}>{AUDIT_ENTITY_LABEL[k]}</option>
            ))}
          </select>
          <select aria-label="Hành động" className={toolbarSelect} value={filters.action ?? ''} onChange={(e) => set('action', (e.target.value || undefined) as AuditAction | undefined)}>
            <option value="">Mọi hành động</option>
            {(Object.keys(AUDIT_ACTION_LABEL) as AuditAction[]).map((k) => (
              <option key={k} value={k}>{AUDIT_ACTION_LABEL[k]}</option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-[12px] text-fg-subtle">
            Từ
            <input type="date" className={`${toolbarControl} px-2`} value={filters.from ?? ''} max={filters.to} onChange={(e) => set('from', e.target.value)} />
          </label>
          <label className="flex items-center gap-1.5 text-[12px] text-fg-subtle">
            đến
            <input type="date" className={`${toolbarControl} px-2`} value={filters.to ?? ''} min={filters.from} onChange={(e) => set('to', e.target.value)} />
          </label>
          {filtered && (
            <button type="button" className={toolbarButton} onClick={() => setFilters(EMPTY_FILTERS)}>
              <RotateCcw className="h-3.5 w-3.5" /> Bỏ lọc
            </button>
          )}
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-fg-subtle">
            <Loader2 className="h-4 w-4 animate-spin" /> Đang tải nhật ký…
          </div>
        ) : isError ? (
          <EmptyState title="Không tải được nhật ký" description="Kiểm tra kết nối rồi tải lại trang." />
        ) : entries.length === 0 ? (
          <EmptyState
            title={filtered ? 'Không có hoạt động nào khớp bộ lọc' : 'Chưa có hoạt động nào'}
            description={filtered ? 'Thử nới khoảng ngày hoặc bỏ bớt điều kiện lọc.' : 'Mỗi lần ai đó thêm, sửa hay xoá dữ liệu, hoạt động sẽ hiện ở đây.'}
          />
        ) : (
          <div className="flex flex-col gap-5">
            {groups.map((g) => (
              <section key={g.key}>
                <h2 className="mb-2 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">
                  <History className="h-3.5 w-3.5" /> {g.heading}
                  <span className="font-normal normal-case tracking-normal text-fg-faint">· {g.items.length} hoạt động</span>
                </h2>
                <ul className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
                  {g.items.map((e) => <LogRow key={e.id} entry={e} userName={userName} />)}
                </ul>
              </section>
            ))}

            {hasNextPage && (
              <button type="button" className={`${toolbarButton} self-center`} disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
                {isFetchingNextPage ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang tải…</> : 'Tải thêm'}
              </button>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default ActivityLogPage;
