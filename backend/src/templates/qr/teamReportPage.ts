import type { TeamReportInput, TeamTask } from '../../helpers/teamReportDoc';
import { cls, html, raw, type SafeHtml } from './html';
import {
  CAMPAIGN_STATUS, DAY_MS, SHORT_WEEKDAY, TASK_STATUS, WEEKDAY,
  ddmm, ddmmyyyy, dayNum, fmtNum, hhmm, monthYear, vnDayKey, weekdayIdx,
} from './format';
import { actions, page, stamp } from './layout';

/* ==========================================================================
   TRANG "BÁO CÁO CÔNG VIỆC TEAM" (quét QR theo ngày / tuần)
   Đọc từ trên xuống trả lời theo thứ tự cần biết:
     1. Cả team thế nào?            — tờ lịch / dải tuần + một câu tóm tắt
     2. Việc gì phải xử lý ngay?    — việc đã trễ hạn, trễ lâu nhất lên đầu
     3. Mỗi người còn những gì?     — mỗi người một mục thu gọn được
     4. KPI, chiến dịch             — chỉ hiện khi có
   ========================================================================== */

// ─── Quy tắc việc (khớp teamReportDoc.ts / TaskController) ───────────────────

const deadlineOf = (t: TeamTask) => t.due_at ?? t.end_at ?? t.start_at;
const isOpen = (t: TeamTask) => t.status !== 'DONE' && t.status !== 'CANCELLED';
const isLate = (t: TeamTask, now: Date) => {
  const d = deadlineOf(t);
  return isOpen(t) && d !== null && d.getTime() < now.getTime();
};
const lateText = (t: TeamTask, now: Date) => {
  const days = Math.floor((now.getTime() - (deadlineOf(t) as Date).getTime()) / DAY_MS);
  return days >= 1 ? `Trễ ${days} ngày` : 'Trễ hạn';
};

type Tone = 'late' | 'doing' | 'review' | 'done' | 'idle';
const toneOf = (t: TeamTask, now: Date): Tone =>
  isLate(t, now) ? 'late'
  : t.status === 'DONE' ? 'done'
  : t.status === 'IN_PROGRESS' ? 'doing'
  : t.status === 'REVIEW' ? 'review'
  : 'idle';

const stateLabel = (t: TeamTask, now: Date) => (isLate(t, now) ? lateText(t, now) : TASK_STATUS[t.status] ?? t.status);

// ─── Khối nhỏ ────────────────────────────────────────────────────────────────

/** Thanh tỉ lệ xong / đang mở / trễ. */
const meter = (done: number, open: number, late: number, label: string) => {
  const total = done + open + late;
  if (total === 0) return html`<span class="meter" role="img" aria-label="${label}"></span>`;
  const w = (n: number) => `${((n / total) * 100).toFixed(2)}%`;
  return html`<span class="meter" role="img" aria-label="${label}">
    <span class="seg-done" style="width:${w(done)}"></span><span class="seg-open" style="width:${w(open)}"></span><span class="seg-late" style="width:${w(late)}"></span>
  </span>`;
};

const taskItem = (task: TeamTask, when: string, now: Date, who?: string) => {
  const tone = toneOf(task, now);
  return html`<li class="${cls('item', `item--${tone}`)}">
    <span class="when">${when}</span>
    <span class="what">
      <span class="title">${task.title}</span>
      <span class="meta">${who ? html`${who}, ` : ''}<span class="${cls('state', `state--${tone}`)}">${stateLabel(task, now)}</span></span>
    </span>
  </li>`;
};

// ─── Trang ───────────────────────────────────────────────────────────────────

