import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useReadOnly } from '../../hooks/useReadOnly';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Calendar, ChevronLeft, ChevronRight, Copy, Download, Pencil, Plus, QrCode, Trash2, Users, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/Reports/Panel';
import { Field, formatNumber, inputClass, Modal, SelectInput, textareaClass } from '../../components/Media/MediaUi';
import { DatePicker } from '../../components/ui/date-picker';
import { pageTitle, primaryButton, toolbarButton } from '../../constants/ui';
import { useAuth } from '../../context/AuthContext';
import { isManagerRole, ROLE_LABEL } from '../../constants/roles';
import { useUsers } from '../../hooks/useUsers';
import { useCloneKpis, useDeleteKpi, useKpis, useSaveKpi } from '../../hooks/useMedia';
import { useBulkDelete } from '../../hooks/useBulkDelete';
import { BulkActionBar, SelectAllCheckbox, SelectCheckbox } from '../../components/Table/BulkSelect';
import { useRowSelection } from '../../hooks/useRowSelection';
import { confirmDialog, notify } from '../../lib/notify';
import api from '../../services/api';
import type { KpiItem, KpiPeriod, KpiSource } from '../../types/media';
import { TASK_STATUS_DOT, TASK_STATUS_LABEL, TASK_TYPE_LABEL, type Task } from '../../types/task';

const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const toLocalYmd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const normalizeToMonday = (ymd: string): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const offset = (dt.getDay() + 6) % 7;
  dt.setDate(dt.getDate() - offset);
  return toLocalYmd(dt);
};

const currentWeekMonday = () => normalizeToMonday(toLocalYmd(new Date()));

const shiftWeek = (mondayYmd: string, days: number): string => {
  const [y, m, d] = mondayYmd.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return toLocalYmd(dt);
};

