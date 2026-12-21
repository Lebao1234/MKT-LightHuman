import React, { useMemo, useState } from 'react';
import { useReadOnly } from '../../hooks/useReadOnly';
import { ChevronLeft, ChevronRight, Plus, Upload } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { formatNumber } from '../../components/Media/MediaUi';
import { WeeklyMetricsImportModal } from '../../components/Media/WeeklyMetricsImportModal';
import { ManualMetricModal } from '../../components/Media/ManualMetricModal';
import { ChangeCell, ChannelMetricTable } from '../../components/Media/ChannelMetricTable';
import { iconButton, pageTitle, primaryButton, toolbarButton } from '../../constants/ui';
import { useChannelMetricsInRange, useChannels } from '../../hooks/useMedia';
import { PLATFORMS } from '../../types/media';
import {
  buildChannelTable,
  buildOverall,
  monthEnd,
  monthStart,
  shiftMonth,
  weekRangeLabel,
  WEEKS,
  type MonthRef,
} from '../../lib/channelMetricsView';

/* ==========================================================================
   SỐ LIỆU
   --------------------------------------------------------------------------
   Xem theo THÁNG, chia 4 tuần như sheet "Số liệu tuần": khối tổng hợp tất cả
   kênh ở trên (mục E của sheet), rồi mỗi kênh một bảng với đúng bộ chỉ số của
   nền tảng đó. Nhập số: thả file CSV cả tháng, hoặc nhập tay từng kênh.
   ========================================================================== */

// Thứ tự kênh: theo thứ tự nền tảng như sheet (Facebook → LinkedIn → YouTube…)
const PLATFORM_ORDER = ['FACEBOOK', 'LINKEDIN', 'YOUTUBE', ...PLATFORMS.filter((p) => !['FACEBOOK', 'LINKEDIN', 'YOUTUBE'].includes(p))];

const currentMonth = (): MonthRef => {
  const d = new Date();
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
};

