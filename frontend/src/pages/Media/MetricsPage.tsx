import React, { useState } from 'react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/reports/Panel';
import { CsvImport } from '../../components/Media/CsvImport';
import { MetricEntryForm } from '../../components/Media/PostPanels';
import { BarTrend } from '../../components/Media/BarTrend';
import { Field, formatNumber, inputClass, SelectInput } from '../../components/Media/MediaUi';
import { pageTitle, primaryButton } from '../../components/common/ui';
import { notify } from '../../lib/notify';
import {
  useBulkChannelMetrics,
  useBulkPostMetrics,
  useChannelMetrics,
  useChannels,
  useMediaOptions,
  useSaveChannelMetric,
} from '../../hooks/useMedia';
import { PLATFORM_LABEL, POST_TYPE_LABEL } from '../../types/media';

/* ==========================================================================
   SỐ LIỆU
   --------------------------------------------------------------------------
   Giai đoạn đầu số liệu nhập tay hoặc import từ file xuất của công cụ nền
   tảng (Meta Business Suite, TikTok Studio, YouTube Studio…). Mỗi lần nhập là
   một ảnh chụp tại một thời điểm, nên nhập định kỳ là vẽ được đường tăng
   trưởng.
   ========================================================================== */

const todayValue = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

// Ngày trong CSV có thể là 31/10/2026 hoặc 2026-10-31: đổi về YYYY-MM-DD
const toIsoDate = (raw: string): string => {
  const vn = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (vn) return `${vn[3]}-${vn[2].padStart(2, '0')}-${vn[1].padStart(2, '0')}`;
  return raw.slice(0, 10);
};

const toIsoInstant = (raw: string): string => {
  const vn = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (vn) {
    const [, d, m, y, hh = '0', mm = '0'] = vn;
    return new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm)).toISOString();
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? raw : parsed.toISOString();
};

const POST_COLUMNS = [
  { field: 'post_id', aliases: ['id', 'ma bai', 'mã bài'] },
  { field: 'post_url', aliases: ['url', 'link', 'link bai', 'link bài', 'duong dan'] },
  { field: 'captured_at', aliases: ['ngay', 'ngày', 'thoi diem', 'thời điểm', 'date'] },
  { field: 'views', aliases: ['luot xem', 'lượt xem', 'view', 'plays', 'video views'] },
  { field: 'likes', aliases: ['luot thich', 'lượt thích', 'like', 'reactions', 'cảm xúc'] },
  { field: 'comments', aliases: ['binh luan', 'bình luận', 'comment'] },
  { field: 'shares', aliases: ['chia se', 'chia sẻ', 'share'] },
  { field: 'reach', aliases: ['tiep can', 'tiếp cận', 'reach'] },
  { field: 'impressions', aliases: ['hien thi', 'hiển thị', 'impression'] },
  { field: 'clicks', aliases: ['click', 'luot click', 'lượt click', 'link clicks'] },
  { field: 'watch_time_seconds', aliases: ['thoi gian xem', 'thời gian xem', 'watch time', 'watch time seconds'] },
];

const CHANNEL_COLUMNS = [
  { field: 'channel_id', aliases: ['id', 'ma kenh', 'mã kênh'] },
  { field: 'channel_name', aliases: ['kenh', 'kênh', 'ten kenh', 'tên kênh', 'channel'] },
  { field: 'date', aliases: ['ngay', 'ngày'] },
  { field: 'followers', aliases: ['nguoi theo doi', 'người theo dõi', 'follower', 'followers', 'subscribers'] },
  { field: 'new_followers', aliases: ['follower moi', 'nguoi theo doi moi', 'new followers', 'sub moi'] },
  { field: 'views', aliases: ['luot xem', 'lượt xem', 'views'] },
  { field: 'views_organic', aliases: ['views organic', 'luot xem tu nhien', 'xem tu nhien'] },
  { field: 'views_paid', aliases: ['views paid', 'luot xem quang cao', 'xem quang cao'] },
  { field: 'viewers', aliases: ['viewers', 'nguoi xem', 'người xem'] },
  { field: 'views_3s', aliases: ['views 3s', 'luot xem 3s', '3s views'] },
  { field: 'reach', aliases: ['tiep can', 'tiếp cận', 'reach'] },
  { field: 'engagement', aliases: ['tuong tac', 'tương tác', 'engagement'] },
  { field: 'impressions', aliases: ['hien thi', 'hiển thị', 'impressions'] },
  { field: 'watch_time_seconds', aliases: ['thoi gian xem', 'watch time', 'watch time seconds'] },
  { field: 'likes', aliases: ['luot thich', 'lượt thích', 'likes', 'reactions'] },
  { field: 'comments', aliases: ['binh luan', 'bình luận', 'comments'] },
  { field: 'shares', aliases: ['chia se', 'chia sẻ', 'shares', 'reposts'] },
  { field: 'page_views', aliases: ['page views', 'luot xem trang'] },
  { field: 'unique_visitors', aliases: ['unique visitors', 'khach truy cap'] },
  { field: 'clicks', aliases: ['clicks', 'luot click'] },
  { field: 'searches', aliases: ['searches', 'tim kiem'] },
  { field: 'note', aliases: ['ghi chu', 'ghi chú', 'note'] },
];

