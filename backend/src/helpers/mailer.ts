import { prisma } from '../config/db';
import { EMAIL_KINDS, type EmailKind } from '../schemas/notification';

/* ==========================================================================
   GỬI EMAIL
   --------------------------------------------------------------------------
   Gửi qua API HTTPS của Brevo (mặc định) hoặc Resend — không dùng SMTP vì
   nhiều nơi host (Render gói free…) chặn cổng SMTP ra ngoài.

   Cấu hình (backend/.env):
     BREVO_API_KEY=...            hoặc  RESEND_API_KEY=...
     MAIL_FROM="LightHuman <noreply@ten-mien.vn>"   (địa chỉ đã xác thực ở nhà cung cấp)
     APP_URL=https://mkt-lighthuman.vercel.app       (link trong mail; bỏ trống thì lấy
                                                      origin https đầu tiên trong FRONTEND_URL)

   Chưa có khoá API thì KHÔNG gửi, chỉ ghi log — máy dev chạy bình thường.
   Gửi mail lỗi không bao giờ làm hỏng thao tác chính: mọi hàm ở đây tự bắt lỗi.
   ========================================================================== */

export { EMAIL_KINDS, type EmailKind };

export interface MailMessage {
  to: { email: string; name?: string | null };
  subject: string;
  html: string;
  text: string;
}

const SEND_TIMEOUT_MS = 10_000;

const parseFrom = (raw: string | undefined): { email: string; name: string } | null => {
  if (!raw) return null;
  const m = raw.trim().match(/^(?:"?([^"<]*?)"?\s*)?<([^>]+)>$/);
  if (m) return { name: (m[1] || 'LightHuman').trim(), email: m[2].trim() };
  return raw.includes('@') ? { name: 'LightHuman', email: raw.trim() } : null;
};

export const mailProvider = (): 'brevo' | 'resend' | null => {
  if (process.env.BREVO_API_KEY) return 'brevo';
  if (process.env.RESEND_API_KEY) return 'resend';
  return null;
};

/** URL gốc của frontend, dùng làm link trong mail. */
export const appUrl = (): string => {
  const explicit = process.env.APP_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const origins = (process.env.FRONTEND_URL || '').split(',').map((s) => s.trim()).filter(Boolean);
  return (origins.find((o) => o.startsWith('https://')) ?? origins[0] ?? 'http://localhost:5173').replace(/\/+$/, '');
};

/** Gửi MỘT email. Trả về true nếu nhà cung cấp nhận. Không ném lỗi. */
export const sendMail = async (original: MailMessage): Promise<boolean> => {
  const provider = mailProvider();
  const from = parseFrom(process.env.MAIL_FROM);

  if (!provider || !from) {
    console.log(`[mail] (chưa cấu hình BREVO_API_KEY/RESEND_API_KEY + MAIL_FROM — không gửi) → ${original.to.email}: ${original.subject}`);
    return false;
  }

  // Máy dev dùng chung DB thật: MAIL_REDIRECT_TO dồn mọi mail về một hộp thư
  // để thử tính năng mà không làm phiền đồng nghiệp. KHÔNG đặt trên production.
  const redirect = process.env.MAIL_REDIRECT_TO?.trim();
  const msg: MailMessage = redirect
    ? { ...original, to: { email: redirect, name: original.to.name }, subject: `[→ ${original.to.email}] ${original.subject}` }
    : original;
  if (redirect) console.log(`[mail] chuyển hướng ${original.to.email} → ${redirect}: ${original.subject}`);

  try {
    const res =
      provider === 'brevo'
        ? await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: { 'api-key': process.env.BREVO_API_KEY!, 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({
              sender: from,
              to: [{ email: msg.to.email, ...(msg.to.name ? { name: msg.to.name } : {}) }],
              subject: msg.subject,
              htmlContent: msg.html,
              textContent: msg.text,
            }),
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
          })
        : await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              from: `${from.name} <${from.email}>`,
              to: [msg.to.email],
              subject: msg.subject,
              html: msg.html,
              text: msg.text,
            }),
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
          });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.error(`[mail] ${provider} từ chối (${res.status}) → ${msg.to.email}: ${body.slice(0, 300)}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[mail] Không gửi được → ${msg.to.email}:`, err instanceof Error ? err.message : err);
    return false;
  }
};