const OverallPanel: React.FC<{ lines: ReturnType<typeof buildOverall>; month: MonthRef; partial: boolean }> = ({ lines, month, partial }) => {
  const prev = `T${month.month === 1 ? 12 : month.month - 1}`;
  return (
    <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
      {lines.map((line) => (
        <div key={line.key} className="flex flex-col gap-3 rounded-card border border-line bg-surface px-4 py-3.5 shadow-card">
          <div>
            <p className="text-xs font-medium text-fg-subtle">{line.label} · tất cả kênh</p>
            <p className="tnum mt-1 text-[26px] font-semibold leading-none tracking-[-0.02em] text-fg">{formatNumber(line.total)}</p>
            <p className="tnum mt-1.5 text-xs text-fg-subtle">
              <ChangeCell now={line.total} before={line.prevTotal} />{' '}
              <span className="text-fg-faint">
                so với {prev}{line.prevTotal !== null && ` (${formatNumber(line.prevTotal)})`}{partial && ' · tháng chưa hết'}
              </span>
            </p>
          </div>
          <dl className="grid grid-cols-4 gap-1 border-t border-divider pt-2.5">
            {WEEKS.map((w, i) => (
              <div key={w} className="min-w-0">
                <dt className="text-2xs text-fg-faint" title={weekRangeLabel(month, w)}>Tuần {w}</dt>
                <dd className={`tnum truncate text-sm ${line.weeks[i] ? 'font-medium text-fg' : 'text-fg-faint'}`}>
                  {line.weeks[i] ? formatNumber(line.weeks[i]) : '—'}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
};

const MetricsPage: React.FC = () => {
  const readOnly = useReadOnly();
  const [month, setMonth] = useState<MonthRef>(currentMonth);
  const [importing, setImporting] = useState(false);
  // undefined = đóng; null = mở, chưa chọn kênh; số = mở sẵn cho kênh đó
  const [manualFor, setManualFor] = useState<number | null | undefined>(undefined);

  const { data: channels = [], isLoading: channelsLoading } = useChannels();
  const channelIds = useMemo(() => channels.map((c) => c.id), [channels]);
  // Lấy luôn tháng trước để có cột so sánh
  const { byChannel, isLoading } = useChannelMetricsInRange(channelIds, monthStart(shiftMonth(month, -1)), monthEnd(month));

  const now = currentMonth();
  const isCurrent = month.year === now.year && month.month === now.month;
  const isFuture = month.year > now.year || (month.year === now.year && month.month > now.month);

  const tables = useMemo(
    () =>
      channels
        .map((channel) => ({ channel, lines: buildChannelTable(channel.platform, byChannel.get(channel.id) ?? [], month) }))
        .sort(
          (a, b) =>
            PLATFORM_ORDER.indexOf(a.channel.platform) - PLATFORM_ORDER.indexOf(b.channel.platform) ||
            a.channel.name.localeCompare(b.channel.name, 'vi')
        ),
    [channels, byChannel, month]
  );
  const withData = tables.filter((t) => t.lines.length > 0);
  const withoutData = tables.filter((t) => t.lines.length === 0);
  const overall = useMemo(() => buildOverall([...byChannel.values()].flat(), month), [byChannel, month]);

  const loading = channelsLoading || isLoading;

  return (
    <AppLayout>
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className={pageTitle}>Số liệu</h1>
            <p className="mt-1 text-sm text-fg-subtle">Số liệu từng kênh theo tuần, đúng bộ chỉ số riêng của mỗi nền tảng.</p>
          </div>
          {!readOnly && <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={toolbarButton} onClick={() => setManualFor(null)}>
              <Plus className="h-3.5 w-3.5" /> Nhập tay
            </button>
            <button type="button" className={primaryButton} onClick={() => setImporting(true)}>
              <Upload className="h-3.5 w-3.5" /> Nhập từ file CSV
            </button>
          </div>}
        </div>

        <div className="flex items-center gap-2">
          <button type="button" className={iconButton} aria-label="Tháng trước" onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="tnum min-w-[8.5rem] text-center text-md font-semibold text-fg">Tháng {month.month}/{month.year}</span>
          <button type="button" className={iconButton} aria-label="Tháng sau" onClick={() => setMonth(shiftMonth(month, 1))} disabled={isCurrent || isFuture}>
            <ChevronRight className="h-4 w-4" />
          </button>
          {!isCurrent && (
            <button type="button" className={`${toolbarButton} ml-1`} onClick={() => setMonth(now)}>Về tháng này</button>
          )}
        </div>

        {loading ? (
          <div className="flex flex-col gap-3">
            <div className="skeleton h-32" />
            <div className="skeleton h-64" />
          </div>
        ) : (
          <>
            <OverallPanel lines={overall} month={month} partial={isCurrent} />

            {withData.length === 0 ? (
              <div className="rounded-card border border-dashed border-line bg-surface px-6 py-12 text-center">
                <p className="text-sm font-medium text-fg">Tháng {month.month}/{month.year} chưa có số liệu</p>
                <p className="mt-1 text-xs text-fg-subtle">Thả file CSV "Số liệu tuần" của tháng này, hoặc nhập tay từng kênh.</p>
              </div>
            ) : (
              withData.map(({ channel, lines }) => (
                <ChannelMetricTable
                  key={channel.id}
                  channel={channel}
                  lines={lines}
                  month={month}
                  partial={isCurrent}
                  onManualEntry={(id) => setManualFor(id)}
                />
              ))
            )}

            {withoutData.length > 0 && (
              <p className="text-xs text-fg-faint">
                Chưa có số tháng {month.month} và tháng trước: {withoutData.map((t) => t.channel.name).join(', ')}.
              </p>
            )}
          </>
        )}
      </div>

      {importing && <WeeklyMetricsImportModal onClose={() => setImporting(false)} />}
      {manualFor !== undefined && <ManualMetricModal initialChannelId={manualFor} onClose={() => setManualFor(undefined)} />}
    </AppLayout>
  );
};

export default MetricsPage;
