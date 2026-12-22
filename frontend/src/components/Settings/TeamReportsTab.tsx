import React, { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Download, QrCode } from 'lucide-react';
import api from '../../services/api';
import { Modal } from '../Media/MediaUi';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '../ui/table';
import { DatePicker } from '../ui/date-picker';
import { primaryButton } from '../../constants/ui';
import { confirmDialog, notify } from '../../lib/notify';

/* ==========================================================================
   CÀI ĐẶT → QR BÁO CÁO TEAM (chỉ admin)
   --------------------------------------------------------------------------
   Thành viên nhập task / KPI như thường lệ. Admin chọn một ngày hoặc một tuần
   để tạo mã QR; quét mã ra trang báo cáo (kèm nút tải file Word) tổng quan việc của cả team trong kỳ đó
   (deadline cần chú ý, việc từng người, KPI, chiến dịch) — dữ liệu tính lúc
   quét. Mã nào lỡ phát nhầm thì thu hồi.
   ========================================================================== */

type Period = 'DAY' | 'WEEK';

interface ReportShare {
  id: number;
  period: Period;
  start_date: string;
  end_date: string;
  created_at: string;
  created_by: string | null;
  revoked: boolean;
  qr: string | null;
}

interface Preview {
  period: Period;
  start_date: string;
  end_date: string;
  members: { id: number; name: string; total: number; done: number; late: number }[];
  kpis: number;
  campaigns: number;
}

const KEY = ['teamReports'];
const TZ = 'Asia/Ho_Chi_Minh';

const todayYmd = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const d2 = (iso: string, withYear = false) =>
  new Date(iso).toLocaleDateString('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit', ...(withYear ? { year: 'numeric' } : {}) });
const periodLabel = (p: Period, start: string, end: string) =>
  p === 'DAY'
    ? `Ngày ${new Date(start).toLocaleDateString('vi-VN', { timeZone: TZ, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}`
    : `Tuần ${d2(start)} – ${d2(end, true)}`;

const downloadQr = (r: { qr: string | null; period: Period; start_date: string }) => {
  if (!r.qr) return;
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(r.start_date));
  const a = document.createElement('a');
  a.href = r.qr;
  a.download = `qr-bao-cao-team-${r.period === 'DAY' ? 'ngay' : 'tuan'}-${ymd}.png`;
  a.click();
};

const segBtn = (active: boolean) =>
  `cursor-pointer rounded-[6px] px-3 py-1.5 text-xs font-medium ${active ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle hover:text-fg'}`;