const formatWeekRange = (mondayYmd: string): string => {
  const [y, m, d] = mondayYmd.split('-').map(Number);
  const start = new Date(y, m - 1, d);
  const end = new Date(y, m - 1, d + 6);
  const fmt = (dt: Date) => `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
  return `${fmt(start)} – ${fmt(end)}/${end.getFullYear()}`;
};

const AUTO_KEY_OPTIONS = [
  { value: '', label: 'Không chọn (nhập tay)' },
  { value: 'posts_published', label: 'Bài đăng: Tổng bài đã đăng trong kỳ' },
  { value: 'posts_published:REEL', label: 'Bài đăng: Số Reel / Short đã đăng' },
  { value: 'posts_published:VIDEO', label: 'Bài đăng: Số Video đã đăng' },
  { value: 'posts_published:ARTICLE', label: 'Bài đăng: Số Bài viết đã đăng' },
  { value: 'posts_published:POSTER', label: 'Bài đăng: Số Poster đã đăng' },
  { value: 'posts_published:JD', label: 'Bài đăng: Số Bài tuyển dụng (JD) đã đăng' },
  { value: 'channel_views', label: 'Kênh: Tổng lượt xem các kênh' },
  { value: 'channel_engagement', label: 'Kênh: Tổng tương tác các kênh' },
  { value: 'channel_reach', label: 'Kênh: Tổng tiếp cận các kênh' },
  { value: 'channel_new_followers', label: 'Kênh: Tổng follower mới các kênh' },
  { value: 'tasks_done', label: 'Công việc: Tổng đầu việc hoàn thành' },
  { value: 'tasks_done:IDEA', label: 'Công việc: Lên ý tưởng hoàn thành' },
  { value: 'tasks_done:CONTENT', label: 'Công việc: Viết nội dung hoàn thành' },
  { value: 'tasks_done:DESIGN', label: 'Công việc: Thiết kế hoàn thành' },
  { value: 'tasks_done:SHOOTING', label: 'Công việc: Quay chụp hoàn thành' },
  { value: 'tasks_done:EDITING', label: 'Công việc: Dựng / hậu kỳ hoàn thành' },
  { value: 'tasks_done:PUBLISHING', label: 'Công việc: Đăng bài hoàn thành' },
  { value: 'tasks_done:REPORTING', label: 'Công việc: Đo lường số liệu hoàn thành' },
  { value: 'tasks_done:OTHER', label: 'Công việc: Đầu việc khác hoàn thành' },
];

const KpiFormModal: React.FC<{
  periodType: KpiPeriod;
  periodValue: string;
  isManager: boolean;
  currentUserId?: number;
  defaultOwnerId?: number;
  kpi?: KpiItem | null;
  onClose: () => void;
}> = ({ periodType, periodValue, isManager, currentUserId, defaultOwnerId, kpi, onClose }) => {
  const { users } = useUsers();
  const save = useSaveKpi();

  const initialOwner = kpi
    ? (kpi.owner_id ? String(kpi.owner_id) : '')
    : isManager
      ? (defaultOwnerId ? String(defaultOwnerId) : '')
      : (currentUserId ? String(currentUserId) : '');

  const [form, setForm] = useState({
    name:       kpi?.name ?? '',
    owner_id:   initialOwner,
    target:     kpi?.target !== null && kpi?.target !== undefined ? String(kpi.target) : '',
    actual:     kpi?.actual !== null && kpi?.actual !== undefined ? String(kpi.actual) : '',
    unit:       kpi?.unit ?? '',
    source:     (kpi?.source ?? 'MANUAL') as KpiSource,
    auto_key:   kpi?.auto_key ?? '',
    note:       kpi?.note ?? '',
    sort_order: String(kpi?.sort_order ?? 0),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return notify.error('Vui lòng nhập tên hạng mục KPI.');
    try {
      await save.mutateAsync({
        id:          kpi?.id,
        period_type: periodType,
        month:       periodValue,
        name:        form.name.trim(),
        owner_id:    isManager ? (form.owner_id ? Number(form.owner_id) : null) : (currentUserId ?? null),
        target:      form.target !== '' ? Number(form.target) : null,
        actual:      form.actual !== '' ? Number(form.actual) : null,
        unit:        form.unit.trim() || null,
        source:      form.source,
        auto_key:    form.source === 'AUTO' ? (form.auto_key || null) : null,
        note:        form.note.trim() || null,
        sort_order:  Number(form.sort_order) || 0,
      });
      notify.success(kpi ? 'Đã cập nhật KPI.' : 'Đã thêm KPI.');
      onClose();
    } catch (err) {
      notify.error(err, 'Không lưu được KPI.');
    }
  };

  const periodLabel = periodType === 'WEEK' ? 'tuần' : 'tháng';

  return (
    <Modal
      title={kpi ? `Sửa KPI ${periodLabel}` : `Thêm KPI ${periodLabel}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={onClose}>Huỷ</button>
          <button type="submit" form="kpi-form" className={primaryButton} disabled={save.isPending}>
            {save.isPending ? 'Đang lưu…' : 'Lưu'}
          </button>
        </>
      }
    >
      <form id="kpi-form" onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Hạng mục KPI" required className="sm:col-span-2">
          <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="VD: Video Reels/AI — sản xuất" autoFocus />
        </Field>
        <Field label="Nguồn dữ liệu">
          <SelectInput value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value as KpiSource })}>
            <option value="MANUAL">Nhập tay (MANUAL)</option>
            <option value="AUTO">Tự tính từ hệ thống (AUTO)</option>
          </SelectInput>
        </Field>
        <Field label="Người phụ trách">
          <SelectInput
            value={form.owner_id}
            disabled={!isManager}
            onChange={(e) => setForm({ ...form, owner_id: e.target.value })}
          >
            {isManager && <option value="">Chung cả team</option>}
            {users.filter((u) => u.approved).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </SelectInput>
        </Field>
        {form.source === 'AUTO' && (
          <Field label="Công thức tự tính (auto_key)" className="sm:col-span-2">
            <SelectInput value={form.auto_key} onChange={(e) => setForm({ ...form, auto_key: e.target.value })}>
              {AUTO_KEY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </SelectInput>
          </Field>
        )}
        <Field label="Mục tiêu">
          <input type="number" step="any" className={`${inputClass} tnum`} value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} placeholder="0" />
        </Field>
        <Field label={form.source === 'AUTO' ? 'Thực tế (tự tính)' : 'Thực tế'}>
          <input
            type="number"
            step="any"
            disabled={form.source === 'AUTO'}
            className={`${inputClass} tnum disabled:opacity-60`}
            value={form.actual}
            onChange={(e) => setForm({ ...form, actual: e.target.value })}
            placeholder="0"
          />
        </Field>
        <Field label="Đơn vị">
          <input className={inputClass} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="VD: video, lượt xem, bài" />
        </Field>
        <Field label="Thứ tự hiển thị">
          <input type="number" className={`${inputClass} tnum`} value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value })} />
        </Field>
        <Field label="Ghi chú" className="sm:col-span-2">
          <textarea rows={2} className={textareaClass} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
      </form>
    </Modal>
  );
};

const InlineNumberCell: React.FC<{
  value: number | null;
  editable: boolean;
  bold?: boolean;
  onCommit: (next: number | null) => Promise<void>;
}> = ({ value, editable, bold, onCommit }) => {
  const [draft, setDraft] = useState(value !== null && value !== undefined ? String(value) : '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(value !== null && value !== undefined ? String(value) : '');
  }, [value]);

  if (!editable) {
    return <span className={`tnum ${bold ? 'font-semibold text-fg' : ''}`}>{value !== null ? formatNumber(value) : '—'}</span>;
  }

  const commit = async () => {
    const trimmed = draft.trim();
    const next = trimmed === '' ? null : Number(trimmed);
    if (trimmed !== '' && !Number.isFinite(next)) {
      setDraft(value !== null && value !== undefined ? String(value) : '');
      return;
    }
    if (next === value) return;
    setSaving(true);
    try {
      await onCommit(next);
    } catch {
      setDraft(value !== null && value !== undefined ? String(value) : '');
    } finally {
      setSaving(false);
    }
  };

  return (
    <input
      type="number"
      step="any"
      disabled={saving}
      value={draft}
      placeholder="—"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value !== null && value !== undefined ? String(value) : '');
          e.currentTarget.blur();
        }
      }}
      className={`w-24 rounded-control border border-transparent bg-transparent px-2 py-1 text-right text-sm tnum transition hover:border-line focus:border-brand focus:bg-surface focus:outline-none ${
        bold ? 'font-semibold text-fg' : 'text-fg-body'
      }`}
    />
  );
};