/* ─── Mẫu email ──────────────────────────────────────────────────────────── */

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export interface EmailRow {
  label: string;
  value: string;
  /** Tô đỏ (vd. hạn đã trễ) */
  danger?: boolean;
}

export interface EmailListItem {
  title: string;
  meta: string;
  danger?: boolean;
}

export interface EmailTemplate {
  /** Nhãn nhỏ trên tiêu đề (vd. "Phối hợp", "Quá hạn") */
  tag?: string;
  /** Dòng tiêu đề lớn (nằm trên dải navy đầu thư) */
  heading: string;
  /** Đoạn mở đầu (văn bản thuần, tự escape) */
  intro: string;
  /** Tên đối tượng chính (tên việc / chiến dịch), in đậm đầu thẻ chi tiết */
  highlight?: string;
  rows?: EmailRow[];
  list?: EmailListItem[];
  cta?: { label: string; path: string };
  /** Màu nhấn: brand (navy + vàng) hoặc danger (cam đỏ, cho mail quá hạn) */
  tone?: 'brand' | 'danger';
}

// Màu nhận diện lấy từ logo LightHuman
const NAVY = '#13294B';
const NAVY_SOFT = '#1E3A66';
const GOLD = '#F0CF64';
const GOLD_DEEP = '#C9A227';
const DANGER = '#C2410C';
const INK = '#1F2A3D';
const MUTED = '#6B7489';
const LINE = '#E6E9F0';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Logo trắng cho dải navy (frontend/public/brand). Gmail không hiện SVG/base64 nên phải là URL công khai. */
const logoUrl = () => process.env.MAIL_LOGO_URL?.trim() || `${appUrl()}/brand/lh-logo-white.png`;

/** Chia mảng thành từng cặp để xếp lưới 2 cột. */
const pairs = <T,>(arr: T[]): T[][] => arr.reduce<T[][]>((acc, x, i) => (i % 2 ? acc[acc.length - 1].push(x) : acc.push([x]), acc), []);

/**
 * Dựng HTML (bảng + style inline để Gmail/Outlook hiển thị giống nhau; khối
 * <style> chỉ thêm co giãn cho điện thoại) + bản text thuần.
 */
