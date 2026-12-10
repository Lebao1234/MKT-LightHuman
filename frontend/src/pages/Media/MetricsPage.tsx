import React, { useMemo, useState } from 'react';
import { ExternalLink, Pencil } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/reports/Panel';
import { Field, formatNumber, inputClass, SelectInput } from '../../components/Media/MediaUi';
import { pageTitle, primaryButton, toolbarButton } from '../../constants/ui';
import { notify } from '../../lib/notify';
import {
  useChannelMetrics,
  useChannels,
  useChannelSummary,
  useSaveChannel,
  useSaveChannelMetric,
} from '../../hooks/useMedia';
import { PLATFORM_LABEL, type Platform } from '../../types/media';

/* ==========================================================================
   SỐ LIỆU
   --------------------------------------------------------------------------
   Việc chính của trang là NHẬP: chọn kênh, chọn ngày, điền 4 con số. Ô nhập
   chấp nhận chuỗi dán từ sheet ("3302 (Giảm 19.2%)") và gợi ý số lần trước.
   Bảng tổng hợp tuần / tháng nằm bên dưới; chi tiết theo kênh thu gọn.
   ========================================================================== */

const todayValue = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/**
 * Tự bóc số đầu tiên từ chuỗi sheet:
 *   "3302 (Giảm 19.2%)" -> 3302
 *   "3.273 tăng 3,6K%"  -> 3273
 *   "4,5%"              -> 4.5
 *   "--" / "X" / ""     -> null
 */
const parseSmartNumber = (raw: unknown, allowDecimal = false): number | null => {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw).trim();
  if (!s || s === '--' || s.toUpperCase() === 'X' || s === '-') return null;

  const match = s.match(/[\d.,]+/);
  if (!match) return null;
  let token = match[0];

  // Dạng nghìn VN: 3.273, 12.850, 2.311
  if (/^\d{1,3}(\.\d{3})+$/.test(token)) {
    token = token.replace(/\./g, '');
  } else if (allowDecimal) {
    token = token.replace(',', '.');
  } else {
    token = token.replace(/[.,]/g, '');
  }

  const n = Number(token);
  if (!Number.isFinite(n)) return null;
  return allowDecimal ? n : Math.round(n);
};

