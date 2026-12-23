import React, { useMemo, useState } from 'react';
import { AlertTriangle, FileSpreadsheet, Upload } from 'lucide-react';
import { formatNumber, inputClass, Modal, SelectInput } from './MediaUi';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { notify } from '../../lib/notify';
import { cn } from '../../lib/cn';
import { useBulkChannelMetrics, useChannelMetricsInRange, useChannels } from '../../hooks/useMedia';
import { PLATFORM_LABEL, type Channel, type ChannelMetric } from '../../types/media';
import {
  detectPeriod,
  norm,
  parseCsv,
  parseWeeklySheet,
  type MetricField,
  type SheetPeriod,
  type SheetSection,
  type WeekValues,
} from '../../lib/weeklyMetricsSheet';

/* ==========================================================================
   NHẬP SỐ LIỆU TUẦN TỪ FILE CSV
   --------------------------------------------------------------------------
   Thả nguyên file "Số liệu tuần" của cả tháng mỗi tuần một lần. Mỗi khối kênh
   (A–D) ghép với một kênh trong hệ thống; từng tuần được so với số đã lưu:
   chỉ tuần MỚI hoặc THAY ĐỔI mới được gửi đi, tuần không đổi bỏ qua.
   Ô trống trên sheet không xoá số đã có (API nhập hàng loạt giữ giá trị cũ).
   ========================================================================== */

const MAPPING_KEY = 'lh_weekly_sheet_channels';

const FIELD_LABEL: Record<MetricField, string> = {
  views: 'Lượt xem',
  views_organic: 'Xem tự nhiên',
  views_paid: 'Xem từ QC',
  viewers: 'Người xem',
  views_3s: 'Xem ≥3 giây',
  engagement: 'Tương tác',
  watch_time_seconds: 'Thời gian xem',
  impressions: 'Impressions',
  likes: 'Lượt thích',
  comments: 'Bình luận',
  shares: 'Chia sẻ',
  page_views: 'Page views',
  unique_visitors: 'Khách truy cập',
  clicks: 'Lượt bấm nút',
  searches: 'Lượt tìm kiếm',
  followers: 'Người theo dõi',
  new_followers: 'Theo dõi mới',
};

// Ba con số hiện ở dòng "mới" — đủ để nhận ra đúng tuần, đúng kênh
const HEADLINE: MetricField[] = ['views', 'engagement', 'followers', 'new_followers'];

const pad = (n: number) => String(n).padStart(2, '0');
const ddmm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

const fmtDuration = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0 ? `${h}g ${m}p` : m > 0 ? `${m}p ${s}s` : `${s}s`;
};

const fmtValue = (field: MetricField, v: number | null | undefined) =>
  v === null || v === undefined ? '—' : field === 'watch_time_seconds' ? fmtDuration(v) : formatNumber(v);

const readMapping = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(MAPPING_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
};

const saveMapping = (entries: Record<string, number>) => {
  try {
    localStorage.setItem(MAPPING_KEY, JSON.stringify({ ...readMapping(), ...entries }));
  } catch {
    /* chế độ ẩn danh chặn storage: lần sau chọn lại kênh */
  }
};

// ─── SO SÁNH VỚI SỐ ĐÃ LƯU ────────────────────────────────────────────────────

type WeekStatus = 'new' | 'changed' | 'same';

// jsonb của PostgreSQL tự sắp lại thứ tự khoá -> so sánh sau khi sắp khoá
const stableJson = (v: unknown): string =>
  v && typeof v === 'object'
    ? `{${Object.keys(v).sort().map((k) => `${k}:${stableJson((v as Record<string, unknown>)[k])}`).join(',')}}`
    : JSON.stringify(v);

interface WeekDiff {
  week: WeekValues;
  existing: ChannelMetric | null;
  status: WeekStatus;
  changes: Array<{ field: MetricField; before: number | null; after: number }>;
  extraChanged: boolean;
}

