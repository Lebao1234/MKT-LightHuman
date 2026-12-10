import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import {  Calendar, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { isManagerRole, ROLE_LABEL } from '../../constants/roles';
import { useUsers } from '../../hooks/useUsers';
import { useKpis } from '../../hooks/useMedia';
import { formatNumber } from '../../utils/formatters';
import { toolbarButton } from '../../constants/ui';
import api from '../../services/api';
import type { KpiPeriod } from '../../types/media';
import { TASK_STATUS_DOT, TASK_STATUS_LABEL, TASK_TYPE_LABEL, type Task } from '../../types/task';

const toLocalYmd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const currentWeekMonday = () => {
  const dt = new Date();
  const offset = (dt.getDay() + 6) % 7;
  dt.setDate(dt.getDate() - offset);
  return toLocalYmd(dt);
};

const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const shiftWeek = (mondayYmd: string, days: number) => {
  const [y, m, d] = mondayYmd.split('-').map(Number);
  return toLocalYmd(new Date(y, m - 1, d + days));
};

const shiftMonth = (ym: string, delta: number) => {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
};

const formatWeekRange = (mondayYmd: string) => {
  const [y, m, d] = mondayYmd.split('-').map(Number);
  const start = new Date(y, m - 1, d);
  const end = new Date(y, m - 1, d + 6);
  const fmt = (dt: Date) => `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
  return `${fmt(start)} – ${fmt(end)}/${end.getFullYear()}`;
};

const getPeriodIsoRange = (periodType: KpiPeriod, periodValue: string) => {
  if (periodType === 'WEEK') {
    const [y, m, d] = periodValue.split('-').map(Number);
    return {
      from: new Date(y, m - 1, d, 0, 0, 0, 0).toISOString(),
      to:   new Date(y, m - 1, d + 6, 23, 59, 59, 999).toISOString(),
    };
  }
  const [y, m] = periodValue.split('-').map(Number);
  return {
    from: new Date(y, m - 1, 1, 0, 0, 0, 0).toISOString(),
    to:   new Date(y, m, 0, 23, 59, 59, 999).toISOString(),
  };
};

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const KpiPlanDocPage: React.FC = () => {
  const { userId: paramId } = useParams<{ userId: string }>();
  const { user: currentUser } = useAuth();
  const { users } = useUsers();

  const targetUserId = Number(paramId) || currentUser?.id || 0;
  const targetUser = users.find((u) => u.id === targetUserId) ?? (currentUser?.id === targetUserId ? currentUser : null);
  const isManager = isManagerRole(currentUser?.role) || (currentUser?.permissions ?? []).includes('media.kpi');
  const isSelf = currentUser?.id === targetUserId;

  const [periodType, setPeriodType] = useState<KpiPeriod>('WEEK');
  const [weekStart, setWeekStart] = useState(currentWeekMonday());
  const [month, setMonth] = useState(currentMonth());

  const periodValue = periodType === 'WEEK' ? weekStart : month;
  const { from, to } = useMemo(() => getPeriodIsoRange(periodType, periodValue), [periodType, periodValue]);

  const { data: kpiData, isLoading: loadingKpis } = useKpis({
    period_type: periodType,
    month:       periodValue,
    owner_id:    targetUserId || undefined,
  });

  const { data: taskData, isLoading: loadingTasks } = useQuery({
    queryKey: ['kpi-doc-tasks', targetUserId, isSelf, isManager, from, to],
    enabled: Boolean(targetUserId),
    queryFn: async () => {
      const res = await api.get<{ tasks: Task[]; total: number }>('/tasks', {
        params: isSelf && !isManager
          ? { view: 'mine', from, to, limit: 100 }
          : { view: 'team', assignee_id: targetUserId, from, to, limit: 100 },
      });
      return res.data;
    },
  });

  const kpis = kpiData?.items ?? [];
  const tasks = taskData?.tasks ?? [];

  const withTarget = kpis.filter((k) => k.progress_pct !== null && k.progress_pct !== undefined);
  const kpiDoneCount = withTarget.filter((k) => (k.progress_pct ?? 0) >= 100).length;
  const avgProgress = withTarget.length > 0
    ? Math.round((withTarget.reduce((acc, k) => acc + Math.min(100, k.progress_pct ?? 0), 0) / withTarget.length) * 10) / 10
    : null;
  const taskDoneCount = tasks.filter((t) => t.status === 'DONE').length;

  const periodHeading = periodType === 'WEEK'
    ? `Tuần ${formatWeekRange(weekStart)}`
    : `Tháng ${month.split('-').reverse().join('/')}`;

  const fmtDate = (iso: string | null | undefined) => {
    if (!iso) return '—';
    const dt = new Date(iso);
    return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
  };

  return (
    <div className="min-h-dvh bg-canvas px-3 py-5 text-fg sm:px-6 sm:py-8">
      {/* Thanh điều hướng trên cùng (ẩn khi in) */}
      <div className="mx-auto mb-4 flex max-w-3xl flex-wrap items-center justify-between gap-2 print:hidden">

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-control border border-line bg-surface-alt p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setPeriodType('WEEK')}
              className={`cursor-pointer rounded-[6px] px-2.5 py-1 font-medium ${periodType === 'WEEK' ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle'}`}
            >
              Tuần
            </button>
            <button
              type="button"
              onClick={() => setPeriodType('MONTH')}
              className={`cursor-pointer rounded-[6px] px-2.5 py-1 font-medium ${periodType === 'MONTH' ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle'}`}
            >
              Tháng
            </button>
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              aria-label="Kỳ trước"
              onClick={() => periodType === 'WEEK' ? setWeekStart((w) => shiftWeek(w, -7)) : setMonth((m) => shiftMonth(m, -1))}
              className={toolbarButton}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="inline-flex items-center gap-1.5 px-2 text-xs font-medium tnum text-fg-body">
              <Calendar className="h-3.5 w-3.5 text-fg-subtle" />
              {periodHeading}
            </span>
            <button
              type="button"
              aria-label="Kỳ sau"
              onClick={() => periodType === 'WEEK' ? setWeekStart((w) => shiftWeek(w, 7)) : setMonth((m) => shiftMonth(m, 1))}
              className={toolbarButton}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button type="button" onClick={() => window.print()} className={toolbarButton}>
            <Printer className="h-4 w-4" />
            In / PDF
          </button>
        </div>
      </div>

      {/* Trang tài liệu kiểu Google Docs */}
      <article className="mx-auto max-w-3xl rounded-card border border-line bg-surface p-6 shadow-sm sm:p-10 print:border-0 print:p-0 print:shadow-none">
        {/* Tiêu đề hồ sơ */}
        <header className="border-b border-divider pb-6">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand text-base font-semibold text-white">
              {targetUser ? getInitials(targetUser.name) : '?'}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium uppercase tracking-wider text-fg-subtle">
                Hồ sơ Kế hoạch & KPI · {periodHeading}
              </p>
              <h1 className="mt-0.5 text-2xl font-bold text-fg">
                {targetUser?.name ?? `Thành viên #${targetUserId}`}
              </h1>
              {targetUser?.role && (
                <p className="text-sm text-fg-subtle">
                  {ROLE_LABEL[targetUser.role as keyof typeof ROLE_LABEL] ?? targetUser.role}
                </p>
              )}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-control bg-surface-alt px-3.5 py-2.5">
              <p className="text-[11px] text-fg-subtle">Hạng mục KPI</p>
              <p className="mt-0.5 text-lg font-semibold tnum text-fg">{kpis.length}</p>
            </div>
            <div className="rounded-control bg-surface-alt px-3.5 py-2.5">
              <p className="text-[11px] text-fg-subtle">KPI đạt ≥ 100%</p>
              <p className="mt-0.5 text-lg font-semibold tnum text-emerald-600">{kpiDoneCount}/{withTarget.length || kpis.length}</p>
            </div>
            <div className="rounded-control bg-surface-alt px-3.5 py-2.5">
              <p className="text-[11px] text-fg-subtle">Tiến độ TB</p>
              <p className="mt-0.5 text-lg font-semibold tnum text-brand">{avgProgress !== null ? `${avgProgress}%` : '—'}</p>
            </div>
            <div className="rounded-control bg-surface-alt px-3.5 py-2.5">
              <p className="text-[11px] text-fg-subtle">Công việc hoàn thành</p>
              <p className="mt-0.5 text-lg font-semibold tnum text-fg">{taskDoneCount}/{tasks.length}</p>
            </div>
          </div>
        </header>

        {/* Mục 1: KPI */}
        <section className="mt-7">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-subtle">
            1. Mục tiêu KPI ({periodHeading})
          </h2>
          {loadingKpis ? (
            <p className="py-4 text-sm text-fg-faint">Đang tải KPI…</p>
          ) : kpis.length === 0 ? (
            <p className="py-4 text-sm text-fg-faint">Chưa có mục tiêu KPI nào trong kỳ này.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-divider text-xs font-medium text-fg-subtle">
                    <th className="py-2 pr-3">Hạng mục</th>
                    <th className="py-2 px-3 text-right">Mục tiêu</th>
                    <th className="py-2 px-3 text-right">Thực tế</th>
                    <th className="py-2 px-3 text-right">Đạt</th>
                    <th className="py-2 pl-3">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {kpis.map((k) => {
                    const pct = k.progress_pct ?? null;
                    return (
                      <tr key={k.id}>
                        <td className="py-2.5 pr-3 font-medium text-fg">
                          {k.name}
                          {k.unit && <span className="ml-1 text-xs font-normal text-fg-faint">({k.unit})</span>}
                        </td>
                        <td className="py-2.5 px-3 text-right tnum">{k.target !== null ? formatNumber(k.target) : '—'}</td>
                        <td className="py-2.5 px-3 text-right font-semibold tnum text-fg">{k.actual !== null ? formatNumber(k.actual) : '—'}</td>
                        <td className="py-2.5 px-3 text-right tnum">
                          {pct !== null ? (
                            <span className={pct >= 100 ? 'font-semibold text-emerald-600' : 'text-fg-body'}>{pct}%</span>
                          ) : '—'}
                        </td>
                        <td className="py-2.5 pl-3 text-xs text-fg-subtle">{k.note ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Mục 2: Kế hoạch công việc */}
        <section className="mt-8 border-t border-divider pt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-subtle">
            2. Kế hoạch công việc trong kỳ ({tasks.length})
          </h2>
          {loadingTasks ? (
            <p className="py-4 text-sm text-fg-faint">Đang tải công việc…</p>
          ) : tasks.length === 0 ? (
            <p className="py-4 text-sm text-fg-faint">Chưa có công việc nào được xếp lịch trong kỳ này.</p>
          ) : (
            <ul className="mt-3 divide-y divide-divider">
              {tasks.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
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
                    <span className="tnum">{fmtDate(t.start_at ?? t.due_at)}</span>
                    <span className="font-medium text-fg-body">{TASK_STATUS_LABEL[t.status]}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </article>
    </div>
  );
};

export default KpiPlanDocPage;

