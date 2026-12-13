import { brandLogoPng } from '../../helpers/brandedQr';
import { html, raw, type SafeHtml } from './html';
import { ddmmyyyy, hhmm } from './format';

/* ==========================================================================
   KHUNG TRANG QR (dùng chung cho báo cáo team và kế hoạch chiến dịch)
   --------------------------------------------------------------------------
   Mở trên điện thoại ngay sau khi quét → một cột, chữ ≥ 15px, không cần
   phóng to. Trên máy tính là một "tờ giấy" 40rem ở giữa. In / lưu PDF thì
   bỏ nút, mở hết các mục thu gọn.

   Hệ màu lấy từ logo: navy (chữ) + vàng kim (điểm nhấn). Chữ:
   - Playfair Display: tiêu đề, ngày — cùng kiểu Didone tương phản cao như
     chữ "Light Human" trong logo.
   - Be Vietnam Pro: nội dung — font do người Việt thiết kế, dấu chuẩn.
   ========================================================================== */

const CSS = `
:root{
  --ink:#13294B; --ink-2:#3C4C66; --ink-3:#69768C;
  --gold:#E9C45A; --gold-ink:#8A6510; --gold-wash:#FBF4DF;
  --paper:#FFFFFF; --mist:#F1F4F9; --rule:#D8DEE8; --desk:#E6EAF1;
  --late:#B42318; --late-wash:#FDF0EE; --done:#12734F; --doing:#2F5FAD; --review:#A86E0B; --idle:#A3ABB8;
  --serif:"Playfair Display",Georgia,"Times New Roman",serif;
  --sans:"Be Vietnam Pro",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--desk);color:var(--ink);font:400 15px/1.55 var(--sans);font-feature-settings:"tnum" 1}
.paper{max-width:40rem;margin:0 auto;background:var(--paper);min-height:100vh;padding:1.25rem 1.25rem 2.5rem}
@media (min-width:44rem){.paper{margin:2rem auto;min-height:0;border-radius:4px;padding:2.25rem 2.5rem 3rem;box-shadow:0 1px 2px rgba(19,41,75,.08),0 12px 32px -12px rgba(19,41,75,.18)}}
a{color:var(--ink)}
:focus-visible{outline:2px solid var(--doing);outline-offset:2px;border-radius:2px}

/* Đầu trang */
.masthead{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding-bottom:1rem;border-bottom:1px solid var(--rule)}
.masthead img{height:38px;width:auto;display:block}
.kind{margin:0;font-size:.8125rem;color:var(--gold-ink);font-weight:600;text-align:right}

h1,h2,h3{font-family:var(--serif);font-weight:700;color:var(--ink);margin:0}
h1{font-size:2rem;line-height:1.15;letter-spacing:-.01em}
h2{font-size:1.3rem;line-height:1.25;margin:2.25rem 0 .25rem}
.h2-note{margin:0 0 .9rem;color:var(--ink-3);font-size:.875rem}
.lede{font-size:1.0625rem;margin:.9rem 0 .25rem;max-width:34em}
.lede strong{font-weight:600}
.stamp{margin:0;font-size:.8125rem;color:var(--ink-3)}
.good{color:var(--done)} .bad{color:var(--late)}

/* Nút */
.actions{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1.1rem}
.btn{appearance:none;display:inline-flex;align-items:center;gap:.4rem;min-height:2.5rem;padding:.5rem .95rem;border-radius:6px;border:1px solid var(--ink);background:var(--ink);color:#fff;font:600 .875rem/1 var(--sans);text-decoration:none;cursor:pointer}
.btn--ghost{background:transparent;color:var(--ink);border-color:var(--rule)}
.btn:hover{filter:brightness(1.12)} .btn--ghost:hover{background:var(--mist);filter:none}
.btn svg{width:16px;height:16px;flex:none}

/* Tờ lịch — điểm nhấn duy nhất của trang */
.leaf{display:inline-flex;flex-direction:column;align-items:center;min-width:5.5rem;border:1px solid var(--rule);border-radius:6px;overflow:hidden;background:var(--paper);text-align:center}
.leaf-wd{display:block;width:100%;background:var(--ink);color:var(--gold);font:600 .75rem/1 var(--sans);padding:.45rem .5rem .4rem}
.leaf-num{display:block;font:700 2.75rem/1 var(--serif);padding:.35rem .6rem 0}
.leaf-my{display:block;font:500 .75rem/1.3 var(--sans);color:var(--ink-3);padding:.15rem .5rem .5rem}
.hero-day{display:flex;gap:1.1rem;align-items:flex-start;margin-top:1.5rem}
.hero-day .text{min-width:0;flex:1}
.hero-day h1{font-size:1.5rem}

.week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:.3rem;margin-top:1.1rem}
.wk{border:1px solid var(--rule);border-radius:5px;overflow:hidden;text-align:center;background:var(--paper)}
.wk-wd{display:block;background:var(--ink);color:var(--gold);font:600 .6875rem/1 var(--sans);padding:.35rem 0 .3rem}
.wk-num{display:block;font:700 1.35rem/1 var(--serif);padding:.3rem 0 .2rem}
.wk-bar{display:flex;height:4px;margin:0 .35rem;border-radius:2px;overflow:hidden;background:var(--mist)}
.wk-cap{display:block;font-size:.6875rem;color:var(--ink-3);padding:.25rem 0 .35rem}
.wk--today{border-color:var(--gold);box-shadow:0 0 0 2px var(--gold) inset}
.wk--empty .wk-num{color:var(--idle)}
.seg-done{background:var(--done)} .seg-open{background:var(--doing)} .seg-late{background:var(--late)} .seg-review{background:var(--review)} .seg-idle{background:var(--idle)}

/* Thanh tỉ lệ */
.meter{display:flex;height:6px;border-radius:3px;overflow:hidden;background:var(--mist)}
.legend{display:flex;flex-wrap:wrap;gap:.35rem 1rem;margin:.5rem 0 0;padding:0;list-style:none;font-size:.8125rem;color:var(--ink-2)}
.legend li{display:flex;align-items:center;gap:.35rem}
.legend i{width:8px;height:8px;border-radius:50%;display:inline-block}

/* Danh sách việc: viền trái mang màu tình trạng */
.items{list-style:none;margin:0;padding:0}
.item{display:grid;grid-template-columns:4.75rem 1fr;gap:.15rem .75rem;padding:.6rem 0 .6rem .75rem;border-left:3px solid var(--idle);border-bottom:1px solid var(--mist)}
.item:last-child{border-bottom:0}
.item--late{border-left-color:var(--late)} .item--doing{border-left-color:var(--doing)} .item--review{border-left-color:var(--review)} .item--done{border-left-color:var(--done)} .item--ready{border-left-color:var(--gold)}
.when{font-size:.8125rem;color:var(--ink-3);padding-top:.1rem}
.item--late .when{color:var(--late);font-weight:600}
.what{min-width:0}
.title{display:block;font-weight:500;overflow-wrap:anywhere}
.meta{display:block;font-size:.8125rem;color:var(--ink-3)}
.state{font-size:.8125rem;font-weight:600}
.state--late{color:var(--late)} .state--doing{color:var(--doing)} .state--review{color:var(--review)} .state--done{color:var(--done)} .state--idle{color:var(--ink-3)} .state--ready{color:var(--gold-ink)}
.urgent{background:var(--late-wash);border-radius:6px;padding:.25rem .9rem}
.urgent .item{border-bottom-color:#F6DCD8}

/* Từng người */
.person{border-top:1px solid var(--rule)}
.person:last-of-type{border-bottom:1px solid var(--rule)}
.person summary{list-style:none;cursor:pointer;display:grid;grid-template-columns:1fr auto;gap:.35rem .75rem;align-items:center;padding:.85rem 0}
.person summary::-webkit-details-marker{display:none}
.person summary::after{content:"";grid-column:2;grid-row:1;width:.55rem;height:.55rem;border-right:2px solid var(--ink-3);border-bottom:2px solid var(--ink-3);transform:rotate(45deg);margin:0 .2rem .2rem 0;transition:transform .15s}
.person[open] summary::after{transform:rotate(225deg);margin:.25rem .2rem 0 0}
.who{font-weight:600;font-size:1rem}
.tally{grid-column:1/-1;display:flex;align-items:center;gap:.75rem;font-size:.8125rem;color:var(--ink-2)}
.tally .meter{flex:1;max-width:12rem}
.person .items{margin-bottom:.75rem}
.done-line{margin:0 0 1rem;font-size:.8125rem;color:var(--ink-3)}
.done-line b{color:var(--done);font-weight:600}
.idle-line{margin:.75rem 0 0;font-size:.8125rem;color:var(--ink-3)}

/* Bảng nhỏ (KPI, chiến dịch) */
.rows{list-style:none;margin:0;padding:0}
.row{padding:.7rem 0;border-bottom:1px solid var(--mist)}
.row:last-child{border-bottom:0}
.row-head{display:flex;justify-content:space-between;gap:1rem;align-items:baseline}
.row-name{font-weight:500;min-width:0;overflow-wrap:anywhere}
.row-val{white-space:nowrap;font-size:.875rem;color:var(--ink-2)}
.row-val b{font-weight:700}
.row .meter{margin-top:.4rem;height:4px}
.row .meta{margin-top:.1rem}

/* Kế hoạch chiến dịch */
.code{margin:1.5rem 0 .35rem;font-size:.8125rem;color:var(--gold-ink);font-weight:600}
.pill{display:inline-flex;align-items:center;gap:.4rem;margin-top:.75rem;padding:.2rem .65rem;border-radius:999px;background:var(--mist);font-size:.8125rem;font-weight:600}
.pill i{width:7px;height:7px;border-radius:50%;background:var(--doing)}
.pill--ACTIVE i{background:var(--done)} .pill--PAUSED i,.pill--PENDING_REVIEW i{background:var(--review)} .pill--CANCELLED i{background:var(--late)} .pill--COMPLETED i{background:var(--ink)} .pill--PLANNED i{background:var(--gold)}
.facts{display:grid;grid-template-columns:6.5rem 1fr;gap:.4rem 1rem;margin:1.1rem 0 0;font-size:.9375rem}
.facts dt{color:var(--ink-3);font-size:.875rem}
.facts dd{margin:0;overflow-wrap:anywhere}
.objective{white-space:pre-line;max-width:36em;margin:0}

.ruler{position:relative;margin:2.4rem 0 .5rem;padding:0 .25rem}
.ruler-track{position:relative;height:10px;border-radius:5px;background:var(--mist)}
.ruler-past{position:absolute;inset:0 auto 0 0;border-radius:5px;background:var(--ink)}
.ruler-dot{position:absolute;top:50%;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;border:2px solid var(--paper)}
.ruler-today{position:absolute;bottom:100%;transform:translateX(-50%);margin-bottom:.35rem;white-space:nowrap;font-size:.75rem;font-weight:600;color:var(--gold-ink)}
.ruler-today::after{content:"";position:absolute;left:50%;top:100%;margin-left:-1px;width:2px;height:1.4rem;background:var(--gold)}
.ruler-ends{display:flex;justify-content:space-between;margin-top:.45rem;font-size:.8125rem;color:var(--ink-2)}
.ruler-left{margin:.6rem 0 0;font-family:var(--serif);font-size:1.15rem;font-weight:700}
.dot-done{background:var(--done)} .dot-ready{background:var(--gold)} .dot-doing{background:var(--doing)} .dot-idle{background:var(--idle)} .dot-off{background:var(--late)}

.stats{display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-top:1.25rem}
.stat p{margin:0}
.stat-num{font:700 1.6rem/1.1 var(--serif)}
.stat-label{font-size:.8125rem;color:var(--ink-3);margin-bottom:.45rem!important}

.month{margin:1.4rem 0 .35rem;font-size:.875rem;font-weight:600;color:var(--gold-ink)}

.empty{margin:.25rem 0 0;color:var(--ink-3);font-size:.9375rem}

footer{margin-top:3rem;padding-top:1rem;border-top:1px solid var(--rule);font-size:.75rem;color:var(--ink-3)}
footer p{margin:0 0 .25rem}

@media (max-width:22rem){.item{grid-template-columns:1fr}.week{gap:.2rem}.wk-num{font-size:1.1rem}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
@media print{
  @page{size:A4;margin:14mm}
  body{background:#fff;font-size:11pt}
  .paper{max-width:none;margin:0;padding:0;box-shadow:none}
  .actions,.person summary::after{display:none}
  .person,.row,.item{break-inside:avoid}
  h2{break-after:avoid}
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}
`;

