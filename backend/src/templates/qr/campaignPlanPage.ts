import { cls, html, type SafeHtml } from './html';
import {
  CAMPAIGN_STATUS, DAY_MS, POST_STATUS, POST_TYPE, SHORT_WEEKDAY, TASK_STATUS,
  ddmm, ddmmyyyy, monthYear, postStage, weekdayIdx,
} from './format';
import { actions, page, stamp } from './layout';

/* ==========================================================================
   TRANG "KẾ HOẠCH CHIẾN DỊCH" (quét QR của một chiến dịch)
   Trang công khai → KHÔNG có ngân sách / đã chi, không link tài liệu nội bộ,
   không ghi chú trao đổi. Thứ tự đọc:
     1. Chiến dịch gì, đang ở đâu?  — tên, trạng thái, thước thời gian
     2. Mục tiêu                     — objective
     3. Tiến độ                      — bài đã đăng, việc đã xong
     4. Lịch đăng bài                — theo tháng, theo ngày
     5. Việc chuẩn bị còn lại        — trễ lên đầu
   ========================================================================== */

export interface CampaignPlanPost {
  title: string;
  type: string;
  status: string;
  /** Ngày đăng thật nếu đã đăng, không thì ngày dự kiến. */
  date: Date | null;
  channels: string[];
  people: string[];
}

export interface CampaignPlanTask {
  title: string;
  status: string;
  all_day: boolean;
  start_at: Date | null;
  end_at: Date | null;
  due_at: Date | null;
  who: string | null;
}

export interface CampaignPlanData {
  campaign: {
    code: string | null;
    name: string;
    status: string;
    category: string | null;
    channels_note: string | null;
    objective: string | null;
    start_date: Date | null;
    end_date: Date | null;
    owner: string | null;
  };
  posts: CampaignPlanPost[];
  tasks: CampaignPlanTask[];
  now?: Date;
}

const deadlineOf = (t: CampaignPlanTask) => t.due_at ?? t.end_at ?? t.start_at;
const isOpenTask = (t: CampaignPlanTask) => t.status !== 'DONE' && t.status !== 'CANCELLED';
const isLateTask = (t: CampaignPlanTask, now: Date) => {
  const d = deadlineOf(t);
  return isOpenTask(t) && d !== null && d.getTime() < now.getTime();
};

/** Số ngày LỊCH (giờ VN) từ a đến b — 13/12 18h → 15/12 0h là 2 ngày, không phải 1,2. */
const VN_OFFSET_MS = 7 * 3600_000;
const vnDayIndex = (d: Date) => Math.floor((d.getTime() + VN_OFFSET_MS) / DAY_MS);
const daysBetween = (a: Date, b: Date) => vnDayIndex(b) - vnDayIndex(a);

/** Câu nói chiến dịch đang ở đâu trên trục thời gian. */
const whereInTime = (start: Date | null, end: Date | null, now: Date): string | null => {
  if (start && now < start) {
    const d = Math.max(1, daysBetween(now, start));
    return `Bắt đầu sau ${d} ngày`;
  }
  if (end && now > end) {
    const d = daysBetween(end, now);
    return d <= 0 ? 'Kết thúc hôm nay' : `Đã kết thúc ${d} ngày trước`;
  }
  if (end) {
    const d = daysBetween(now, end);
    return d <= 0 ? 'Hôm nay là ngày cuối' : `Còn ${d} ngày`;
  }
  return start ? 'Đang diễn ra, chưa đặt ngày kết thúc' : null;
};

/** Thước thời gian: phần đã qua, vạch hôm nay, chấm từng bài đăng. */
const ruler = (start: Date, end: Date, posts: CampaignPlanPost[], now: Date): SafeHtml => {
  const span = Math.max(DAY_MS, end.getTime() - start.getTime());
  const pos = (d: Date) => Math.min(100, Math.max(0, ((d.getTime() - start.getTime()) / span) * 100));
  const nowPct = pos(now);
  const inRange = now >= start && now <= end;
  const dated = posts.filter((p) => p.date);
  return html`
    <div class="ruler" role="img" aria-label="${`Từ ${ddmmyyyy(start)} đến ${ddmmyyyy(end)}, ${dated.length} bài có ngày đăng`}">
      ${inRange ? html`<span class="ruler-today" style="left:${nowPct.toFixed(2)}%">Hôm nay ${ddmm(now)}</span>` : ''}
      <div class="ruler-track">
        <span class="ruler-past" style="width:${nowPct.toFixed(2)}%"></span>
        ${dated.map((p) => html`<span class="${cls('ruler-dot', `dot-${postStage(p.status)}`)}" style="left:${pos(p.date as Date).toFixed(2)}%" title="${`${ddmm(p.date as Date)}: ${p.title}`}"></span>`)}
      </div>
      <div class="ruler-ends"><span>${ddmmyyyy(start)}</span><span>${ddmmyyyy(end)}</span></div>
    </div>`;
};