export const TeamReportsTab: React.FC = () => {
  const qc = useQueryClient();
  const [period, setPeriod] = useState<Period>('WEEK');
  const [date, setDate] = useState(todayYmd);
  const [shown, setShown] = useState<ReportShare | null>(null);

  const preview = useQuery({
    queryKey: ['teamReportPreview', period, date],
    queryFn: async () => (await api.get(`/team-reports/preview?period=${period}&date=${date}`)).data as Preview,
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(date),
    placeholderData: keepPreviousData,
  });

  const { data: shares = [], isLoading } = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.get('/team-reports')).data as ReportShare[],
  });

  const create = useMutation({
    mutationFn: async () => (await api.post('/team-reports', { period, date })).data as ReportShare,
    onSuccess: (r) => {
      qc.setQueryData<ReportShare[]>(KEY, (old) => [r, ...(old ?? [])]);
      setShown(r);
    },
    onError: (err) => notify.error(err, 'Không tạo được mã QR.'),
  });

  const revoke = useMutation({
    mutationFn: async (id: number) => (await api.delete(`/team-reports/${id}`)).data as ReportShare,
    onSuccess: (r) => {
      qc.setQueryData<ReportShare[]>(KEY, (old) => old?.map((x) => (x.id === r.id ? r : x)));
      notify.success('Đã thu hồi mã QR.');
    },
    onError: (err) => notify.error(err, 'Không thu hồi được mã QR.'),
  });

  const askRevoke = async (r: ReportShare) => {
    if (!(await confirmDialog({
      title: 'Thu hồi mã QR này?',
      message: `${periodLabel(r.period, r.start_date, r.end_date)}. Ai quét mã này sẽ không mở được báo cáo nữa.`,
      confirmLabel: 'Thu hồi',
      danger: true,
    }))) return;
    revoke.mutate(r.id);
  };

  const p = preview.data;
  const totals = p
    ? {
        people: p.members.filter((m) => m.total > 0).length,
        tasks: p.members.reduce((n, m) => n + m.total, 0),
        done: p.members.reduce((n, m) => n + m.done, 0),
        late: p.members.reduce((n, m) => n + m.late, 0),
      }
    : null;

  return (
    <div className="flex flex-col gap-5">
      {/* Tạo mã */}
      <section className="rounded-card border border-line bg-surface">
        <div className="border-b border-divider px-4 py-3">
          <h2 className="text-md font-semibold text-fg">Tạo mã QR báo cáo team</h2>
          <p className="mt-0.5 max-w-[72ch] text-xs text-fg-subtle">
            Quét mã sẽ ra trang báo cáo trên điện thoại, kèm nút tải file Word, tổng quan việc của cả team trong kỳ đã chọn: deadline cần chú ý, việc từng thành viên, KPI và chiến dịch.
            Số liệu luôn là mới nhất tại lúc quét.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3 px-4 py-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-fg-subtle">Kỳ báo cáo</span>
            <div className="inline-flex rounded-control border border-line bg-surface-alt p-0.5" role="group" aria-label="Kỳ báo cáo">
              <button type="button" className={segBtn(period === 'DAY')} aria-pressed={period === 'DAY'} onClick={() => setPeriod('DAY')}>Theo ngày</button>
              <button type="button" className={segBtn(period === 'WEEK')} aria-pressed={period === 'WEEK'} onClick={() => setPeriod('WEEK')}>Theo tuần</button>
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-fg-subtle">{period === 'DAY' ? 'Ngày' : 'Một ngày bất kỳ trong tuần'}</span>
            <DatePicker
              value={date}
              onChange={(v) => v && setDate(v)}
              clearable={false}
              size="sm"
              className="w-40"
            />
          </label>
          <button
            type="button"
            className={`${primaryButton} ml-auto`}
            onClick={() => create.mutate()}
            disabled={create.isPending || !p}
          >
            <QrCode className="h-3.5 w-3.5" /> {create.isPending ? 'Đang tạo…' : 'Tạo mã QR'}
          </button>
        </div>

        {/* Xem trước kỳ báo cáo */}
        <div className="border-t border-divider px-4 py-3">
          {preview.isLoading ? (
            <div className="skeleton h-16" />
          ) : preview.error ? (
            <p className="text-sm text-danger">Không xem trước được: {(preview.error as Error).message}</p>
          ) : p && totals ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-fg">
                <span className="font-semibold">{periodLabel(p.period, p.start_date, p.end_date)}</span>
                <span className="text-fg-subtle">
                  {' '}— {totals.people} người có việc · {totals.tasks} việc · {totals.done} đã xong ·{' '}
                </span>
                <span className={totals.late > 0 ? 'font-medium text-danger' : 'text-fg-subtle'}>{totals.late} trễ hạn</span>
                <span className="text-fg-subtle"> · {p.kpis} KPI · {p.campaigns} chiến dịch</span>
              </p>
              {p.members.length > 0 && (
                <ul className="flex flex-wrap gap-1.5">
                  {p.members.map((m) => (
                    <li
                      key={m.id}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${m.total === 0 ? 'border-line text-fg-faint' : 'border-line text-fg-body'}`}
                    >
                      {m.name}
                      <span className="tnum text-fg-subtle">{m.done}/{m.total}</span>
                      {m.late > 0 && <span className="tnum font-medium text-danger">· {m.late} trễ</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      </section>

      {/* Mã đã tạo */}
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-fg">Mã đã tạo</h2>
        <TableContainer>
          <Table>
            <TableHeader>
              <TableRow className="bg-surface-alt">
                <TableHead className="w-[84px]">Mã QR</TableHead>
                <TableHead>Kỳ báo cáo</TableHead>
                <TableHead className="hidden md:table-cell">Người tạo</TableHead>
                <TableHead className="hidden sm:table-cell">Tạo lúc</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead className="w-[96px]"><span className="sr-only">Thao tác</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={6}><div className="skeleton h-12" /></TableCell></TableRow>
              ) : shares.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-sm text-fg-subtle">
                    Chưa có mã nào. Chọn kỳ báo cáo ở trên rồi bấm "Tạo mã QR".
                  </TableCell>
                </TableRow>
              ) : (
                shares.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      {r.qr ? (
                        <button
                          type="button"
                          onClick={() => setShown(r)}
                          aria-label="Xem mã QR lớn"
                          className="block cursor-pointer rounded-control border border-line bg-white p-1 transition hover:border-line-strong"
                        >
                          <img src={r.qr} alt="" className="h-12 w-12" />
                        </button>
                      ) : (
                        <span className="flex h-14 w-14 items-center justify-center rounded-control border border-dashed border-line text-fg-faint">
                          <Ban className="h-4 w-4" />
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="text-[13px] font-medium text-fg">{periodLabel(r.period, r.start_date, r.end_date)}</div>
                      <div className="text-xs text-fg-subtle">{r.period === 'DAY' ? 'Theo ngày' : 'Theo tuần'}</div>
                    </TableCell>
                    <TableCell className="hidden text-[13px] md:table-cell">{r.created_by ?? '—'}</TableCell>
                    <TableCell className="tnum hidden whitespace-nowrap text-[13px] text-fg-subtle sm:table-cell">
                      {new Date(r.created_at).toLocaleString('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-fg-body">
                        <span className={`h-1.5 w-1.5 rounded-full ${r.revoked ? 'bg-fg-faint' : 'bg-ok'}`} />
                        {r.revoked ? 'Đã thu hồi' : 'Đang dùng'}
                      </span>
                    </TableCell>
                    <TableCell>
                      {!r.revoked && (
                        <div className="flex items-center justify-end gap-0.5">
                          <button
                            type="button"
                            onClick={() => downloadQr(r)}
                            title="Tải ảnh QR"
                            aria-label="Tải ảnh QR"
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-control text-fg-subtle transition hover:bg-raised hover:text-fg"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => askRevoke(r)}
                            disabled={revoke.isPending && revoke.variables === r.id}
                            title="Thu hồi"
                            aria-label="Thu hồi mã QR"
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-control text-fg-subtle transition hover:bg-danger/10 hover:text-danger disabled:opacity-50"
                          >
                            <Ban className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </section>

      {shown?.qr && (
        <Modal title={periodLabel(shown.period, shown.start_date, shown.end_date)} onClose={() => setShown(null)}>
          <div className="flex flex-col items-center gap-4 text-center">
            <img src={shown.qr} alt="Mã QR báo cáo công việc team" className="h-64 w-64 rounded-control border border-line bg-white p-2" />
            <p className="max-w-sm text-sm text-fg-subtle">
              Quét mã bằng điện thoại để xem báo cáo công việc cả team trong kỳ này. In mã ra hoặc gửi ảnh mã cho người cần xem.
            </p>
            <button type="button" className={primaryButton} onClick={() => downloadQr(shown)}>
              <Download className="h-3.5 w-3.5" /> Tải ảnh QR
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
};