export const renderTeamReportPage = (input: TeamReportInput, docxHref: string): string => {
  const now = input.now ?? new Date();
  const isWeek = input.period === 'WEEK';
  const last = new Date(input.start.getTime() + (isWeek ? 6 : 0) * DAY_MS);
  const periodTitle = isWeek
    ? `Tuần ${ddmm(input.start)} – ${ddmmyyyy(last)}`
    : `${WEEKDAY[weekdayIdx(input.start)]}, ${ddmmyyyy(input.start)}`;

  /** Báo cáo tuần cần thứ + ngày, báo cáo ngày chỉ cần giờ; việc trễ luôn hiện ngày hạn. */
  const whenText = (task: TeamTask) => {
    const late = isLate(task, now);
    const a = late ? deadlineOf(task) : task.start_at ?? task.due_at ?? task.end_at;
    if (!a) return '—';
    const day = isWeek || late ? `${SHORT_WEEKDAY[weekdayIdx(a)]} ${ddmm(a)}` : '';
    if (task.all_day || late) return day || 'Cả ngày';
    const time = task.start_at ? hhmm(task.start_at) : `hạn ${hhmm(a)}`;
    return day ? `${day}, ${time}` : time;
  };

  // Mỗi người: việc trong kỳ (bỏ việc đã huỷ) + việc tồn từ trước
  const people = input.members.map((m) => {
    const tasks = m.tasks.filter((x) => x.status !== 'CANCELLED');
    const open = [...m.overdueBefore, ...tasks.filter(isOpen)].sort(
      (a, b) => (deadlineOf(a)?.getTime() ?? Infinity) - (deadlineOf(b)?.getTime() ?? Infinity)
    );
    const done = tasks.filter((x) => x.status === 'DONE');
    const late = open.filter((x) => isLate(x, now)).length;
    return { name: m.name, tasks, open, done, late };
  });
  // Ai trễ nhiều / còn nhiều việc lên đầu — người đọc cần thấy chỗ có vấn đề trước
  const active = people
    .filter((x) => x.tasks.length > 0 || x.open.length > 0)
    .sort((a, b) => b.late - a.late || b.open.length - a.open.length || a.name.localeCompare(b.name, 'vi'));
  const idle = people.filter((x) => x.tasks.length === 0 && x.open.length === 0);

  const total = active.reduce((n, x) => n + x.tasks.length, 0);
  const doneCount = active.reduce((n, x) => n + x.done.length, 0);
  const lateCount = active.reduce((n, x) => n + x.late, 0);

  const lede =
    total === 0
      ? html`<p class="lede">Chưa có việc nào được xếp trong kỳ này.</p>`
      : html`<p class="lede"><strong class="good">Đã xong ${doneCount}/${total} việc</strong> của ${active.length} người.
          ${lateCount > 0 ? html`<strong class="bad">${lateCount} việc đang trễ hạn.</strong>` : 'Không có việc trễ hạn.'}</p>`;

  // ── 1. Đầu trang: tờ lịch (ngày) hoặc dải 7 tờ (tuần) ──
  let hero: SafeHtml;
  if (isWeek) {
    const byDay = new Map<string, TeamTask[]>();
    for (const x of active) {
      for (const task of x.tasks) {
        const a = task.start_at ?? task.due_at ?? task.end_at;
        if (!a) continue;
        const key = vnDayKey(a);
        byDay.set(key, [...(byDay.get(key) ?? []), task]);
      }
    }
    const todayKey = vnDayKey(now);
    const days = Array.from({ length: 7 }, (_, i) => new Date(input.start.getTime() + i * DAY_MS + 12 * 3600_000));
    hero = html`
      <h1 style="margin-top:1.5rem">${periodTitle}</h1>
      <ol class="week" aria-label="Việc theo ngày trong tuần">
        ${days.map((d) => {
          const list = byDay.get(vnDayKey(d)) ?? [];
          const dn = list.filter((x) => x.status === 'DONE').length;
          const lt = list.filter((x) => isLate(x, now)).length;
          const label = `${WEEKDAY[weekdayIdx(d)]} ${ddmm(d)}: ${list.length} việc, xong ${dn}, trễ ${lt}`;
          return html`<li class="${cls('wk', vnDayKey(d) === todayKey && 'wk--today', list.length === 0 && 'wk--empty')}" aria-label="${label}">
            <span class="wk-wd">${SHORT_WEEKDAY[weekdayIdx(d)]}</span>
            <span class="wk-num">${dayNum(d)}</span>
            ${list.length > 0 ? html`<span class="wk-bar">${meterSegments(dn, list.length - dn - lt, lt)}</span>` : html`<span class="wk-bar"></span>`}
            <span class="wk-cap">${list.length > 0 ? `${dn}/${list.length}` : '–'}</span>
          </li>`;
        })}
      </ol>
      ${lede}${stamp(now)}${actions(docxHref)}`;
  } else {
    hero = html`
      <div class="hero-day">
        <h1 class="leaf" aria-label="${periodTitle}">
          <span class="leaf-wd">${WEEKDAY[weekdayIdx(input.start)]}</span>
          <span class="leaf-num">${dayNum(input.start)}</span>
          <span class="leaf-my">${monthYear(input.start)}</span>
        </h1>
        <div class="text">${lede}${stamp(now)}</div>
      </div>
      ${actions(docxHref)}`;
  }

  // ── 2. Cần xử lý ngay ──
  const urgent = active
    .flatMap((x) => x.open.map((task) => ({ task, who: x.name })))
    .filter(({ task }) => isLate(task, now))
    .sort((a, b) => (deadlineOf(a.task) as Date).getTime() - (deadlineOf(b.task) as Date).getTime())
    .slice(0, 30);

  const urgentBlock = urgent.length > 0
    ? html`<h2>Cần xử lý ngay</h2><p class="h2-note">Việc đã quá hạn mà chưa xong, quá hạn lâu nhất ở trên.</p>
      <ul class="items urgent">${urgent.map(({ task, who }) => taskItem(task, `Hạn ${ddmm(deadlineOf(task) as Date)}`, now, who))}</ul>`
    : '';

  // ── 3. Từng người ──
  const peopleBlock = active.length > 0
    ? html`<h2>Việc của từng người</h2><p class="h2-note">Người có việc trễ ở trên.</p>
      ${active.map((x) => {
        const openNotLate = x.open.length - x.late;
        const tally = [`Xong ${x.done.length}/${x.tasks.length}`, x.late ? `${x.late} trễ` : '', openNotLate ? `${openNotLate} còn lại` : '']
          .filter(Boolean).join(', ');
        return html`<details class="person" ${raw(x.open.length > 0 ? 'open' : '')}>
          <summary>
            <span class="who">${x.name}</span>
            <span class="tally">${meter(x.done.length, openNotLate, x.late, tally)}<span class="${x.late ? 'bad' : ''}">${tally}</span></span>
          </summary>
          ${x.open.length > 0 ? html`<ul class="items">${x.open.map((task) => taskItem(task, whenText(task), now))}</ul>` : ''}
          ${x.done.length > 0
            ? html`<p class="done-line"><b>Đã xong ${x.done.length} việc:</b> ${x.done.map((d) => d.title).join('; ')}.</p>`
            : ''}
        </details>`;
      })}
      ${idle.length > 0 ? html`<p class="idle-line">Không có việc trong kỳ: ${idle.map((x) => x.name).join(', ')}.</p>` : ''}`
    : '';

  // ── 4a. KPI ──
  const kpiBlock = input.kpis.length > 0
    ? html`<h2>${isWeek ? 'KPI tuần và tháng' : 'KPI tháng này'}</h2>
      <ul class="rows">${input.kpis.map((k) => {
        const pct = k.target && k.actual !== null ? Math.round((k.actual / k.target) * 100) : null;
        const unit = k.unit ? ` ${k.unit}` : '';
        const tone = pct === null ? 'idle' : pct >= 100 ? 'done' : pct >= 70 ? 'review' : 'late';
        return html`<li class="row">
          <div class="row-head">
            <span class="row-name">${k.name}${k.weekly ? html` <span class="meta" style="display:inline">(tuần)</span>` : ''}</span>
            <span class="row-val">${k.actual !== null ? fmtNum(k.actual) : '—'} / ${k.target !== null ? fmtNum(k.target) + unit : '—'}
              ${pct !== null ? html` <b class="${cls('state', `state--${tone}`)}">${pct}%</b>` : ''}</span>
          </div>
          ${pct !== null ? html`<span class="meter" role="img" aria-label="Đạt ${pct}%"><span class="${`seg-${tone === 'review' ? 'review' : tone === 'late' ? 'late' : 'done'}`}" style="width:${Math.min(100, pct)}%"></span></span>` : ''}
          ${k.owner ? html`<span class="meta">${k.owner}</span>` : ''}
        </li>`;
      })}</ul>`
    : '';

  // ── 4b. Chiến dịch ──
  const campaignBlock = input.campaigns.length > 0
    ? html`<h2>Chiến dịch trong kỳ</h2>
      <ul class="rows">${input.campaigns.map((c) => html`<li class="row">
        <div class="row-head">
          <span class="row-name">${c.name}</span>
          <span class="row-val">${CAMPAIGN_STATUS[c.status] ?? c.status}</span>
        </div>
        <span class="meta">${c.start ? ddmm(c.start) : '…'} – ${c.end ? ddmmyyyy(c.end) : '…'}${c.owner ? `, ${c.owner} phụ trách` : ''}</span>
      </li>`)}</ul>`
    : '';

  return page({
    title: `Báo cáo công việc team, ${periodTitle}`,
    kind: isWeek ? 'Báo cáo công việc team, theo tuần' : 'Báo cáo công việc team, theo ngày',
    body: html`${hero}${urgentBlock}${peopleBlock}${kpiBlock}${campaignBlock}`,
  }).value;
};

/** Các đoạn màu bên trong một thanh (đã có khung .wk-bar / .meter bên ngoài). */
const meterSegments = (done: number, open: number, late: number) => {
  const total = done + open + late;
  const w = (n: number) => `${((n / total) * 100).toFixed(2)}%`;
  return html`<span class="seg-done" style="width:${w(done)}"></span><span class="seg-open" style="width:${w(open)}"></span><span class="seg-late" style="width:${w(late)}"></span>`;
};
