/* ── Ngày giờ (giờ Việt Nam) + nhãn trạng thái cho trang QR ────────────────
   Nhãn khớp frontend/src/types (media.ts, task.ts) để người xem thấy cùng chữ
   như trong ứng dụng.                                                        */

const TZ = 'Asia/Ho_Chi_Minh';
const VN_OFFSET_MS = 7 * 3600_000;
export const DAY_MS = 86_400_000;

export const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export const SHORT_WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

const parts = (d: Date) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d).map((x) => [x.type, x.value])
  );
  return { d: p.day, m: p.month, y: p.year, hh: p.hour, mm: p.minute };
};

export const weekdayIdx = (d: Date) => new Date(d.getTime() + VN_OFFSET_MS).getUTCDay();
export const dayNum = (d: Date) => Number(parts(d).d);
export const hhmm = (d: Date) => { const v = parts(d); return `${v.hh}:${v.mm}`; };
export const ddmm = (d: Date) => { const v = parts(d); return `${v.d}/${v.m}`; };
export const ddmmyyyy = (d: Date) => { const v = parts(d); return `${v.d}/${v.m}/${v.y}`; };
export const monthYear = (d: Date) => { const v = parts(d); return `Tháng ${Number(v.m)}, ${v.y}`; };
/** Khoá ngày theo giờ VN, dùng gom việc theo ngày. */
export const vnDayKey = (d: Date) => { const v = parts(d); return `${v.y}-${v.m}-${v.d}`; };
/** 'YYYY-MM-DD' theo giờ VN (cho thuộc tính datetime / tên file). */
export const vnYmd = (d: Date) => { const v = parts(d); return `${v.y}-${v.m}-${v.d}`; };

export const fmtNum = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

export const TASK_STATUS: Record<string, string> = {
  TODO: 'Chưa làm',
  IN_PROGRESS: 'Đang làm',
  REVIEW: 'Chờ duyệt',
  DONE: 'Hoàn thành',
  CANCELLED: 'Đã huỷ',
};

export const TASK_TYPE: Record<string, string> = {
  IDEA: 'Lên ý tưởng',
  CONTENT: 'Viết nội dung',
  DESIGN: 'Thiết kế',
  SHOOTING: 'Quay chụp',
  EDITING: 'Dựng / hậu kỳ',
  PUBLISHING: 'Đăng bài',
  REPORTING: 'Đo lường số liệu',
  OTHER: 'Khác',
};

export const CAMPAIGN_STATUS: Record<string, string> = {
  PLANNED: 'Kế hoạch',
  PENDING_REVIEW: 'Chờ duyệt',
  ACTIVE: 'Đang chạy',
  PAUSED: 'Tạm dừng',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã huỷ',
};

export const POST_STATUS: Record<string, string> = {
  IDEA: 'Ý tưởng',
  SCRIPTING: 'Viết kịch bản',
  PRODUCING: 'Đang sản xuất',
  REVIEW: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  SCHEDULED: 'Đã lên lịch',
  PUBLISHED: 'Đã đăng',
  ARCHIVED: 'Lưu trữ',
  CANCELLED: 'Đã huỷ',
};

export const POST_TYPE: Record<string, string> = {
  ARTICLE: 'Bài viết',
  VIDEO: 'Video',
  REEL: 'Reel / Short',
  IMAGE: 'Ảnh',
  POSTER: 'Poster / Thiết kế',
  JD: 'Tuyển dụng (JD)',
  OTHER: 'Khác',
};

export const PLATFORM: Record<string, string> = {
  FACEBOOK: 'Facebook',
  TIKTOK: 'TikTok',
  YOUTUBE: 'YouTube',
  INSTAGRAM: 'Instagram',
  WEBSITE: 'Website',
  THREADS: 'Threads',
  LINKEDIN: 'LinkedIn',
  ZALO: 'Zalo',
  OTHER: 'Khác',
};

/** Nhóm tiến độ của bài đăng: quyết định màu chấm trên thước thời gian. */
export const postStage = (status: string): 'done' | 'ready' | 'doing' | 'idle' | 'off' =>
  status === 'PUBLISHED' ? 'done'
  : status === 'SCHEDULED' || status === 'APPROVED' ? 'ready'
  : status === 'SCRIPTING' || status === 'PRODUCING' || status === 'REVIEW' ? 'doing'
  : status === 'CANCELLED' || status === 'ARCHIVED' ? 'off'
  : 'idle';