const formatDuration = (seconds: number): string => {
  if (!seconds) return '0s';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}g ${m}p`;
  if (m > 0) return `${m}p ${s}s`;
  return `${s}s`;
};

const INITIAL_CHANNEL_FORM = {
  date: todayValue(),
  followers: '',
  views: '',
  reach: '',
  engagement: '',
};

type NumberKey = Exclude<keyof typeof INITIAL_CHANNEL_FORM, 'date'>;

const NUMBER_FIELDS: { key: NumberKey; label: string }[] = [
  { key: 'followers', label: 'Người theo dõi' },
  { key: 'views', label: 'Lượt xem' },
  { key: 'reach', label: 'Tiếp cận' },
  { key: 'engagement', label: 'Tương tác' },
];

const fmtYmd = (ymd: string) => {
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

const ChannelMetricPanel: React.FC = () => {
  const { data: channels = [] } = useChannels();
  const save = useSaveChannelMetric();
  const saveChannel = useSaveChannel();
  const [channelId, setChannelId] = useState<number | ''>('');
  const [form, setForm] = useState(INITIAL_CHANNEL_FORM);
  const [editingUrl, setEditingUrl] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const effectiveId = channelId || channels[0]?.id || null;
  const selectedChannel = channels.find((c) => c.id === effectiveId) ?? null;
  const { data: history = [] } = useChannelMetrics(effectiveId);
  // Lần nhập gần nhất — làm gợi ý để người nhập so nhanh, không phải mở sheet cũ
  const last = history.length > 0 ? history[history.length - 1] : null;

  const openEditUrl = () => {
    setUrlDraft(selectedChannel?.url ?? '');
    setEditingUrl(true);
  };

  const saveUrl = async () => {
    if (!selectedChannel) return;
    try {
      await saveChannel.mutateAsync({ id: selectedChannel.id, url: urlDraft.trim() || null });
      notify.success('Đã lưu đường dẫn trang.');
      setEditingUrl(false);
    } catch (err) {
      notify.error(err, 'Không lưu được đường dẫn trang.');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveId) return notify.error('Chưa có kênh nào. Thêm kênh ở trang Kênh truyền thông trước.');
    if (NUMBER_FIELDS.every((f) => !form[f.key].trim())) return notify.error('Điền ít nhất một con số.');

    try {
      await save.mutateAsync({
        channel_id: effectiveId,
        date:       form.date,
        followers:  parseSmartNumber(form.followers),
        views:      parseSmartNumber(form.views),
        reach:      parseSmartNumber(form.reach),
        engagement: parseSmartNumber(form.engagement),
      });
      notify.success('Đã lưu số liệu kênh.');
      setForm({ ...INITIAL_CHANNEL_FORM, date: form.date });
    } catch (err) {
      notify.error(err, 'Không lưu được số liệu kênh.');
    }
  };

  return (
    <Panel
      title="Nhập số liệu kênh"
      subtitle="Dán thẳng từ sheet cũng được, VD: 3302 (Giảm 19.2%) — hệ thống lấy số đầu tiên."
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Field label="Kênh">
            <SelectInput
              value={effectiveId ?? ''}
              onChange={(e) => {
                setChannelId(e.target.value ? Number(e.target.value) : '');
                setEditingUrl(false);
              }}
            >
              {channels.length === 0 && <option value="">Chưa có kênh</option>}
              {channels.map((c) => <option key={c.id} value={c.id}>{c.name} ({PLATFORM_LABEL[c.platform]})</option>)}
            </SelectInput>
          </Field>
          <Field label="Ngày">
            <input type="date" className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
        </div>

        {/* Đường dẫn trang thống kê của kênh: một dòng nhỏ, sửa tại chỗ */}
        {selectedChannel && (
          editingUrl ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="url"
                className={`${inputClass} min-w-0 flex-1`}
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="https://business.facebook.com/latest/insights/..."
                aria-label="Đường dẫn trang thống kê"
                autoFocus
              />
              <button type="button" onClick={saveUrl} disabled={saveChannel.isPending} className={primaryButton}>
                {saveChannel.isPending ? 'Đang lưu…' : 'Lưu đường dẫn'}
              </button>
              <button type="button" onClick={() => setEditingUrl(false)} className={toolbarButton}>Huỷ</button>
            </div>
          ) : (
            <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {selectedChannel.url ? (
                <a
                  href={selectedChannel.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={selectedChannel.url}
                  className="inline-flex items-center gap-1 font-medium text-brand-text hover:underline"
                >
                  Mở trang thống kê của kênh <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <span className="text-fg-subtle">Kênh này chưa có đường dẫn trang thống kê.</span>
              )}
              <button type="button" onClick={openEditUrl} className="inline-flex cursor-pointer items-center gap-1 text-fg-subtle hover:text-fg">
                <Pencil className="h-3 w-3" /> {selectedChannel.url ? 'Sửa đường dẫn' : 'Thêm đường dẫn'}
              </button>
            </div>
          )
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {NUMBER_FIELDS.map((f) => {
            const prev = last?.[f.key] ?? null;
            return (
              <Field key={f.key} label={f.label}>
                <input
                  className={`${inputClass} tnum`}
                  value={form[f.key]}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                  placeholder={prev !== null ? `Lần trước: ${formatNumber(prev)}` : '0'}
                />
              </Field>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider pt-3">
          <p className="text-xs text-fg-subtle">
            {last ? `Lần nhập gần nhất của kênh này: ${fmtYmd(last.date)}` : 'Kênh này chưa có số liệu nào.'}
          </p>
          <button type="submit" className={primaryButton} disabled={save.isPending || !effectiveId}>
            {save.isPending ? 'Đang lưu…' : 'Lưu số liệu'}
          </button>
        </div>
      </form>
    </Panel>
  );
};

const ChannelSummaryPanel: React.FC = () => {
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const { data: rows = [], isLoading } = useChannelSummary(period);

  const totalsByPeriod = useMemo(() => {
    const map = new Map<string, { period_start: string; views: number; engagement: number; new_followers: number }>();
    for (const r of rows) {
      const cur = map.get(r.period_start) ?? { period_start: r.period_start, views: 0, engagement: 0, new_followers: 0 };
      cur.views += Number(r.views || 0);
      cur.engagement += Number(r.engagement || 0);
      cur.new_followers += Number(r.new_followers || 0);
      map.set(r.period_start, cur);
    }
    return [...map.values()];
  }, [rows]);

  const fmtPeriod = (ymd: string) => {
    const [y, m, d] = ymd.split('-');
    return period === 'month' ? `Tháng ${m}/${y}` : `Tuần từ ${d}/${m}`;
  };

  const tab = (value: 'week' | 'month', label: string) => (
    <button
      type="button"
      onClick={() => setPeriod(value)}
      aria-pressed={period === value}
      className={`cursor-pointer rounded-[6px] px-3 py-1.5 font-medium ${period === value ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle hover:text-fg'}`}
    >
      {label}
    </button>
  );

  return (
    <Panel
      title="Tổng hợp tất cả kênh"
      actions={<div className="inline-flex rounded-control border border-line bg-surface-alt p-0.5 text-xs">{tab('week', 'Theo tuần')}{tab('month', 'Theo tháng')}</div>}
    >
      {isLoading ? (
        <div className="skeleton h-32" />
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-subtle">Chưa có số liệu. Nhập số liệu kênh ở khối phía trên để bắt đầu.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-divider text-xs font-medium text-fg-subtle">
                  <th className="py-2 pr-3 font-medium">Kỳ</th>
                  <th className="px-3 py-2 text-right font-medium">Lượt xem</th>
                  <th className="px-3 py-2 text-right font-medium">Tương tác</th>
                  <th className="py-2 pl-3 text-right font-medium">Người theo dõi mới</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {totalsByPeriod.map((t) => (
                  <tr key={t.period_start}>
                    <td className="py-2.5 pr-3 font-medium text-fg">{fmtPeriod(t.period_start)}</td>
                    <td className="tnum px-3 py-2.5 text-right text-fg">{formatNumber(t.views)}</td>
                    <td className="tnum px-3 py-2.5 text-right text-fg">{formatNumber(t.engagement)}</td>
                    <td className={`tnum py-2.5 pl-3 text-right ${t.new_followers > 0 ? 'text-ok' : 'text-fg-subtle'}`}>
                      {t.new_followers > 0 ? '+' : ''}{formatNumber(t.new_followers)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <details className="group border-t border-divider pt-3">
            <summary className="cursor-pointer text-sm text-fg-subtle hover:text-fg">Xem chi tiết theo từng kênh</summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-divider text-xs font-medium text-fg-subtle">
                    <th className="py-2 pr-3 font-medium">Kỳ</th>
                    <th className="px-3 py-2 font-medium">Kênh</th>
                    <th className="px-3 py-2 text-right font-medium">Lượt xem</th>
                    <th className="px-3 py-2 text-right font-medium">Tương tác</th>
                    <th className="px-3 py-2 text-right font-medium">Theo dõi mới</th>
                    <th className="px-3 py-2 text-right font-medium">Theo dõi cuối kỳ</th>
                    <th className="py-2 pl-3 text-right font-medium">Thời gian xem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {rows.map((r) => (
                    <tr key={`${r.period_start}-${r.channel_id}`}>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-xs text-fg-subtle">{fmtPeriod(r.period_start)}</td>
                      <td className="px-3 py-2.5 text-fg">
                        {r.channel_name} <span className="text-xs text-fg-faint">{PLATFORM_LABEL[r.platform as Platform] ?? r.platform}</span>
                      </td>
                      <td className="tnum px-3 py-2.5 text-right">{formatNumber(r.views)}</td>
                      <td className="tnum px-3 py-2.5 text-right">{formatNumber(r.engagement)}</td>
                      <td className="tnum px-3 py-2.5 text-right">{formatNumber(r.new_followers)}</td>
                      <td className="tnum px-3 py-2.5 text-right">{r.followers !== null ? formatNumber(r.followers) : '—'}</td>
                      <td className="tnum py-2.5 pl-3 text-right text-fg-subtle">{formatDuration(Number(r.watch_time_seconds || 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
    </Panel>
  );
};

const MetricsPage: React.FC = () => (
  <AppLayout>
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5">
      <div>
        <h1 className={pageTitle}>Số liệu</h1>
        <p className="mt-1 text-sm text-fg-subtle">Nhập số liệu kênh mỗi tuần, xem tổng hợp ngay bên dưới.</p>
      </div>

      <ChannelMetricPanel />
      <ChannelSummaryPanel />
    </div>
  </AppLayout>
);

export default MetricsPage;