export const renderEmail = (t: EmailTemplate, recipientName?: string | null): { html: string; text: string } => {
  const danger = t.tone === 'danger';
  const accent = danger ? DANGER : GOLD;
  const base = appUrl();
  const ctaUrl = t.cta ? `${base}${t.cta.path}` : null;
  const e = escapeHtml;

  // ── Nhãn loại mail (trên tiêu đề, trong dải navy)
  const tagHtml = t.tag
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 14px"><tr><td style="padding:5px 12px;border-radius:999px;background:${danger ? DANGER : GOLD};font-size:11px;line-height:14px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${danger ? '#FFFFFF' : NAVY}">${e(t.tag)}</td></tr></table>`
    : '';

  // ── Thông tin chi tiết: lưới 2 cột, mỗi ô một nhãn + giá trị
  const rows = t.rows ?? [];
  const cell = (r: EmailRow) => `<td class="lh-cell" width="48%" valign="top" style="padding:12px 14px;background:#FFFFFF;border:1px solid ${LINE};border-radius:10px">
      <div style="font-size:11px;line-height:16px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#97A0B3">${e(r.label)}</div>
      <div style="margin-top:4px;font-size:14px;line-height:20px;font-weight:700;color:${r.danger ? DANGER : INK}">${e(r.value).replace(/\n/g, '<br>')}</div>
    </td>`;
  const gridHtml = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="lh-grid" style="border-collapse:separate;border-spacing:0 10px">
        ${pairs(rows)
          .map((p) => `<tr>${cell(p[0])}<td class="lh-gap" width="12" style="width:12px;min-width:12px;font-size:0;line-height:0">&nbsp;</td>${p[1] ? cell(p[1]) : '<td class="lh-cell lh-empty" width="48%">&nbsp;</td>'}</tr>`)
          .join('')}
      </table>`
    : '';

  const detailsHtml = t.highlight || gridHtml
    ? `<tr><td class="lh-pad" style="padding:24px 36px 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F8FB;border-radius:14px">
          <tr><td style="padding:${t.highlight ? '18px' : '8px'} 18px ${gridHtml ? '8px' : '18px'}">
            ${t.highlight ? `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
              <td valign="top" style="padding:7px 10px 0 0"><div style="width:10px;height:10px;border-radius:3px;background:${danger ? DANGER : GOLD}"></div></td>
              <td style="font-size:18px;line-height:25px;font-weight:800;color:${NAVY};letter-spacing:-.01em">${e(t.highlight)}</td>
            </tr></table>` : ''}
            ${gridHtml}
          </td></tr>
        </table>
      </td></tr>`
    : '';

  // ── Danh sách (mail tóm tắt): mỗi việc một thẻ, viền trái màu
  const list = t.list ?? [];
  const listHtml = list.length
    ? `<tr><td class="lh-pad" style="padding:22px 36px 0">
        ${list
          .map(
            (it) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px;border:1px solid ${LINE};border-left:4px solid ${it.danger ? DANGER : GOLD};border-radius:10px;background:#FFFFFF">
              <tr><td style="padding:13px 16px">
                <div style="font-size:14px;line-height:20px;font-weight:700;color:${INK}">${e(it.title)}</div>
                <div style="margin-top:3px;font-size:12.5px;line-height:18px;color:${it.danger ? DANGER : MUTED}">${e(it.meta)}</div>
              </td></tr>
            </table>`
          )
          .join('')}
      </td></tr>`
    : '';

  // ── Nút hành động + link dự phòng
  const ctaHtml = ctaUrl && t.cta
    ? `<tr><td class="lh-pad" style="padding:26px 36px 0">
        <table role="presentation" cellpadding="0" cellspacing="0" class="lh-btn"><tr><td align="center" style="border-radius:10px;background:${danger ? DANGER : NAVY}">
          <a href="${e(ctaUrl)}" style="display:inline-block;padding:14px 28px;font-size:14.5px;line-height:18px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px">${e(t.cta.label)} &nbsp;&rarr;</a>
        </td></tr></table>
        <div style="margin-top:12px;font-size:12px;line-height:18px;color:#97A0B3">Nút không bấm được? Mở <a href="${e(ctaUrl)}" style="color:${NAVY_SOFT};text-decoration:underline;word-break:break-all">${e(ctaUrl.replace(/^https?:\/\//, ''))}</a></div>
      </td></tr>`
    : '';

  const greet = recipientName ? `Chào <b style="color:${NAVY}">${e(recipientName)}</b>,` : 'Chào bạn,';
  const preheader = e(t.highlight ? `${t.heading}: ${t.highlight}` : t.intro);

  const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${e(t.heading)}</title>
<style>
  @media only screen and (max-width:600px){
    .lh-outer{padding:0 !important}
    .lh-card{border-radius:0 !important}
    .lh-pad{padding-left:20px !important;padding-right:20px !important}
    .lh-hero{padding:24px 20px 26px !important}
    .lh-h1{font-size:22px !important;line-height:29px !important}
    .lh-grid{border-spacing:0 !important;margin:10px 0 !important}
    .lh-cell{display:block !important;width:auto !important;margin-bottom:10px !important}
    .lh-gap,.lh-empty{display:none !important}
    .lh-btn{width:100% !important}
    .lh-btn a{display:block !important}
  }
</style></head>
<body style="margin:0;padding:0;background:#EDF0F5;font-family:${FONT};-webkit-font-smoothing:antialiased">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${preheader}&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EDF0F5">
    <tr><td class="lh-outer" align="center" style="padding:36px 12px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="lh-card" style="max-width:600px;background:#FFFFFF;border-radius:18px;overflow:hidden;box-shadow:0 10px 30px -12px rgba(19,41,75,.25)">

        <!-- Đầu thư: dải navy, logo trắng, nhãn + tiêu đề -->
        <tr><td class="lh-hero" style="background:${NAVY};background-image:linear-gradient(135deg,${NAVY} 0%,${NAVY_SOFT} 100%);padding:28px 36px 30px">
          <a href="${e(base)}" style="text-decoration:none"><img src="${e(logoUrl())}" width="132" alt="LightHuman" style="display:block;width:132px;height:auto;border:0;color:#FFFFFF;font-size:18px;font-weight:700"></a>
          <div style="height:26px;line-height:26px;font-size:0">&nbsp;</div>
          ${tagHtml}
          <div class="lh-h1" style="font-size:25px;line-height:33px;font-weight:800;color:#FFFFFF;letter-spacing:-.015em">${e(t.heading)}</div>
        </td></tr>
        <tr><td style="height:4px;background:${accent};font-size:0;line-height:0">&nbsp;</td></tr>

        <!-- Lời chào -->
        <tr><td class="lh-pad" style="padding:28px 36px 0;font-size:15px;line-height:24px;color:#4A5568">${greet}<br>${e(t.intro)}</td></tr>
        ${detailsHtml}
        ${listHtml}
        ${ctaHtml}

        <!-- Chân thư -->
        <tr><td class="lh-pad" style="padding:30px 36px 0"><div style="border-top:1px solid ${LINE};font-size:0;line-height:0">&nbsp;</div></td></tr>
        <tr><td class="lh-pad" style="padding:16px 36px 28px;font-size:12px;line-height:19px;color:#97A0B3">
          Email tự động từ hệ thống nội bộ <b style="color:${MUTED}">LightHuman</b> — không cần trả lời thư này.<br>
          Muốn nhận ít email hơn? Tắt từng loại trong <a href="${e(base)}/settings/notifications" style="color:${NAVY_SOFT};text-decoration:underline">Cài đặt → Thông báo</a>.
        </td></tr>
      </table>

      <div style="margin-top:20px;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#9AA3B5;font-family:${FONT}"><span style="color:${GOLD_DEEP}">&#9670;</span>&nbsp; Light Human · Personnel Love &nbsp;<span style="color:${GOLD_DEEP}">&#9670;</span></div>
    </td></tr>
  </table>
</body></html>`;

  const text = [
    t.heading,
    '',
    recipientName ? `Chào ${recipientName},` : 'Chào bạn,',
    t.intro,
    ...(t.highlight ? ['', t.highlight] : []),
    ...rows.map((r) => `- ${r.label}: ${r.value}`),
    ...list.map((i) => `• ${i.title} — ${i.meta}`),
    ...(ctaUrl && t.cta ? ['', `${t.cta.label}: ${ctaUrl}`] : []),
    '',
    `Tắt email: ${base}/settings/notifications`,
  ].join('\n');

  return { html, text };
};

/* ─── Gửi theo người dùng (tôn trọng tuỳ chọn tắt email) ─────────────────── */

/**
 * Gửi email loại `kind` cho các user id. Bỏ qua người chưa duyệt và người đã
 * tắt loại email này. `build` dựng nội dung riêng từng người (lời chào…).
 * Chạy nền: KHÔNG await ở luồng request — gọi rồi để đó, lỗi tự ghi log.
 */
export const emailUsers = async (
  userIds: number[],
  kind: EmailKind,
  build: (user: { id: number; name: string | null }) => { subject: string; template: EmailTemplate } | null
): Promise<number> => {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return 0;
  try {
    const users = await prisma.user.findMany({
      // Ban lãnh đạo (viewer) không nhận email nào
      where: { id: { in: ids }, approved: true, role: { not: 'viewer' }, NOT: { email_opt_out: { has: kind } } },
      select: { id: true, name: true, email: true },
    });
    let sent = 0;
    for (const u of users) {
      const built = build(u);
      if (!built) continue;
      const { html, text } = renderEmail(built.template, u.name);
      if (await sendMail({ to: { email: u.email, name: u.name }, subject: built.subject, html, text })) sent++;
    }
    return sent;
  } catch (err) {
    console.error(`[mail] Lỗi gửi email "${kind}":`, err);
    return 0;
  }
};

/** Định dạng ngày giờ theo giờ VN cho nội dung mail. */
export const formatVnDateTime = (d: Date, allDay = false) =>
  allDay
    ? d.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
    : d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
