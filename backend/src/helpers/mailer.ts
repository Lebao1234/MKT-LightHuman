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
  /** Nhãn nhỏ góc phải đầu thư (vd. "Phối hợp", "Quá hạn") */
  tag?: string;
  /** Dòng tiêu đề lớn trong thân mail */
  heading: string;
  /** Đoạn mở đầu (văn bản thuần, tự escape) */
  intro: string;
  /** Tên đối tượng chính (tên việc / chiến dịch), in đậm đầu khung chi tiết */
  highlight?: string;
  rows?: EmailRow[];
  list?: EmailListItem[];
  cta?: { label: string; path: string };
  /** Màu nhấn: brand (xanh navy + vàng) hoặc danger (cam đỏ) */
  tone?: 'brand' | 'danger';
}

// Màu nhận diện lấy từ logo LightHuman
const NAVY = '#13294B';
const GOLD = '#F0CF64';
const DANGER = '#C2410C';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Logo PNG công khai (frontend/public/brand). Gmail không hiện SVG/base64 nên phải là URL. */
const logoUrl = () => process.env.MAIL_LOGO_URL?.trim() || `${appUrl()}/brand/lh-logo-full.png`;

/** Dựng HTML (bảng + style inline để mọi trình đọc mail hiển thị giống nhau) + bản text thuần. */
export const renderEmail = (t: EmailTemplate, recipientName?: string | null): { html: string; text: string } => {
  const danger = t.tone === 'danger';
  const accent = danger ? DANGER : NAVY;
  const base = appUrl();
  const ctaUrl = t.cta ? `${base}${t.cta.path}` : null;
  const e = escapeHtml;

  const tagHtml = t.tag
    ? `<span style="display:inline-block;padding:5px 11px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:${danger ? DANGER : NAVY};background:${danger ? '#FFF1EA' : '#FDF6DC'};border:1px solid ${danger ? '#FBD3C0' : '#F3E3A6'}">${e(t.tag)}</span>`
    : '';

  const rows = t.rows ?? [];
  const rowsHtml = rows
    .map(
      (r, i) => `<tr>
        <td style="padding:11px 0;${i ? 'border-top:1px solid #E9ECF2;' : ''}width:112px;vertical-align:top;font-size:12px;line-height:20px;color:#7A8499">${e(r.label)}</td>
        <td style="padding:11px 0;${i ? 'border-top:1px solid #E9ECF2;' : ''}vertical-align:top;font-size:14px;line-height:20px;font-weight:600;color:${r.danger ? DANGER : '#1F2A3D'}">${e(r.value).replace(/\n/g, '<br>')}</td>
      </tr>`
    )
    .join('');

  const detailsHtml = t.highlight || rowsHtml
    ? `<tr><td style="padding:22px 36px 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F8FB;border:1px solid #E9ECF2;border-left:4px solid ${danger ? DANGER : GOLD};border-radius:10px">
          ${t.highlight ? `<tr><td style="padding:16px 20px ${rowsHtml ? '4px' : '16px'};font-size:17px;line-height:24px;font-weight:700;color:${NAVY}">${e(t.highlight)}</td></tr>` : ''}
          ${rowsHtml ? `<tr><td style="padding:4px 20px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml}</table></td></tr>` : ''}
        </table>
      </td></tr>`
    : '';

  const listHtml = (t.list ?? []).length
    ? `<tr><td style="padding:18px 36px 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E9ECF2;border-radius:10px">
          ${(t.list ?? [])
            .map(
              (it, i) => `<tr><td style="padding:13px 18px;${i ? 'border-top:1px solid #E9ECF2;' : ''}">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
                  <td style="width:14px;vertical-align:top;padding-top:6px"><div style="width:8px;height:8px;border-radius:50%;background:${it.danger ? DANGER : GOLD}"></div></td>
                  <td>
                    <div style="font-size:14px;line-height:20px;font-weight:600;color:#1F2A3D">${e(it.title)}</div>
                    <div style="font-size:12px;line-height:18px;margin-top:2px;color:${it.danger ? DANGER : '#7A8499'}">${e(it.meta)}</div>
                  </td>
                </tr></table>
              </td></tr>`
            )
            .join('')}
        </table>
      </td></tr>`
    : '';

  const ctaHtml = ctaUrl && t.cta
    ? `<tr><td style="padding:28px 36px 0">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:9px;background:${accent}">
          <a href="${e(ctaUrl)}" style="display:inline-block;padding:13px 24px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:9px">${e(t.cta.label)} &nbsp;&rarr;</a>
        </td></tr></table>
      </td></tr>`
    : '';

  const greet = recipientName ? `Chào <b style="color:${NAVY}">${e(recipientName)}</b>,` : 'Chào bạn,';

  const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${e(t.heading)}</title></head>
<body style="margin:0;padding:0;background:#EEF1F6;font-family:${FONT};-webkit-font-smoothing:antialiased">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0">${e(t.highlight ? `${t.heading}: ${t.highlight}` : t.intro)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF1F6;padding:32px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(19,41,75,.08)">
        <tr><td style="height:6px;background:${danger ? DANGER : GOLD};font-size:0;line-height:0">&nbsp;</td></tr>
        <tr><td style="padding:14px 30px 10px;border-bottom:1px solid #EEF0F4">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="vertical-align:middle"><a href="${e(base)}" style="text-decoration:none"><img src="${e(logoUrl())}" width="150" alt="LightHuman" style="display:block;width:150px;height:auto;border:0;color:${NAVY};font-size:18px;font-weight:700"></a></td>
            <td align="right" style="vertical-align:middle">${tagHtml}</td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:28px 36px 0;font-size:23px;line-height:31px;font-weight:800;color:${NAVY};letter-spacing:-.01em">${e(t.heading)}</td></tr>
        <tr><td style="padding:12px 36px 0;font-size:15px;line-height:24px;color:#4A5568">${greet}<br>${e(t.intro)}</td></tr>
        ${detailsHtml}
        ${listHtml}
        ${ctaHtml}
        <tr><td style="padding:32px 36px 0"><div style="border-top:1px solid #EEF0F4;font-size:0;line-height:0">&nbsp;</div></td></tr>
        <tr><td style="padding:14px 36px 28px;font-size:12px;line-height:19px;color:#98A1B3">
          Email tự động từ hệ thống nội bộ <b style="color:#6B7489">LightHuman</b>. Không cần trả lời thư này.<br>
          Muốn nhận ít email hơn? Tắt từng loại trong <a href="${e(base)}/settings/notifications" style="color:${NAVY};text-decoration:underline">Cài đặt → Thông báo</a>.
        </td></tr>
      </table>
      <div style="padding:18px 0 0;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#A3ACBD;font-family:${FONT}">Light Human · Personnel Love</div>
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
    ...(t.list ?? []).map((i) => `• ${i.title} — ${i.meta}`),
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