const diffWeek = (week: WeekValues, rows: ChannelMetric[]): WeekDiff => {
  const existing = rows.find((r) => r.date.slice(0, 10) === week.date) ?? null;
  if (!existing) return { week, existing, status: 'new', changes: [], extraChanged: false };

  const changes = (Object.entries(week.fields) as Array<[MetricField, number]>)
    .filter(([field, after]) => (existing[field] ?? null) !== after)
    .map(([field, after]) => ({ field, before: existing[field] ?? null, after }));
  const oldExtra = (existing.extra ?? {}) as Record<string, unknown>;
  const extraChanged = Object.entries(week.extra).some(([k, v]) => stableJson(oldExtra[k] ?? null) !== stableJson(v));

  return { week, existing, status: changes.length || extraChanged ? 'changed' : 'same', changes, extraChanged };
};

// ─── GỢI Ý KÊNH CHO MỖI KHỐI ──────────────────────────────────────────────────

// Từ có mặt ở gần như mọi tên kênh, không giúp phân biệt
const GENERIC = new Set(['facebook', 'fanpage', 'linkedin', 'youtube', 'tiktok', 'light', 'human', 'lighthuman', 'trang', 'kenh']);
const words = (s: string) => new Set(norm(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !GENERIC.has(w)));

/**
 * Ưu tiên: kênh đã chọn lần trước → kênh đang có số KHỚP file (giữ đúng kênh mà
 * các tuần trước đã nhập vào) → kênh trùng nhiều từ trong tên nhất → kênh duy
 * nhất của nền tảng đó. Không chắc thì để trống cho người dùng chọn.
 */
const suggestChannel = (
  section: SheetSection,
  channels: Channel[],
  remembered: Record<string, number>,
  byChannel: Map<number, ChannelMetric[]>
): number | '' => {
  const saved = remembered[norm(section.title)];
  if (saved && channels.some((c) => c.id === saved)) return saved;

  const candidates = channels.filter((c) => !section.platform || c.platform === section.platform);

  const dataScore = (c: Channel) =>
    section.weeks.filter((w) => {
      const row = (byChannel.get(c.id) ?? []).find((r) => r.date.slice(0, 10) === w.date);
      return row && w.fields.views !== undefined && row.views === w.fields.views;
    }).length;
  const byData = candidates.map((c) => ({ c, score: dataScore(c) })).sort((a, b) => b.score - a.score);
  if (byData[0]?.score && byData[0].score !== byData[1]?.score) return byData[0].c.id;

  const titleWords = words(section.title);
  const byName = candidates
    .map((c) => ({ c, score: [...words(c.name)].filter((w) => titleWords.has(w)).length }))
    .sort((a, b) => b.score - a.score);
  if (byName[0]?.score && byName[0].score !== byName[1]?.score) return byName[0].c.id;

  return candidates.length === 1 ? candidates[0].id : '';
};

// ─── GIAO DIỆN ────────────────────────────────────────────────────────────────

const STATUS_BADGE: Record<WeekStatus, { label: string; className: string }> = {
  new:     { label: 'Mới', className: 'bg-ok/10 text-ok' },
  changed: { label: 'Thay đổi', className: 'bg-warn/10 text-warn' },
  same:    { label: 'Không đổi', className: 'bg-surface-alt text-fg-subtle' },
};

const WeekLine: React.FC<{ diff: WeekDiff }> = ({ diff }) => {
  const { week, status, changes, extraChanged } = diff;
  const badge = STATUS_BADGE[status];

  let detail: React.ReactNode;
  if (status === 'new') {
    detail = HEADLINE.filter((f) => week.fields[f] !== undefined)
      .map((f) => `${FIELD_LABEL[f]} ${fmtValue(f, week.fields[f])}`)
      .join(' · ');
  } else if (status === 'changed') {
    detail = (
      <>
        {changes.map((c) => (
          <span key={c.field} className="mr-3 inline-block">
            {FIELD_LABEL[c.field]}{' '}
            <span className="text-fg-faint line-through">{fmtValue(c.field, c.before)}</span>{' '}
            → <span className="font-medium text-fg">{fmtValue(c.field, c.after)}</span>
          </span>
        ))}
        {extraChanged && <span className="text-fg-faint">chỉ số chi tiết khác</span>}
      </>
    );
  } else {
    detail = <span className="text-fg-faint">Trùng với số đã lưu — bỏ qua</span>;
  }

  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 py-2 sm:grid-cols-[7.5rem_5.5rem_minmax(0,1fr)]">
      <span className="text-sm font-medium text-fg">
        Tuần {week.week} <span className="text-xs font-normal text-fg-faint">→ {ddmm(week.date)}</span>
      </span>
      <span className={cn('w-fit rounded-full px-2 py-0.5 text-2xs font-medium', badge.className)}>{badge.label}</span>
      <span className="tnum col-span-2 text-xs text-fg-subtle sm:col-span-1">{detail}</span>
    </li>
  );
};