const INITIAL_CHANNEL_FORM = {
  date: todayValue(),
  followers: '',
  new_followers: '',
  views: '',
  views_organic: '',
  views_paid: '',
  viewers: '',
  views_3s: '',
  reach: '',
  engagement: '',
  impressions: '',
  watch_time_seconds: '',
  likes: '',
  comments: '',
  shares: '',
  page_views: '',
  unique_visitors: '',
  clicks: '',
  searches: '',
  note: '',
};

const ChannelMetricPanel: React.FC = () => {
  const { data: channels = [] } = useChannels();
  const save = useSaveChannelMetric();
  const [channelId, setChannelId] = useState<number | ''>('');
  const [form, setForm] = useState(INITIAL_CHANNEL_FORM);
  const [showMore, setShowMore] = useState(false);
  const effectiveId = channelId || channels[0]?.id || null;
  const { data: history = [] } = useChannelMetrics(effectiveId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveId) return notify.error('Chưa có kênh nào để nhập.');
    try {
      await save.mutateAsync({
        channel_id:         effectiveId,
        date:               form.date,
        followers:          form.followers || null,
        new_followers:      form.new_followers || null,
        views:              form.views || null,
        views_organic:      form.views_organic || null,
        views_paid:         form.views_paid || null,
        viewers:            form.viewers || null,
        views_3s:           form.views_3s || null,
        reach:              form.reach || null,
        engagement:         form.engagement || null,
        impressions:        form.impressions || null,
        watch_time_seconds: form.watch_time_seconds || null,
        likes:              form.likes || null,
        comments:           form.comments || null,
        shares:             form.shares || null,
        page_views:         form.page_views || null,
        unique_visitors:    form.unique_visitors || null,
        clicks:             form.clicks || null,
        searches:           form.searches || null,
        note:               form.note.trim() || null,
      });
      notify.success('Đã lưu số liệu kênh.');
      setForm({ ...INITIAL_CHANNEL_FORM, date: form.date });
    } catch (err) {
      notify.error(err, 'Không lưu được số liệu kênh.');
    }
  };

  const points = history.map((m) => {
    const [y, mo, d] = m.date.slice(0, 10).split('-');
    return { key: m.date, label: `${d}/${mo}`, title: `${d}/${mo}/${y}`, value: m.followers ?? 0, detail: `${formatNumber(m.followers)} người theo dõi` };
  });

  const numInput = (label: string, key: keyof typeof INITIAL_CHANNEL_FORM) => (
    <Field label={label}>
      <input
        inputMode="numeric"
        className={`${inputClass} tnum`}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        placeholder="0"
      />
    </Field>
  );

  return (
    <Panel title="Số liệu kênh theo ngày" subtitle="Nhập lại cùng một ngày sẽ ghi đè số cũ.">
      <form onSubmit={submit} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Kênh" className="col-span-2 sm:col-span-2">
          <SelectInput value={effectiveId ?? ''} onChange={(e) => setChannelId(e.target.value ? Number(e.target.value) : '')}>
            {channels.length === 0 && <option value="">Chưa có kênh</option>}
            {channels.map((c) => <option key={c.id} value={c.id}>{c.name} · {PLATFORM_LABEL[c.platform]}</option>)}
          </SelectInput>
        </Field>
        <Field label="Ngày" className="col-span-2 sm:col-span-2"><input type="date" className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        {numInput('Người theo dõi', 'followers')}
        {numInput('Lượt xem', 'views')}
        {numInput('Tiếp cận', 'reach')}
        {numInput('Tương tác', 'engagement')}

        <div className="col-span-2 sm:col-span-4">
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="text-xs font-medium text-brand hover:underline cursor-pointer"
          >
            {showMore ? 'Thu gọn chỉ số chi tiết' : '+ Mở rộng chỉ số chi tiết (Facebook, YouTube, LinkedIn...)'}
          </button>
        </div>

        {showMore && (
          <>
            {numInput('Follower mới', 'new_followers')}
            {numInput('Xem tự nhiên', 'views_organic')}
            {numInput('Xem quảng cáo', 'views_paid')}
            {numInput('Người xem', 'viewers')}
            {numInput('Xem tối thiểu 3s', 'views_3s')}
            {numInput('Hiển thị (Impr.)', 'impressions')}
            {numInput('Thời gian xem (s)', 'watch_time_seconds')}
            {numInput('Lượt thích', 'likes')}
            {numInput('Bình luận', 'comments')}
            {numInput('Chia sẻ', 'shares')}
            {numInput('Xem trang', 'page_views')}
            {numInput('Khách truy cập', 'unique_visitors')}
            {numInput('Click', 'clicks')}
            {numInput('Tìm kiếm', 'searches')}
            <Field label="Ghi chú" className="col-span-2">
              <input className={inputClass} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Ghi chú số liệu..." />
            </Field>
          </>
        )}

        <div className="col-span-2 flex justify-end sm:col-span-4">
          <button type="submit" className={primaryButton} disabled={save.isPending || !effectiveId}>{save.isPending ? 'Đang lưu…' : 'Lưu số liệu kênh'}</button>
        </div>
      </form>
      {history.length > 0 && (
        <div className="mt-5 border-t border-divider pt-4">
          <p className="mb-2 text-xs font-medium text-fg-subtle">Người theo dõi qua các ngày</p>
          <BarTrend points={points} height={200} />
        </div>
      )}
    </Panel>
  );
};