let logoDataUrl: string | null = null;
const logo = () => (logoDataUrl ??= `data:image/png;base64,${brandLogoPng().toString('base64')}`);

const ICON_DOC = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 12v6m-3-3 3 3 3-3"/></svg>');
const ICON_PRINT = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/></svg>');

/** Nút tải Word + in. `docxHref` là link tương đối (?format=docx). */
export const actions = (docxHref: string) => html`
  <div class="actions">
    <a class="btn" href="${docxHref}">${ICON_DOC}Tải file Word</a>
    <button type="button" class="btn btn--ghost" onclick="window.print()">${ICON_PRINT}In hoặc lưu PDF</button>
  </div>`;

/** Dòng "số liệu lúc …" — nhắc người xem rằng quét lại là có số mới. */
export const stamp = (now: Date) =>
  html`<p class="stamp">Số liệu lúc ${hhmm(now)} ngày ${ddmmyyyy(now)}. Quét lại mã để xem số mới nhất.</p>`;

export const page = (o: { title: string; kind: string; body: SafeHtml }) => html`<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#13294B">
<title>${o.title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=Playfair+Display:wght@700&display=swap">
<style>${raw(CSS)}</style>
</head>
<body>
<main class="paper">
  <header class="masthead">
    <img src="${logo()}" alt="LightHuman" width="90" height="38">
    <p class="kind">${o.kind}</p>
  </header>
  ${o.body}
  <footer>
    <p>Trang tạo tự động từ hệ thống nội bộ LightHuman, số liệu tính tại lúc mở.</p>
    <p>Mã QR có thể bị thu hồi. Khi đó trang này sẽ không mở được nữa.</p>
  </footer>
</main>
<script>window.addEventListener('beforeprint',function(){document.querySelectorAll('details').forEach(function(d){d.open=true})})</script>
</body>
</html>`;