export const WeeklyMetricsImportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { data: channels = [] } = useChannels();
  const bulk = useBulkChannelMetrics();
  const [remembered] = useState(readMapping);

  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<string[][] | null>(null);
  const [period, setPeriod] = useState<SheetPeriod | null>(null);
  const [periodFromFile, setPeriodFromFile] = useState(false);
  const [picked, setPicked] = useState<Record<string, number | ''>>({});
  const [dragging, setDragging] = useState(false);

  const parsed = useMemo(() => (rows && period ? parseWeeklySheet(rows, period) : null), [rows, period]);
  const sections = useMemo(() => parsed?.sections ?? [], [parsed]);

  const from = period ? `${period.year}-${pad(period.month)}-01` : '';
  const to = period ? `${period.year}-${pad(period.month)}-${pad(new Date(Date.UTC(period.year, period.month, 0)).getUTCDate())}` : '';

  // Tải số đã lưu của mọi kênh cùng nền tảng với các khối — vừa để gợi ý kênh, vừa để so sánh
  const candidateIds = useMemo(() => {
    const platforms = new Set(sections.map((s) => s.platform));
    return channels
      .filter((c) => platforms.has(c.platform) || platforms.has(null) || Object.values(picked).includes(c.id))
      .map((c) => c.id);
  }, [channels, sections, picked]);
  const existing = useChannelMetricsInRange(period ? candidateIds : [], from, to);

  // Chưa tải xong số cũ thì chưa gợi ý: gợi ý theo tên lúc đó dễ trỏ nhầm sang kênh trùng tên
  const channelFor = (s: SheetSection): number | '' =>
    s.key in picked ? picked[s.key] : existing.isLoading ? '' : suggestChannel(s, channels, remembered, existing.byChannel);

  /** Tuần "mới" ở kênh đã chọn nhưng đúng số đó đã nằm ở kênh khác — gần như chắc là chọn nhầm kênh. */
  const findMisplaced = (s: SheetSection, channelId: number, diffs: WeekDiff[]) =>
    diffs.flatMap((d) => {
      if (d.status !== 'new' || d.week.fields.views === undefined) return [];
      const other = channels.find(
        (c) =>
          c.id !== channelId &&
          (!s.platform || c.platform === s.platform) &&
          (existing.byChannel.get(c.id) ?? []).some((r) => r.date.slice(0, 10) === d.week.date && r.views === d.week.fields.views)
      );
      return other ? [{ week: d.week.week, channel: other }] : [];
    });

  const plan = sections.map((s) => {
    const channelId = channelFor(s);
    const diffs = channelId ? s.weeks.map((w) => diffWeek(w, existing.byChannel.get(channelId) ?? [])) : [];
    return { section: s, channelId, diffs, misplaced: channelId ? findMisplaced(s, channelId, diffs) : [] };
  });
  const hasMisplaced = plan.some((p) => p.misplaced.length > 0);
  const toSend = plan.flatMap((p) => (p.channelId ? p.diffs.filter((d) => d.status !== 'same').map((d) => ({ ...d, channelId: p.channelId as number })) : []));
  const duplicateChannel = plan
    .map((p) => p.channelId)
    .find((id, i, all) => id !== '' && all.indexOf(id) !== i);

  const loadFile = async (file: File) => {
    if (!/\.csv$/i.test(file.name)) {
      notify.error('Hãy chọn file .csv. Trên Google Sheets: mở trang "Số liệu tuần" → Tệp → Tải xuống → Giá trị được phân tách bằng dấu phẩy (.csv).');
      return;
    }
    const data = parseCsv(await file.text());
    const detected = detectPeriod(file.name, data);
    const now = new Date();
    setFileName(file.name);
    setRows(data);
    setPeriod(detected ?? { year: now.getFullYear(), month: now.getMonth() + 1 });
    setPeriodFromFile(Boolean(detected));
    setPicked({});
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void loadFile(file);
  };

  const submit = async () => {
    if (!period || toSend.length === 0) return;
    const payload = toSend.map(({ week, existing: old, channelId }) => {
      const startDay = (week.week - 1) * 7 + 1;
      const start = `${period.year}-${pad(period.month)}-${pad(startDay)}`;
      return {
        channel_id: channelId,
        date: week.date,
        ...week.fields,
        // API thay nguyên khối extra -> gộp với extra cũ để không mất khoá khác
        extra: Object.keys(week.extra).length ? { ...(old?.extra ?? {}), ...week.extra } : undefined,
        note: `Tổng tuần ${week.week} (${ddmm(start)}–${ddmm(week.date)}) — nhập từ file Số liệu tuần T${period.month}`,
      };
    });

    try {
      const result = await bulk.mutateAsync(payload);
      saveMapping(Object.fromEntries(plan.filter((p) => p.channelId).map((p) => [norm(p.section.title), p.channelId as number])));
      notify.success(`Đã nhập ${result.saved} tuần số liệu.`);
      if (result.skipped.length > 0) {
        notify.error(`Bỏ qua ${result.skipped.length} dòng: ${[...new Set(result.skipped.map((s) => s.reason))].join(' ')}`);
      }
      onClose();
    } catch (err) {
      notify.error(err, 'Không nhập được số liệu.');
    }
  };

  const counts = {
    new: toSend.filter((d) => d.status === 'new').length,
    changed: toSend.filter((d) => d.status === 'changed').length,
  };

  return (
    <Modal
      title="Nhập số liệu tuần từ file"
      width="lg"
      onClose={onClose}
      footer={
        <>
          {parsed && (
            <span className="mr-auto text-xs text-fg-subtle">
              {existing.isLoading ? 'Đang so với số đã lưu…' : `${counts.new} tuần mới · ${counts.changed} tuần thay đổi`}
            </span>
          )}
          <button type="button" className={toolbarButton} onClick={onClose}>Huỷ</button>
          <button
            type="button"
            className={primaryButton}
            onClick={submit}
            disabled={bulk.isPending || existing.isLoading || toSend.length === 0 || Boolean(duplicateChannel) || hasMisplaced}
          >
            {bulk.isPending ? 'Đang nhập…' : `Nhập ${toSend.length} tuần`}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {channels.some((c) => c.external_id) && (
          // Máy ghi theo ngày; tổng tuần trong file sẽ bị cộng trùng với các ngày đó
          <p className="rounded-lg bg-warn/10 px-3 py-2 text-xs text-fg-body">
            Các kênh <b>{channels.filter((c) => c.external_id).map((c) => c.name).join(', ')}</b> đang được máy tự lấy số liệu theo
            ngày — bỏ các kênh này khỏi file cho những tuần máy đã lấy, nếu không số sẽ bị cộng trùng.
          </p>
        )}
        <label
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            'flex cursor-pointer flex-col items-center gap-1.5 rounded-card border border-dashed px-4 text-center transition',
            rows ? 'py-3' : 'py-8',
            dragging ? 'border-brand bg-brand-soft' : 'border-line hover:border-line-strong'
          )}
        >
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void loadFile(file);
              e.target.value = '';
            }}
          />
          {rows ? (
            <span className="inline-flex items-center gap-2 text-sm text-fg">
              <FileSpreadsheet className="h-4 w-4 text-fg-subtle" /> {fileName}
              <span className="text-xs text-fg-faint">· bấm hoặc thả file khác để đổi</span>
            </span>
          ) : (
            <>
              <Upload className="h-5 w-5 text-fg-subtle" />
              <span className="text-sm font-medium text-fg">Thả file CSV "Số liệu tuần" vào đây, hoặc bấm để chọn</span>
              <span className="max-w-md text-xs text-fg-subtle">
                Google Sheets: mở trang "Số liệu tuần" → Tệp → Tải xuống → .csv. Thả nguyên file cả tháng; tuần nào trùng số đã lưu sẽ tự bỏ qua.
              </span>
            </>
          )}
        </label>

        {parsed && period && (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="text-xs font-medium text-fg-body">Tháng của file</span>
              <input
                type="month"
                className={cn(inputClass, 'w-auto')}
                value={`${period.year}-${pad(period.month)}`}
                onChange={(e) => {
                  const [y, m] = e.target.value.split('-').map(Number);
                  if (y && m) { setPeriod({ year: y, month: m }); setPeriodFromFile(false); }
                }}
              />
              <span className="text-xs text-fg-faint">
                {periodFromFile ? 'Lấy từ tên file.' : 'Không đọc được từ tên file — kiểm tra lại.'} Mỗi tuần lưu vào ngày cuối tuần.
              </span>
            </div>

            {sections.length === 0 ? (
              <p className="rounded-card border border-line bg-surface-alt px-4 py-6 text-center text-sm text-fg-subtle">
                Không tìm thấy khối kênh nào (A. FACEBOOK…, B. …). File có phải trang "Số liệu tuần" không?
              </p>
            ) : (
              plan.map(({ section, channelId, diffs, misplaced }) => (
                <section key={section.key} className="rounded-card border border-line">
                  <header className="flex flex-col gap-2 border-b border-divider px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="min-w-0 text-sm font-medium text-fg">
                      <span className="text-fg-faint">{section.key}.</span> {section.title}
                    </p>
                    <div className="sm:w-72">
                      <SelectInput
                        aria-label={`Kênh cho khối ${section.key}`}
                        value={channelId}
                        onChange={(e) => setPicked({ ...picked, [section.key]: e.target.value ? Number(e.target.value) : '' })}
                      >
                        <option value="">— Bỏ qua khối này —</option>
                        {channels
                          .slice()
                          .sort((a, b) => Number(b.platform === section.platform) - Number(a.platform === section.platform))
                          .map((c) => (
                            <option key={c.id} value={c.id}>{c.name} ({PLATFORM_LABEL[c.platform]})</option>
                          ))}
                      </SelectInput>
                    </div>
                  </header>
                  {misplaced.length > 0 && (
                    <p className="flex items-start gap-2 border-b border-divider bg-danger/5 px-4 py-2.5 text-xs text-danger">
                      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                      <span>
                        Số của Tuần {misplaced.map((m) => m.week).join(', ')} đã có sẵn ở kênh "{misplaced[0].channel.name}" — nhập
                        thêm vào đây thì tổng bị cộng hai lần. Nếu khối này đúng là "{misplaced[0].channel.name}" thì chọn lại kênh;
                        nếu kênh đang chọn mới đúng thì số cũ đang nằm nhầm chỗ, cần chuyển sang trước khi nhập.
                      </span>
                    </p>
                  )}
                  <div className="px-4">
                    {section.weeks.length === 0 ? (
                      <p className="py-3 text-xs text-fg-faint">Chưa có số nào trong file.</p>
                    ) : !channelId ? (
                      <p className="py-3 text-xs text-fg-faint">
                        Chọn kênh để nhập {section.weeks.length} tuần có số (Tuần {section.weeks.map((w) => w.week).join(', ')}).
                      </p>
                    ) : (
                      <ul className="divide-y divide-divider">
                        {diffs.map((d) => <WeekLine key={d.week.week} diff={d} />)}
                      </ul>
                    )}
                  </div>
                </section>
              ))
            )}

            {duplicateChannel && (
              <p className="flex items-start gap-2 text-xs text-danger">
                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                Hai khối đang cùng trỏ vào kênh "{channels.find((c) => c.id === duplicateChannel)?.name}". Mỗi khối phải là một kênh riêng.
              </p>
            )}

            {parsed.warnings.length > 0 && (
              <div className="rounded-card border border-warn/30 bg-warn/5 px-4 py-3">
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-warn">
                  <AlertTriangle className="h-3.5 w-3.5" /> Cần xem lại ({parsed.warnings.length})
                </p>
                <ul className="list-disc space-y-1 pl-5 text-xs text-fg-body">
                  {parsed.warnings.map((w) => <li key={w}>{w}</li>)}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};