const PostMetricPanel: React.FC = () => {
  const { data: options } = useMediaOptions();
  const [postId, setPostId] = useState<number | ''>('');

  return (
    <Panel title="Số liệu một bài đăng" subtitle="Mỗi lần lưu là một ảnh chụp số liệu tại thời điểm đó.">
      <div className="flex flex-col gap-4">
        <Field label="Bài đăng">
          <SelectInput value={postId} onChange={(e) => setPostId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Chọn bài…</option>
            {(options?.posts ?? []).map((p) => <option key={p.id} value={p.id}>{p.title} · {POST_TYPE_LABEL[p.type]}</option>)}
          </SelectInput>
        </Field>
        {postId ? <MetricEntryForm key={postId} postId={postId} /> : <p className="text-xs text-fg-faint">Chọn một bài để nhập số liệu.</p>}
      </div>
    </Panel>
  );
};

const MetricsPage: React.FC = () => {
  const bulkPosts = useBulkPostMetrics();
  const bulkChannels = useBulkChannelMetrics();

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div>
          <h1 className={pageTitle}>Số liệu</h1>
          <p className="mt-1 text-sm text-fg-subtle">Nhập tay hoặc import file xuất từ công cụ của nền tảng. Sau này sẽ nối API tự động.</p>
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <PostMetricPanel />
          <ChannelMetricPanel />
        </div>

        <Panel title="Import từ file" subtitle="CSV (UTF-8, dấu phẩy hoặc chấm phẩy) hoặc Excel .xlsx">
          <div className="flex flex-col gap-6">
            <CsvImport
              title="Số liệu bài đăng"
              description="Mỗi dòng là một bài tại một thời điểm. Nhận diện bài bằng link bài (post_url) hoặc mã bài (post_id). Ngày dạng 31/10/2026 14:00 hoặc 2026-10-31."
              columns={POST_COLUMNS}
              requiredAnyOf={['post_id', 'post_url']}
              templateName="mau-so-lieu-bai-dang.csv"
              templateRows={[
                ['post_url', 'captured_at', 'views', 'likes', 'comments', 'shares', 'reach', 'impressions', 'clicks', 'watch_time_seconds'],
                ['https://www.tiktok.com/@lighthuman/video/123', '31/10/2026 09:00', '15400', '820', '64', '31', '12000', '18000', '', '96000'],
              ]}
              transform={(r) => ({ ...r, ...(r.captured_at ? { captured_at: toIsoInstant(r.captured_at) } : {}) })}
              submit={(rows) => bulkPosts.mutateAsync(rows)}
            />
            <div className="border-t border-divider" />
            <CsvImport
              title="Số liệu kênh theo ngày"
              description="Mỗi dòng là một kênh trong một ngày. Nhận diện kênh bằng tên kênh (channel_name) hoặc mã kênh (channel_id)."
              columns={CHANNEL_COLUMNS}
              requiredAnyOf={['channel_id', 'channel_name']}
              templateName="mau-so-lieu-kenh.csv"
              templateRows={[
                ['channel_name', 'date', 'followers', 'reach', 'engagement'],
                ['LightHuman Fanpage', '31/10/2026', '12500', '40000', '2300'],
              ]}
              transform={(r) => ({ ...r, ...(r.date ? { date: toIsoDate(r.date) } : {}) })}
              submit={(rows) => bulkChannels.mutateAsync(rows)}
            />
          </div>
        </Panel>
      </div>
    </AppLayout>
  );
};

export default MetricsPage;