const InlineTextCell: React.FC<{
  value: string | null;
  editable: boolean;
  onCommit: (next: string | null) => Promise<void>;
}> = ({ value, editable, onCommit }) => {
  const [draft, setDraft] = useState(value ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(value ?? '');
  }, [value]);

  if (!editable) {
    return <span className="text-xs text-fg-subtle">{value ?? '—'}</span>;
  }

  const commit = async () => {
    const trimmed = draft.trim();
    const next = trimmed === '' ? null : trimmed;
    if (next === (value ?? null)) return;
    setSaving(true);
    try {
      await onCommit(next);
    } catch {
      setDraft(value ?? '');
    } finally {
      setSaving(false);
    }
  };

  return (
    <input
      type="text"
      disabled={saving}
      value={draft}
      placeholder="Thêm ghi chú…"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value ?? '');
          e.currentTarget.blur();
        }
      }}
      className="w-full min-w-[140px] rounded-control border border-transparent bg-transparent px-2 py-1 text-xs text-fg-subtle transition hover:border-line focus:border-brand focus:bg-surface focus:text-fg focus:outline-none"
    />
  );
};

const shiftMonth = (ym: string, delta: number): string => {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
};

const MonthCalendarPicker: React.FC<{ value: string; onChange: (ym: string) => void }> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [selY, selM] = value.split('-').map(Number);
  const [viewYear, setViewYear] = useState(selY);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setViewYear(selY);
  }, [selY]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative inline-flex items-center gap-1">
      <button
        type="button"
        aria-label="Tháng trước"
        onClick={() => onChange(shiftMonth(value, -1))}
        className={toolbarButton}
        title="Tháng trước"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`${toolbarButton} min-w-[132px] justify-center tnum`}
      >
        <Calendar className="h-4 w-4 text-fg-subtle" />
        <span>Tháng {String(selM).padStart(2, '0')}/{selY}</span>
      </button>

      <button
        type="button"
        aria-label="Tháng sau"
        onClick={() => onChange(shiftMonth(value, 1))}
        className={toolbarButton}
        title="Tháng sau"
      >
        <ChevronRight className="h-4 w-4" />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-30 mt-1.5 w-64 rounded-card border border-line bg-surface p-3 shadow-lg">
          <div className="mb-2.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setViewYear((y) => y - 1)}
              className="rounded p-1 text-fg-subtle hover:bg-raised hover:text-fg cursor-pointer"
              aria-label="Năm trước"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-semibold tnum text-fg">{viewYear}</span>
            <button
              type="button"
              onClick={() => setViewYear((y) => y + 1)}
              className="rounded p-1 text-fg-subtle hover:bg-raised hover:text-fg cursor-pointer"
              aria-label="Năm sau"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {Array.from({ length: 12 }, (_, idx) => {
              const mNum = idx + 1;
              const ym = `${viewYear}-${String(mNum).padStart(2, '0')}`;
              const active = ym === value;
              return (
                <button
                  key={ym}
                  type="button"
                  onClick={() => {
                    onChange(ym);
                    setOpen(false);
                  }}
                  className={`cursor-pointer rounded-control py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-brand text-white'
                      : 'text-fg-body hover:bg-raised'
                  }`}
                >
                  Tháng {mNum}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

const getPeriodIsoRange = (periodType: KpiPeriod, periodValue: string): { from: string; to: string } => {
  if (periodType === 'WEEK') {
    const [y, m, d] = periodValue.split('-').map(Number);
    const from = new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
    const to = new Date(y, m - 1, d + 6, 23, 59, 59, 999).toISOString();
    return { from, to };
  }
  const [y, m] = periodValue.split('-').map(Number);
  const from = new Date(y, m - 1, 1, 0, 0, 0, 0).toISOString();
  const to = new Date(y, m, 0, 23, 59, 59, 999).toISOString();
  return { from, to };
};

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const UserQrModal: React.FC<{
  target: { id: number; name: string; role?: string };
  onClose: () => void;
}> = ({ target, onClose }) => {
  const svgWrapRef = useRef<HTMLDivElement>(null);
  const qrUrl = `${window.location.origin}/kpis/plan/${target.id}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(qrUrl);
      notify.success('Đã sao chép đường dẫn QR.');
    } catch {
      notify.error('Không sao chép được đường dẫn.');
    }
  };

  const downloadSvg = () => {
    const svg = svgWrapRef.current?.querySelector('svg');
    if (!svg) return;
    const data = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([data], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qr-kpi-${target.id}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      title={`Mã QR kế hoạch — ${target.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={copyLink}>
            <Copy className="h-4 w-4" />
            Sao chép link
          </button>
          <button type="button" className={primaryButton} onClick={downloadSvg}>
            <Download className="h-4 w-4" />
            Tải ảnh QR
          </button>
        </>
      }
    >
      <div className="flex flex-col items-center gap-3 py-2 text-center">
        <div ref={svgWrapRef} className="rounded-card border border-line bg-white p-4">
          <QRCodeSVG value={qrUrl} size={196} level="M" />
        </div>
        <div>
          <p className="text-sm font-semibold text-fg">{target.name}</p>
          {target.role && (
            <p className="text-xs text-fg-subtle">{ROLE_LABEL[target.role as keyof typeof ROLE_LABEL] ?? target.role}</p>
          )}
        </div>
        <p className="max-w-full break-all rounded-control bg-surface-alt px-2.5 py-1.5 text-[11px] text-fg-subtle">
          {qrUrl}
        </p>
        <p className="text-xs text-fg-faint">
          Quét mã để mở nhanh KPI & kế hoạch công việc trong kỳ của thành viên này (yêu cầu đăng nhập).
        </p>
      </div>
    </Modal>
  );
};

const UserTasksPlanPanel: React.FC<{
  userId: number;
  userName: string;
  periodType: KpiPeriod;
  periodValue: string;
  isSelfView?: boolean;
}> = ({ userId, userName, periodType, periodValue, isSelfView = false }) => {
  const { from, to } = useMemo(() => getPeriodIsoRange(periodType, periodValue), [periodType, periodValue]);

  const { data, isLoading } = useQuery({
    queryKey: ['kpi-user-tasks', userId, isSelfView, from, to],
    queryFn: async () => {
      const res = await api.get<{ tasks: Task[]; total: number }>('/tasks', {
        params: isSelfView
          ? { view: 'mine', from, to, limit: 50 }
          : { view: 'team', assignee_id: userId, from, to, limit: 50 },
      });
      return res.data;
    },
  });

  const tasks = data?.tasks ?? [];
  const doneCount = tasks.filter((t) => t.status === 'DONE').length;

  const fmtDate = (iso: string | null) => {
    if (!iso) return '—';
    const dt = new Date(iso);
    return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
  };

  return (
    <Panel
      title={`Kế hoạch công việc của ${userName}`}
      subtitle={
        isLoading
          ? 'Đang tải danh sách công việc…'
          : `${tasks.length} công việc trong kỳ · ${doneCount} đã hoàn thành`
      }
      actions={
        <Link to="/tasks" className="text-xs font-medium text-brand hover:underline">
          Mở trang Công việc →
        </Link>
      }
    >
      {isLoading ? (
        <p className="py-5 text-center text-sm text-fg-subtle">Đang tải công việc…</p>
      ) : tasks.length === 0 ? (
        <p className="py-5 text-center text-sm text-fg-faint">Chưa có công việc nào được xếp lịch trong kỳ này.</p>
      ) : (
        <div className="divide-y divide-divider">
          {tasks.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className={`h-2 w-2 shrink-0 rounded-full ${TASK_STATUS_DOT[t.status]}`} />
                <span className={`truncate text-sm font-medium ${t.status === 'DONE' ? 'line-through text-fg-faint' : 'text-fg'}`}>
                  {t.title}
                </span>
                <span className="shrink-0 rounded-chip bg-raised px-2 py-0.5 text-[11px] text-fg-muted">
                  {TASK_TYPE_LABEL[t.type]}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-3 text-xs text-fg-subtle">
                <span className="tnum">{fmtDate(t.start_at ?? t.due_at ?? null)}</span>
                <span className="font-medium text-fg-body">{TASK_STATUS_LABEL[t.status]}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
};

const KpisPage: React.FC = () => {
  const { user } = useAuth();
  const { users } = useUsers();
  const readOnly = useReadOnly();
  // Ban lãnh đạo xem KPI cả team như quản lý, nhưng không sửa được
  const isManager = isManagerRole(user?.role) || (user?.permissions ?? []).includes('media.kpi') || readOnly;
  const [searchParams, setSearchParams] = useSearchParams();
  const memberParam = Number(searchParams.get('member')) || null;

  const [periodType, setPeriodType] = useState<KpiPeriod>('WEEK');
  const [month, setMonth] = useState(currentMonth());
  const [weekStart, setWeekStart] = useState(currentWeekMonday());
  const [ownerFilter, setOwnerFilter] = useState<'ALL' | 'MINE' | number>(() => (memberParam ? 'MINE' : 'ALL'));
  // Dành cho Admin/Quản lý: click vào card User (hoặc quét QR ?member=) để xem chi tiết KPI + Kế hoạch việc
  const [selectedCard, setSelectedCard] = useState<number | 'TEAM' | null>(memberParam);
  const [qrTarget, setQrTarget] = useState<{ id: number; name: string; role?: string } | null>(null);

  useEffect(() => {
    if (!memberParam) return;
    if (isManager) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedCard(memberParam);
    } else if (user?.id && memberParam === user.id) {
      setOwnerFilter('MINE');
    }
  }, [memberParam, isManager, user?.id]);

  const selectCard = (next: number | 'TEAM' | null) => {
    setSelectedCard(next);
    const params = new URLSearchParams(searchParams);
    if (typeof next === 'number') params.set('member', String(next));
    else params.delete('member');
    setSearchParams(params, { replace: true });
  };

  const periodValue = periodType === 'WEEK' ? weekStart : month;
  const filterOwnerId = isManager
    ? undefined
    : (ownerFilter === 'MINE' ? user?.id : ownerFilter === 'ALL' ? undefined : ownerFilter);

  const { data, isLoading } = useKpis({ period_type: periodType, month: periodValue, owner_id: filterOwnerId });
  const save = useSaveKpi();
  const clone = useCloneKpis();
  const remove = useDeleteKpi();
  const [editing, setEditing] = useState<KpiItem | null | undefined>(undefined);

  const allItems = useMemo(() => data?.items ?? [], [data?.items]);

  const items = useMemo(() => {
    if (!isManager || selectedCard === null) return allItems;
    if (selectedCard === 'TEAM') return allItems.filter((i) => i.owner_id === null);
    return allItems.filter((i) => i.owner_id === selectedCard);
  }, [allItems, isManager, selectedCard]);

  const approvedUsers = useMemo(() => users.filter((u) => u.approved), [users]);
  const selectedUserObj = typeof selectedCard === 'number'
    ? approvedUsers.find((u) => u.id === selectedCard) ?? null
    : null;
  const teamOnlyItems = useMemo(() => allItems.filter((i) => i.owner_id === null), [allItems]);

  const withTarget = items.filter((i) => i.progress_pct !== null && i.progress_pct !== undefined);
  const completedCount = withTarget.filter((i) => (i.progress_pct ?? 0) >= 100).length;
  const inProgressCount = withTarget.length - completedCount;
  const avgProgress = withTarget.length > 0
    ? Math.round((withTarget.reduce((acc, i) => acc + Math.min(100, i.progress_pct ?? 0), 0) / withTarget.length) * 10) / 10
    : null;

  const canEditItem = (item: KpiItem) => !readOnly && (isManager || (user?.id !== undefined && item.owner_id === user.id));

  const selection = useRowSelection(items.filter(canEditItem).map((i) => i.id));
  const bulkDelete = useBulkDelete({ path: '/kpis/bulk-delete', noun: 'KPI', invalidate: ['kpis'] });

  const handleDelete = async (item: KpiItem) => {
    if (!(await confirmDialog({ title: `Xoá KPI "${item.name}"?`, danger: true, confirmLabel: 'Xoá' }))) return;
    try {
      await remove.mutateAsync(item.id);
      notify.success('Đã xoá KPI.');
    } catch (err) {
      notify.error(err, 'Không xoá được KPI.');
    }
  };

  const handleClone = async () => {
    try {
      const targetOwnerForClone = isManager
        ? (typeof selectedCard === 'number' ? selectedCard : undefined)
        : user?.id;
      const res = await clone.mutateAsync({
        period_type:   periodType,
        target_period: periodValue,
        owner_id:      targetOwnerForClone,
      });
      if (res.created_count === 0) {
        notify.info(`Tất cả KPI từ kỳ trước (${res.source_period}) đã có sẵn trong kỳ này.`);
      } else {
        notify.success(`Đã sao chép ${res.created_count} KPI từ ${res.source_period}.`);
      }
    } catch (err) {
      notify.error(err, 'Không sao chép được KPI từ kỳ trước.');
    }
  };

  const inlineUpdate = async (item: KpiItem, patch: Partial<KpiItem>) => {
    try {
      await save.mutateAsync({ id: item.id, ...patch });
    } catch (err) {
      notify.error(err, 'Không cập nhật được KPI.');
      throw err;
    }
  };

  const panelTitle = selectedUserObj
    ? `KPI của ${selectedUserObj.name} · ${periodType === 'WEEK' ? formatWeekRange(weekStart) : (data?.month ?? month)}`
    : selectedCard === 'TEAM'
      ? `KPI chung cả team · ${periodType === 'WEEK' ? formatWeekRange(weekStart) : (data?.month ?? month)}`
      : periodType === 'WEEK'
        ? `Kế hoạch KPI tuần (${formatWeekRange(weekStart)})`
        : `Kế hoạch KPI tháng ${data?.month ?? month}`;

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className={pageTitle}>Kế hoạch KPI</h1>
            <p className="mt-1 text-sm text-fg-subtle">
              Mỗi thành viên có thể tự tạo, sao chép từ kỳ trước và bấm trực tiếp vào ô Mục tiêu / Thực tế / Ghi chú để cập nhật nhanh.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-control border border-line bg-surface-alt p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPeriodType('WEEK')}
                className={`cursor-pointer rounded-[6px] px-2.5 py-1.5 font-medium ${periodType === 'WEEK' ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle'}`}
              >
                Theo tuần
              </button>
              <button
                type="button"
                onClick={() => setPeriodType('MONTH')}
                className={`cursor-pointer rounded-[6px] px-2.5 py-1.5 font-medium ${periodType === 'MONTH' ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle'}`}
              >
                Theo tháng
              </button>
            </div>

            {periodType === 'MONTH' ? (
              <MonthCalendarPicker value={month} onChange={setMonth} />
            ) : (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Tuần trước"
                  onClick={() => setWeekStart((w) => shiftWeek(w, -7))}
                  className={toolbarButton}
                  title="Tuần trước"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <DatePicker
                  value={weekStart}
                  onChange={(v) => v && setWeekStart(normalizeToMonday(v))}
                  clearable={false}
                  size="sm"
                  className="w-36"
                  aria-label="Chọn tuần"
                />
                <button
                  type="button"
                  aria-label="Tuần sau"
                  onClick={() => setWeekStart((w) => shiftWeek(w, 7))}
                  className={toolbarButton}
                  title="Tuần sau"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              className={toolbarButton}
              onClick={handleClone}
              disabled={clone.isPending}
              title="Sao chép danh sách mục tiêu từ tuần/tháng trước"
            >
              <Copy className="h-4 w-4" />
              {clone.isPending ? 'Đang chép…' : 'Sao chép kỳ trước'}
            </button>

            {user && (
              <button
                type="button"
                className={toolbarButton}
                onClick={() => setQrTarget({ id: user.id, name: user.name, role: user.role })}
                title="Lấy mã QR dẫn tới kế hoạch & KPI của bạn"
              >
                <QrCode className="h-4 w-4" />
                Mã QR của tôi
              </button>
            )}

            <button type="button" className={primaryButton} hidden={readOnly} onClick={() => setEditing(null)}>
              <Plus className="h-4 w-4" />
              Thêm KPI
            </button>
          </div>
        </div>

        {items.length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-card border border-line bg-surface px-4 py-3">
              <p className="text-xs text-fg-subtle">Tổng hạng mục KPI</p>
              <p className="mt-1 text-xl font-semibold tnum text-fg">{items.length}</p>
            </div>
            <div className="rounded-card border border-line bg-surface px-4 py-3">
              <p className="text-xs text-fg-subtle">Đã đạt (≥ 100%)</p>
              <p className="mt-1 text-xl font-semibold tnum text-emerald-600">{completedCount}</p>
            </div>
            <div className="rounded-card border border-line bg-surface px-4 py-3">
              <p className="text-xs text-fg-subtle">Đang thực hiện</p>
              <p className="mt-1 text-xl font-semibold tnum text-fg">{inProgressCount}</p>
            </div>
            <div className="rounded-card border border-line bg-surface px-4 py-3">
              <p className="text-xs text-fg-subtle">Tiến độ trung bình</p>
              <p className="mt-1 text-xl font-semibold tnum text-brand">{avgProgress !== null ? `${avgProgress}%` : '—'}</p>
            </div>
          </div>
        )}

        {isManager && approvedUsers.length > 0 && (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                <Users className="h-3.5 w-3.5" />
                Nhân sự & Kế hoạch ({approvedUsers.length})
              </h2>
              {selectedCard !== null && (
                <button
                  type="button"
                  onClick={() => selectCard(null)}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-brand hover:underline"
                >
                  <X className="h-3.5 w-3.5" />
                  Xem tất cả thành viên
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {approvedUsers.map((u) => {
                const uItems = allItems.filter((i) => i.owner_id === u.id);
                const uTarget = uItems.filter((i) => i.progress_pct !== null && i.progress_pct !== undefined);
                const uDone = uTarget.filter((i) => (i.progress_pct ?? 0) >= 100).length;
                const uAvg = uTarget.length > 0
                  ? Math.round((uTarget.reduce((acc, i) => acc + Math.min(100, i.progress_pct ?? 0), 0) / uTarget.length) * 10) / 10
                  : null;
                const isSelected = selectedCard === u.id;

                return (
                  <div
                    key={u.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => selectCard(isSelected ? null : u.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectCard(isSelected ? null : u.id);
                      }
                    }}
                    className={`group flex cursor-pointer flex-col gap-2.5 rounded-card border p-3.5 text-left transition ${
                      isSelected
                        ? 'border-brand bg-brand-soft/20 ring-1 ring-brand/30'
                        : 'border-line bg-surface hover:border-brand/50 hover:bg-surface-alt/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                          isSelected ? 'bg-brand text-white' : 'bg-brand-soft text-brand-text'
                        }`}>
                          {getInitials(u.name)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-fg">{u.name}</p>
                          <p className="truncate text-[11px] text-fg-subtle">{ROLE_LABEL[u.role]}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="rounded-chip bg-raised px-2 py-0.5 text-[11px] font-medium tnum text-fg-muted">
                          {uItems.length} KPI
                        </span>
                        <button
                          type="button"
                          aria-label={`Mã QR của ${u.name}`}
                          title="Xem mã QR"
                          onClick={(e) => {
                            e.stopPropagation();
                            setQrTarget({ id: u.id, name: u.name, role: u.role });
                          }}
                          className="cursor-pointer rounded p-1 text-fg-subtle transition hover:bg-raised hover:text-brand"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {uItems.length > 0 ? (
                      <>
                        <div className="flex flex-col gap-1 text-xs text-fg-subtle">
                          {uItems.slice(0, 2).map((ki) => (
                            <div key={ki.id} className="flex items-center justify-between gap-2">
                              <span className="truncate">• {ki.name}</span>
                              <span className="shrink-0 tnum font-medium text-fg-body">
                                {ki.progress_pct !== null && ki.progress_pct !== undefined ? `${ki.progress_pct}%` : '—'}
                              </span>
                            </div>
                          ))}
                          {uItems.length > 2 && (
                            <span className="text-[11px] text-fg-faint">+{uItems.length - 2} mục tiêu khác</span>
                          )}
                        </div>
                        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
                            <div
                              className={`h-full rounded-full ${uAvg !== null && uAvg >= 100 ? 'bg-emerald-500' : 'bg-brand'}`}
                              style={{ width: `${Math.min(100, Math.max(0, uAvg ?? 0))}%` }}
                            />
                          </div>
                          <span className="shrink-0 text-[11px] font-medium tnum text-fg-subtle">
                            {uDone}/{uTarget.length || uItems.length} đạt
                          </span>
                        </div>
                      </>
                    ) : (
                      <p className="mt-auto pt-1 text-xs text-fg-faint">Chưa có KPI kỳ này · bấm để xem việc & thêm</p>
                    )}
                  </div>
                );
              })}

              {teamOnlyItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => selectCard(selectedCard === 'TEAM' ? null : 'TEAM')}
                  className={`flex cursor-pointer flex-col gap-2.5 rounded-card border p-3.5 text-left transition ${
                    selectedCard === 'TEAM'
                      ? 'border-brand bg-brand-soft/20 ring-1 ring-brand/30'
                      : 'border-line bg-surface hover:border-brand/50 hover:bg-surface-alt/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-raised text-fg-muted">
                        <Users className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-fg">Chung cả team</p>
                        <p className="text-[11px] text-fg-subtle">Mục tiêu chung</p>
                      </div>
                    </div>
                    <span className="rounded-chip bg-raised px-2 py-0.5 text-[11px] font-medium tnum text-fg-muted">
                      {teamOnlyItems.length} KPI
                    </span>
                  </div>
                  <div className="flex flex-col gap-1 text-xs text-fg-subtle">
                    {teamOnlyItems.slice(0, 2).map((ki) => (
                      <div key={ki.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">• {ki.name}</span>
                        <span className="shrink-0 tnum font-medium text-fg-body">
                          {ki.progress_pct !== null && ki.progress_pct !== undefined ? `${ki.progress_pct}%` : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </button>
              )}
            </div>
          </div>
        )}

        <Panel
          title={panelTitle}
          subtitle="Mọi thành viên tự tạo và cập nhật KPI của mình trực tiếp trên bảng; KPI Tự động tự cộng từ bài đăng, video, số liệu kênh & công việc."
          actions={
            !isManager ? (
              <div className="inline-flex rounded-control border border-line bg-surface-alt p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setOwnerFilter('ALL')}
                  className={`cursor-pointer rounded-[6px] px-2.5 py-1 font-medium ${ownerFilter === 'ALL' ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle'}`}
                >
                  Cả team
                </button>
                <button
                  type="button"
                  onClick={() => setOwnerFilter('MINE')}
                  className={`cursor-pointer rounded-[6px] px-2.5 py-1 font-medium ${ownerFilter === 'MINE' ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle'}`}
                >
                  Của tôi
                </button>
              </div>
            ) : selectedCard !== null ? (
              <button type="button" className={toolbarButton} onClick={() => selectCard(null)}>
                Xem tất cả
              </button>
            ) : undefined
          }
        >
          {isLoading ? (
            <p className="py-6 text-center text-sm text-fg-subtle">Đang tải dữ liệu…</p>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <p className="text-sm text-fg-faint">Chưa có KPI nào cho kỳ này.</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button type="button" className={toolbarButton} onClick={handleClone} disabled={clone.isPending}>
                  <Copy className="h-4 w-4" />
                  Sao chép từ kỳ trước
                </button>
                {user && (
              <button
                type="button"
                className={toolbarButton}
                onClick={() => setQrTarget({ id: user.id, name: user.name, role: user.role })}
                title="Lấy mã QR dẫn tới kế hoạch & KPI của bạn"
              >
                <QrCode className="h-4 w-4" />
                Mã QR của tôi
              </button>
            )}

            <button type="button" className={primaryButton} hidden={readOnly} onClick={() => setEditing(null)}>
                  <Plus className="h-4 w-4" />
                  Tạo KPI mới
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
            <BulkActionBar
              count={selection.selectedIds.length}
              noun="KPI"
              busy={bulkDelete.isPending}
              onClear={selection.clear}
              onDelete={async () => { if (await bulkDelete.run(selection.selectedIds)) selection.clear(); }}
            />
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-divider text-xs font-medium text-fg-subtle">
                    <th className="w-8 py-2.5 pr-2"><SelectAllCheckbox selection={selection} disabled={!items.some(canEditItem)} /></th>
                    <th className="py-2.5 pr-3">Hạng mục</th>
                    <th className="py-2.5 px-3">Phụ trách</th>
                    <th className="py-2.5 px-3 text-right">Mục tiêu</th>
                    <th className="py-2.5 px-3 text-right">Thực tế</th>
                    <th className="py-2.5 px-3 text-right">Đạt (%)</th>
                    <th className="py-2.5 px-3">Nguồn</th>
                    <th className="py-2.5 px-3">Ghi chú</th>
                    <th className="py-2.5 pl-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {items.map((item) => {
                    const editable = canEditItem(item);
                    const pct = item.progress_pct ?? null;
                    return (
                      <tr key={item.id} className={selection.isSelected(item.id) ? 'bg-brand-soft' : 'hover:bg-surface-alt/50'}>
                        <td className="w-8 py-2.5 pr-2">
                          <SelectCheckbox
                            checked={selection.isSelected(item.id)}
                            onChange={() => selection.toggle(item.id)}
                            disabled={!editable}
                            label={`Chọn KPI "${item.name}"`}
                          />
                        </td>
                        <td className="py-2.5 pr-3 font-medium text-fg">
                          {item.name}
                          {item.unit && <span className="ml-1.5 text-xs font-normal text-fg-faint">({item.unit})</span>}
                        </td>
                        <td className="py-2.5 px-3 text-fg-muted">{item.owner?.name ?? 'Cả team'}</td>
                        <td className="py-2.5 px-3 text-right">
                          <InlineNumberCell
                            value={item.target}
                            editable={editable}
                            onCommit={(next) => inlineUpdate(item, { target: next })}
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <InlineNumberCell
                            value={item.actual}
                            editable={editable && item.source === 'MANUAL'}
                            bold
                            onCommit={(next) => inlineUpdate(item, { actual: next })}
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right tnum">
                          {pct !== null ? (
                            <div className="inline-flex flex-col items-end gap-1">
                              <span className={pct >= 100 ? 'font-semibold text-emerald-600' : 'text-fg-body'}>
                                {pct}%
                              </span>
                              <div className="h-1 w-16 overflow-hidden rounded-full bg-raised">
                                <div
                                  className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-500' : 'bg-brand'}`}
                                  style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                />
                              </div>
                            </div>
                          ) : '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-flex rounded-chip px-2 py-0.5 text-xs font-medium ${
                            item.source === 'AUTO' ? 'bg-brand-soft text-brand-text' : 'bg-raised text-fg-muted'
                          }`}>
                            {item.source === 'AUTO' ? 'Tự động' : 'Nhập tay'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <InlineTextCell
                            value={item.note}
                            editable={editable}
                            onCommit={(next) => inlineUpdate(item, { note: next })}
                          />
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          {editable ? (
                            <div className="inline-flex items-center gap-1">
                              <button type="button" aria-label="Sửa KPI" className="rounded p-2 text-fg-subtle transition hover:bg-raised hover:text-fg cursor-pointer" onClick={() => setEditing(item)} title="Sửa chi tiết">
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button type="button" aria-label="Xoá KPI" className="rounded p-2 text-fg-subtle transition hover:bg-raised hover:text-danger cursor-pointer" onClick={() => handleDelete(item)} title="Xoá">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-fg-faint">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </div>
          )}
        </Panel>

        {isManager && selectedUserObj && (
          <UserTasksPlanPanel
            userId={selectedUserObj.id}
            userName={selectedUserObj.name}
            periodType={periodType}
            periodValue={periodValue}
          />
        )}

        {!isManager && ownerFilter === 'MINE' && user && (
          <UserTasksPlanPanel
            userId={user.id}
            userName={user.name}
            periodType={periodType}
            periodValue={periodValue}
            isSelfView
          />
        )}
      </div>

      {qrTarget && (
        <UserQrModal target={qrTarget} onClose={() => setQrTarget(null)} />
      )}

      {editing !== undefined && (
        <KpiFormModal
          periodType={periodType}
          periodValue={periodValue}
          isManager={isManager}
          currentUserId={user?.id}
          defaultOwnerId={typeof selectedCard === 'number' ? selectedCard : (typeof filterOwnerId === 'number' ? filterOwnerId : undefined)}
          kpi={editing}
          onClose={() => setEditing(undefined)}
        />
      )}
    </AppLayout>
  );
};

export default KpisPage;