const STAGE_LABEL = { done: 'Đã đăng', ready: 'Đã duyệt, chờ đăng', doing: 'Đang làm', idle: 'Chưa làm', off: 'Huỷ, lưu trữ' } as const;

export const renderCampaignPlanPage = (data: CampaignPlanData, docxHref: string): string => {
  const now = data.now ?? new Date();
  const c = data.campaign;

  const posts = [...data.posts].sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity));
  const livePosts = posts.filter((p) => postStage(p.status) !== 'off');
  const stageCount = (s: keyof typeof STAGE_LABEL) => posts.filter((p) => postStage(p.status) === s).length;
  const published = stageCount('done');

  const tasks = data.tasks.filter((t) => t.status !== 'CANCELLED');
  const doneTasks = tasks.filter((t) => t.status === 'DONE');
  const openTasks = tasks
    .filter(isOpenTask)
    .sort((a, b) => (deadlineOf(a)?.getTime() ?? Infinity) - (deadlineOf(b)?.getTime() ?? Infinity));
  const lateTasks = openTasks.filter((t) => isLateTask(t, now)).length;

  const timeNote = whereInTime(c.start_date, c.end_date, now);

  // ── 1. Đầu trang ──
  const facts: Array<[string, string]> = [
    ['Thời gian', `${c.start_date ? ddmmyyyy(c.start_date) : 'Chưa đặt'} – ${c.end_date ? ddmmyyyy(c.end_date) : '…'}`],
    ...(c.category ? [['Hạng mục', c.category] as [string, string]] : []),
    ...(c.channels_note ? [['Kênh', c.channels_note] as [string, string]] : []),
    ...(c.owner ? [['Phụ trách', c.owner] as [string, string]] : []),
  ];

  const hero = html`
    ${c.code ? html`<p class="code">${c.code}</p>` : html`<div style="height:1.5rem"></div>`}
    <h1>${c.name}</h1>
    <span class="${cls('pill', `pill--${c.status}`)}"><i></i>${CAMPAIGN_STATUS[c.status] ?? c.status}</span>
    <dl class="facts">${facts.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>
    ${c.start_date && c.end_date ? ruler(c.start_date, c.end_date, livePosts, now) : ''}
    ${timeNote ? html`<p class="ruler-left">${timeNote}</p>` : ''}
    ${stamp(now)}
    ${actions(docxHref)}`;

  // ── 2. Mục tiêu ──
  const objective = c.objective?.trim()
    ? html`<h2>Mục tiêu</h2><p class="objective">${c.objective.trim()}</p>`
    : '';

  // ── 3. Tiến độ ──
  const stages = (['done', 'ready', 'doing', 'idle'] as const).filter((s) => stageCount(s) > 0);
  const liveTotal = livePosts.length;
  const progress = html`
    <h2>Tiến độ</h2>
    <div class="stats">
      <div class="stat">
        <p class="stat-num">${published}/${liveTotal}</p>
        <p class="stat-label">bài đã đăng</p>
        <span class="meter" role="img" aria-label="${stages.map((s) => `${STAGE_LABEL[s]} ${stageCount(s)}`).join(', ') || 'Chưa có bài'}">
          ${liveTotal > 0 ? stages.map((s) => html`<span class="${`dot-${s}`}" style="width:${((stageCount(s) / liveTotal) * 100).toFixed(2)}%"></span>`) : ''}
        </span>
      </div>
      <div class="stat">
        <p class="stat-num">${doneTasks.length}/${tasks.length}</p>
        <p class="stat-label">việc chuẩn bị đã xong${lateTasks ? html`, <span class="bad">${lateTasks} trễ</span>` : ''}</p>
        <span class="meter" role="img" aria-label="${`Xong ${doneTasks.length}, trễ ${lateTasks}`}">
          ${tasks.length > 0 ? html`<span class="seg-done" style="width:${((doneTasks.length / tasks.length) * 100).toFixed(2)}%"></span><span class="seg-late" style="width:${((lateTasks / tasks.length) * 100).toFixed(2)}%"></span>` : ''}
        </span>
      </div>
    </div>
    ${stages.length > 0 ? html`<ul class="legend">${stages.map((s) => html`<li><i class="${`dot-${s}`}"></i>${STAGE_LABEL[s]} ${stageCount(s)}</li>`)}</ul>` : ''}`;

  // ── 4. Lịch đăng bài, gom theo tháng ──
  const postRow = (p: (typeof posts)[number]) => {
    const stage = postStage(p.status);
    const tone = stage === 'done' ? 'done' : stage === 'ready' ? 'ready' : stage === 'doing' ? 'doing' : stage === 'off' ? 'late' : 'idle';
    const meta = [POST_TYPE[p.type] ?? p.type, p.channels.join(', '), p.people.join(', ')].filter(Boolean).join('. ');
    return html`<li class="${cls('item', `item--${tone === 'late' ? 'late' : tone}`)}">
      <span class="when">${p.date ? `${SHORT_WEEKDAY[weekdayIdx(p.date)]} ${ddmm(p.date)}` : 'Chưa có ngày'}</span>
      <span class="what">
        <span class="title">${p.title}</span>
        <span class="meta">${meta ? html`${meta}. ` : ''}<span class="${cls('state', `state--${tone}`)}">${POST_STATUS[p.status] ?? p.status}</span></span>
      </span>
    </li>`;
  };

  const groups = new Map<string, typeof posts>();
  for (const p of posts) {
    const key = p.date ? monthYear(p.date) : 'Chưa có ngày đăng';
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const schedule = html`
    <h2>Lịch đăng bài</h2>
    ${posts.length === 0
      ? html`<p class="empty">Chiến dịch chưa có bài đăng nào.</p>`
      : [...groups].map(([month, list]) => html`<p class="month">${month}</p><ul class="items">${list.map(postRow)}</ul>`)}`;

  // ── 5. Việc chuẩn bị ──
  const taskRow = (t: CampaignPlanTask) => {
    const late = isLateTask(t, now);
    const tone = late ? 'late' : t.status === 'IN_PROGRESS' ? 'doing' : t.status === 'REVIEW' ? 'review' : 'idle';
    const d = deadlineOf(t);
    const lateDays = late && d ? Math.floor((now.getTime() - d.getTime()) / DAY_MS) : 0;
    return html`<li class="${cls('item', `item--${tone}`)}">
      <span class="when">${d ? `${late ? 'Hạn ' : ''}${ddmm(d)}` : '—'}</span>
      <span class="what">
        <span class="title">${t.title}</span>
        <span class="meta">${t.who ? html`${t.who}, ` : ''}<span class="${cls('state', `state--${tone}`)}">${late ? (lateDays >= 1 ? `Trễ ${lateDays} ngày` : 'Trễ hạn') : TASK_STATUS[t.status] ?? t.status}</span></span>
      </span>
    </li>`;
  };
  const taskBlock = tasks.length > 0
    ? html`<h2>Việc chuẩn bị còn lại</h2>
      ${openTasks.length > 0
        ? html`<p class="h2-note">Việc trễ hạn ở trên.</p><ul class="items">${openTasks.slice(0, 60).map(taskRow)}</ul>`
        : html`<p class="empty">Tất cả việc chuẩn bị đã xong.</p>`}
      ${doneTasks.length > 0 ? html`<p class="done-line" style="margin-top:.75rem"><b>Đã xong ${doneTasks.length} việc.</b></p>` : ''}`
    : '';

  return page({
    title: `Kế hoạch chiến dịch: ${c.name}`,
    kind: 'Kế hoạch chiến dịch',
    body: html`${hero}${objective}${progress}${schedule}${taskBlock}`,
  }).value;
};
