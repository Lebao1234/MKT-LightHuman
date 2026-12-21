/**
 * Nhập Google Sheet "KẾ HOẠCH MARKETING THÁNG 12/2026 — TEAM LIGHT HUMAN" vào PostgreSQL.
 * Dữ liệu được chép cứng trong file này (đọc từ sheet ngày 10/12/2026).
 *
 *   npx ts-node --transpile-only scripts/importSheetT12.ts            # chạy thử, không ghi
 *   npx ts-node --transpile-only scripts/importSheetT12.ts --apply    # ghi thật
 *   npx ts-node --transpile-only scripts/importSheetT12.ts --verify   # đối chiếu DB với sheet
 *
 * Chạy lại nhiều lần không sinh bản sao. Việc đã có thì GIỮ NGUYÊN (không ghi đè
 * trạng thái người dùng đã sửa trên web); số liệu kênh thì ghi đè theo sheet.
 *
 * Không nhập: Data Mail, Mail đã gửi (chưa đưa vào hệ thống), Tổng quan T12 (toàn
 * số tự tính — web tự tính lại). Sheet này không có tab "Lịch đăng bài" nên tháng
 * 12 chưa có bài đăng. "DANH SÁCH TRIỂN LÃM" chưa có module riêng: thông tin sự
 * kiện được gắn vào việc tương ứng của Phúc (địa điểm + mô tả).
 *
 * Mã kế hoạch dùng tiền tố KH-T12-xx: mã là duy nhất trên toàn hệ thống, còn
 * sheet mỗi tháng lại đánh số từ KH-MKT-01.
 */
import path from 'path';
import { randomBytes } from 'crypto';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import type { CampaignStatus, Platform, Prisma, TaskStatus, TaskType } from '@prisma/client';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const prisma = new PrismaClient({ log: ['error'] });
const apply  = process.argv.includes('--apply');
const verify = process.argv.includes('--verify');

// ─── NGÀY GIỜ ─────────────────────────────────────────────────────────────────
const VN = 7 * 3600_000;
/** "dd/mm/yyyy" -> thời điểm UTC ứng với giờ VN đã cho của ngày đó. */
const vnDate = (dmy: string, h = 0, min = 0): Date => {
  const [d, m, y] = dmy.split('/').map(Number);
  return new Date(Date.UTC(y, m - 1, d, h, min) - VN);
};
const dateOnly = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

// ─── THÀNH VIÊN ───────────────────────────────────────────────────────────────
// Tìm theo email. Phúc chưa có tài khoản: tạo ở trạng thái CHƯA DUYỆT với mật
// khẩu ngẫu nhiên — admin sửa email thật, đặt mật khẩu rồi duyệt sau.
type Person = 'Hùng' | 'Bảo' | 'Kiệt' | 'Trượng' | 'Phúc';
const PEOPLE: Record<Person, { email: string; name: string; create?: boolean }> = {
  'Hùng':   { email: 'hugmin04@gmail.com',        name: 'Nguyễn Minh Hùng' },
  'Bảo':    { email: 'baole0773620465@gmail.com', name: 'Bảo Lê' },
  'Kiệt':   { email: 'tuankiet1775@gmail.com',    name: 'Nguyễn Văn Tuấn Kiệt' },
  'Trượng': { email: 'plhtruong932005@gmail.com', name: 'Trượng Hoàng' },
  'Phúc':   { email: 'dangphuc090804@gmail.com',  name: 'Nguyễn Đăng Phúc', create: true },
};
const PERSON_NAMES = Object.keys(PEOPLE) as Person[];

// ─── KÊNH (sheet "Trang quản trị") ────────────────────────────────────────────
// Mục A "Giải Pháp Ánh Sáng Nhân Sự" — KHÔNG phải trang con Tuyendunglighthuman
const FB_MAIN = 'Giải Pháp Nhân Sự Ánh Sáng - Light Human';
const FB_TV   = 'LightHuman TV';
const CH_LI   = 'Giải Pháp Nhân Sự Ánh Sáng (Light Human)';
const CH_YT   = 'Light Human (YouTube)';
// Kênh đã có: sửa link theo sheet (LinkedIn đang lưu nhầm link Meta Business Suite).
const CHANNEL_URLS: Record<string, string> = {
  [CH_LI]: 'https://www.linkedin.com/company/gi-i-ph-p-nh-n-s-nh-s-ng-light-human',
  [CH_YT]: 'https://www.youtube.com/@lighthuman7349',
};
const NEW_CHANNELS: Array<{ name: string; platform: Platform; url: string; handle?: string }> = [
  { name: 'Việc Làm – Tuyển Dụng – Internship TP.HCM (Light Human)',   platform: 'FACEBOOK', url: 'https://www.facebook.com/share/g/1d48AbRGAM' },
  { name: 'Việc Làm – Tuyển Dụng – Internship An Giang (Light Human)', platform: 'FACEBOOK', url: 'https://www.facebook.com/share/g/1EkzQ5cTMV/' },
  { name: 'Việc Làm – Tuyển Dụng – Internship Hà Nội (Light Human)',   platform: 'FACEBOOK', url: 'https://www.facebook.com/share/g/19yPe7adan/' },
  { name: 'Light Human (TikTok)', platform: 'TIKTOK', url: 'https://www.tiktok.com/@macatun.vn', handle: '@macatun.vn' },
  { name: 'Zalo công ty',         platform: 'ZALO',   url: 'https://zalo.me/1918819694290024083' },
];

// Các link quản trị -> bảng Trang quản trị. Email / số điện thoại công ty không nhập.
const TOOLS: Array<{ platform: string; name: string; login_url: string; page_url?: string; channel?: string; note?: string }> = [
  { platform: 'Meta', name: 'Business Suite — Giải pháp nhân sự Ánh Sáng – Light Human',
    login_url: 'https://business.facebook.com/latest/home?nav_ref=fb_web_pplus_settings_menu&mio=0&asset_id=136675997824393',
    note: 'Trang thống kê: https://business.facebook.com/latest/insights/overview/?asset_id=136675997824393' },
  { platform: 'Meta', name: 'Business Suite — Tuyển dụng Nhân sự – Giới thiệu việc làm TP.HCM – LightHuman',
    login_url: 'https://business.facebook.com/latest/home?page_id=546089168874880&asset_id=546089168874880' },
  { platform: 'Meta', name: 'Business Suite — Light Human TV',
    login_url: 'https://business.facebook.com/latest/home?page_id=100460245271578&asset_id=100460245271578',
    page_url: 'https://www.facebook.com/Lighthumantv', channel: FB_TV },
  { platform: 'LinkedIn', name: 'Quản trị trang LinkedIn công ty',
    login_url: 'https://www.linkedin.com/company/74082915/admin/dashboard/',
    page_url: CHANNEL_URLS[CH_LI], channel: CH_LI },
  { platform: 'YouTube', name: 'YouTube Studio – Light Human',
    login_url: 'https://studio.youtube.com/channel/UCNnvKyLnHwSlPQCpOjgyH5w',
    page_url: CHANNEL_URLS[CH_YT], channel: CH_YT },
];

// ─── SHEET "Plan Kế Hoạch" ────────────────────────────────────────────────────
// Kế hoạch có nhiều người phụ trách: người đầu là owner, cả cụm ghi vào Mục tiêu.
const CAMPAIGNS: Array<{ code: string; name: string; category: string; channels_note: string; objective: string; start: string; end: string; owner: Person; team?: string; status: CampaignStatus }> = [
  { code: 'KH-T12-01', name: 'Livestream tháng 12 (2 buổi)', category: 'Livestream', channels_note: 'TikTok, Facebook',
    objective: '2 buổi livestream (thể thao hoặc đi triển lãm); buổi 2 có thể là trò chuyện về nhân sự; cả 5 thành viên tham gia',
    start: '10/12/2026', end: '12/12/2026', owner: 'Hùng', status: 'PLANNED' },
  { code: 'KH-T12-02', name: 'Hệ thống Namecard điện tử & Namecard thật', category: 'Công cụ nội bộ', channels_note: 'Nội bộ',
    objective: 'Hoàn thành và đưa vào sử dụng namecard điện tử; đặt in namecard thật',
    start: '01/12/2026', end: '31/12/2026', owner: 'Hùng', team: 'Hùng, Bảo', status: 'ACTIVE' },
  { code: 'KH-T12-03', name: 'Chiến dịch Feedback CV miễn phí cùng Light Human', category: 'Thu hút CV / Employer branding', channels_note: 'Facebook, Instagram, Threads, LinkedIn',
    objective: 'Khởi động 01/12; mở form Thứ Ba & Thứ Năm hàng tuần; đánh giá hiệu quả & tiến độ ngày 15/12; mục tiêu trả feedback đúng hạn 100%',
    start: '01/12/2026', end: '24/01/2027', owner: 'Kiệt', team: 'Kiệt (điều phối), Hùng, Bảo', status: 'ACTIVE' },
  { code: 'KH-T12-04', name: 'Flash Sale (nếu được chốt)', category: 'Khuyến mãi / Tuyển dụng', channels_note: '—',
    objective: 'Trao đổi với BD/Tuyển dụng trước 02/12; nếu chốt thì triển khai đến hết 12/12',
    start: '02/12/2026', end: '12/12/2026', owner: 'Kiệt', status: 'PENDING_REVIEW' },
  { code: 'KH-T12-05', name: 'Nội dung ngày lễ, kỷ niệm tháng 12', category: 'Content & Branding', channels_note: 'Facebook, Instagram, Threads, LinkedIn',
    objective: '4 bài: 19/12 Ngày Toàn quốc kháng chiến, 22/12 Ngày thành lập QĐND Việt Nam, 25/12 Giáng sinh, bài cuối năm 31/12',
    start: '19/12/2026', end: '31/12/2026', owner: 'Kiệt', status: 'PLANNED' },
  { code: 'KH-T12-06', name: 'Hoàn thiện Website LightHuman & Web Job LightHuman', category: 'Website / Sản phẩm', channels_note: 'Nội bộ',
    objective: 'Tiếp tục hoàn thiện các hạng mục dở dang',
    start: '01/12/2026', end: '31/12/2026', owner: 'Bảo', team: 'Bảo, Hùng', status: 'ACTIVE' },
  { code: 'KH-T12-07', name: 'Hệ thống quản trị nội bộ cho team MKT', category: 'Công cụ nội bộ', channels_note: 'Nội bộ',
    objective: 'Hoàn thiện và đưa vào sử dụng ổn định cho team Marketing',
    start: '01/12/2026', end: '31/12/2026', owner: 'Bảo', team: 'Bảo, Hùng', status: 'ACTIVE' },
  { code: 'KH-T12-08', name: 'Marketing Offline & Quảng bá thương hiệu (Triển lãm / Hội nghị B2B, Host livestream, Profile & POSM)',
    category: 'Marketing Offline / Brand', channels_note: 'Offline (triển lãm, hội nghị B2B); Livestream',
    objective: 'Triển lãm/Hội nghị B2B: lập danh sách sự kiện, đăng ký và trực tiếp tham gia/kết nối hằng tháng; thu thập data doanh nghiệp chất lượng hằng tuần, phân loại và chuyển team theo dõi; booth (dự kiến) đảm bảo 100% sự kiện đúng tiến độ. Livestream chủ đề nhân sự hằng tuần (giữ chân người xem, tương tác). Profile & POSM hoàn thành đúng hạn.',
    start: '01/12/2026', end: '31/12/2026', owner: 'Phúc', team: 'Phúc (quản lý: Hùng; duyệt: sếp Minh)', status: 'PLANNED' },
];
const CAMPAIGN_STATUS_LABEL: Record<string, CampaignStatus> = {
  'Chưa bắt đầu': 'PLANNED', 'Đang triển khai': 'ACTIVE', 'Chưa chốt': 'PENDING_REVIEW',
};
void CAMPAIGN_STATUS_LABEL; // ghi lại cách map trạng thái trên sheet

// ─── SHEET "Việc theo tuần" ───────────────────────────────────────────────────
// [Nhiệm vụ, Tên, Ngày, Trạng thái, Ghi chú]. Bỏ qua các dòng tiêu đề tuần
// ("Tuần 2 ( 07/12 - 11/12 )"...). Tuần suy ra từ ngày nên không lưu riêng.
// Đã sửa trên sheet: ghi chú "8" (dòng Insight 16/12) là số lạc -> bỏ.
const TASKS: Array<[string, Person, string, string, string?]> = [
  // Tuần 1
  ['Đăng bài khởi động Feedback CV trên Facebook và LinkedIn', 'Kiệt', '01/12/2026', 'Xong'],
  ['Đăng video BOM BIẾT TUỐT lên Facebook (dự kiến)', 'Kiệt', '01/12/2026', 'Xong'],
  ['Đăng bài Insight trên Facebook và LinkedIn', 'Kiệt', '02/12/2026', 'Xong'],
  ['Đăng bài Insight trên Facebook và LinkedIn', 'Kiệt', '04/12/2026', 'Xong'],
  ['Triển khai Feedback CV', 'Kiệt', '03/12/2026', 'Xong', 'Phối hợp với Hùng'],
  ['Trao đổi với BD/Tuyển dụng về Flash Sale (cần chốt trước ngày này)', 'Kiệt', '02/12/2026', 'Xong', 'Triển khai sau khi chốt — dự kiến chạy 10–12/12'],
  ['Hoàn thành namecard team', 'Hùng', '01/12/2026', 'Xong'],
  ['Hoàn thiện thông tin name card cho phía công ty', 'Hùng', '07/12/2026', 'Xong'],
  ['Tiếp tục hoàn thiện Website LightHuman và Website Job LightHuman', 'Hùng', '06/12/2026', 'Xong'],
  ['Cấp quyền truy cập cho phía tuyển dụng truy cập tools CV', 'Bảo', '01/12/2026', 'Xong'],
  ['Kiểm thử hệ thống tools CV', 'Bảo', '07/12/2026', 'Xong'],
  ['Đăng bài tuyển dụng thực tập sinh', 'Kiệt', '07/12/2026', 'Xong'],
  ['Gửi 600 data mail', 'Hùng', '03/12/2026', 'Xong'],
  ['Xây dựng hệ thống tích hợp Video AI hỗ trợ phía Kẹc', 'Bảo', '07/12/2026', 'Xong'],
  ['Sản xuất 10 đi video AI và 5 video khác', 'Trượng', '06/12/2026', 'Xong'],
  ['set lịch đăng bài cho các video trên 2 nên tảng ytb và fb', 'Trượng', '06/12/2026', 'Xong'],
  ['theo dõi số liệu trang mỗi tuần', 'Trượng', '06/12/2026', 'Xong'],
  ['Thiết kế bảng kế hoạch treo tường', 'Hùng', '06/12/2026', 'Xong'],
  ['Thu nhập chính sách ưu đãi cho dịp Flashsale', 'Hùng', '04/12/2026', 'Xong'],
  ['Chốt Kế hoạch tháng 12', 'Hùng', '01/12/2026', 'Xong'],
  ['Set đăng bài LinkedIn Light Human', 'Kiệt', '01/12/2026', 'Xong'],
  ['Trao đổi với chị Trâm về chiến dịch Flash Sale', 'Kiệt', '01/12/2026', 'Xong'],
  ['Lập kế hoạch livestream', 'Kiệt', '02/12/2026', 'Xong'],
  ['Hoàn tất đầu việc form đăng ký Feedback CV', 'Kiệt', '02/12/2026', 'Xong'],
  ['Lên lịch bài đăng chiến dịch Feedback CV trên Page Tuyển dụng', 'Kiệt', '02/12/2026', 'Xong'],
  ['Gửi email xác nhận kế hoạch cho chị Trâm (Flash Sales)', 'Kiệt', '02/12/2026', 'Xong'],
  ['Đăng bài thông báo lịch Feedback CV', 'Kiệt', '02/12/2026', 'Xong'],
  ['Theo dõi phản hồi trong biểu mẫu đăng ký Feedback CV', 'Kiệt', '03/12/2026', 'Xong'],
  ['Xác nhận ứng viên đã gửi CV trong đợt đầu', 'Kiệt', '03/12/2026', 'Xong'],
  ['Chuyển CV cho chị Thùy', 'Kiệt', '03/12/2026', 'Xong'],
  ['Họp với chị Ngân về livestream', 'Kiệt', '03/12/2026', 'Xong'],
  ['Soạn bộ câu hỏi livestream cho chị Ngân', 'Kiệt', '04/12/2026', 'Xong'],
  ['Tạo content cho team cho chị Ngân', 'Kiệt', '04/12/2026', 'Xong'],
  // Tuần 2
  ['Check tiến độ và giao việc cho cả team', 'Hùng', '08/12/2026', 'Xong'],
  ['Điều chỉnh lại phần mềm đọc CV', 'Bảo', '07/12/2026', 'Xong'],
  ['Xây dựng trang landing page về profile công ty', 'Bảo', '08/12/2026', 'Xong'],
  ['Gửi Email Marketing', 'Bảo', '', 'Đang làm', 'Sheet chưa ghi ngày'],
  ['Đưa data lên hệ thống nội bộ', 'Bảo', '11/12/2026', 'Đang làm'],
  ['Xử lý về QR code ra bảng kế hoạch', 'Bảo', '11/12/2026', 'Đang làm'],
  ['Theo dõi và đánh giá hiệu suất tương tác trên các fanpage', 'Hùng', '11/12/2026', 'Xong'],
  ['Hoàn thiện bảng kế hoạch treo tường', 'Hùng', '11/12/2026', 'Xong'],
  ['Dự sự kiện trên trường với anh Minh', 'Hùng', '08/12/2026', 'Xong'],
  ['Khảo sát giá Mic (thu âm/livestream) trên thị trường', 'Hùng', '07/12/2026', 'Xong', 'Đề xuất với Công ty'],
  ['Gửi 600 data mail', 'Hùng', '07/12/2026', 'Xong', '300'],
  ['Thiết kế lại thêm trường thông tin data mail file kế hoạch', 'Hùng', '07/12/2026', 'Xong'],
  ['Gửi 600 data mail', 'Hùng', '08/12/2026', 'Đang làm'],
  ['Gửi 600 data mail', 'Hùng', '09/12/2026', 'Đang làm'],
  ['Gửi 600 data mail', 'Hùng', '10/12/2026', 'Đang làm'],
  ['Gửi 600 data mail', 'Hùng', '11/12/2026', 'Đang làm'],
  ['Chỉnh sửa profile công ty', 'Hùng', '11/12/2026', 'Chưa làm'],
  ['Support Bảo về Website LightHuman và Website Job LightHuman', 'Hùng', '11/12/2026', 'Chưa làm'],
  ['Theo dõi buổi livestream và support', 'Hùng', '11/12/2026', 'Chưa làm'],
  ['Báo cáo và điền số liệu các trang MXH', 'Hùng', '07/12/2026', 'Xong'],
  ['Host livestream trò chuyện về nhân sự', 'Phúc', '11/12/2026', 'Chưa làm', 'Buổi livestream gồm chị Ngân và team MKT'],
  ['Đi triển lãm IBTE quận 7', 'Phúc', '10/12/2026', 'Chưa làm', 'Đi cùng team MKT'],
  ['Hoàn tất Profile công ty', 'Phúc', '09/12/2026', 'Đang làm', 'Phối hợp với Bảo hoàn thiện profile'],
  ['Chuẩn bị profile, namecard, hợp đồng mẫu để đi triển lãm', 'Phúc', '09/12/2026', 'Xong', 'Liên hệ chị Duyên'],
  ['Gửi lịch trình đi sự kiện', 'Phúc', '07/12/2026', 'Xong'],
  ['Làm báo cáo về triển lãm đã đi', 'Phúc', '11/12/2026', 'Chưa làm'],
  ['Đăng bài tuyển thực tập sinh trên Fanpage B và LinkedIn', 'Kiệt', '07/12/2026', 'Xong'],
  ['Tạo 3 Sheet theo dõi bài đăng', 'Kiệt', '07/12/2026', 'Xong', 'Mỗi chiến dịch một Sheet: chị Thùy, chị Ngân và Flash Sales'],
  ['Làm content và poster cho Flash Sales', 'Kiệt', '07/12/2026', 'Chưa làm'],
  ['Gửi email', 'Kiệt', '07/12/2026', 'Xong', 'Hằng ngày từ thứ Hai 07/12 đến thứ Sáu 11/12'],
  ['Triển khai đăng nhóm cho chị Thùy', 'Kiệt', '07/12/2026', 'Chưa làm', '07–11/12, cập nhật link và trạng thái vào Sheet chị Thùy'],
  ['Triển khai đăng nhóm cho chị Ngân', 'Kiệt', '07/12/2026', 'Chưa làm', '07–10/12, cập nhật link và trạng thái vào Sheet chị Ngân'],
  ['Triển khai đăng nhóm Flash Sales cho team BD', 'Kiệt', '07/12/2026', 'Chưa làm', '07–11/12, cập nhật link và trạng thái vào Sheet Flash Sales'],
  ['Đăng video BOM BIẾT TUỐT trên Fanpage B', 'Kiệt', '08/12/2026', 'Chưa làm'],
  ['Đăng bài góc nhìn nghề nghiệp trên LinkedIn', 'Kiệt', '08/12/2026', 'Chưa làm'],
  ['Đăng bài mồi và mở form Feedback CV trên Fanpage C', 'Kiệt', '08/12/2026', 'Chưa làm', 'Thứ Ba 08/12 và thứ Năm 10/12, mở form lúc 10h00 cả hai ngày'],
  ['Chia sẻ bài Feedback CV vào các hội nhóm', 'Kiệt', '08/12/2026', 'Chưa làm', 'Thứ Ba 08/12 và thứ Năm 10/12'],
  ['Trả góp ý Feedback CV đợt 03/12', 'Kiệt', '08/12/2026', 'Chưa làm'],
  ['Đăng nội dung về sự kiện đi cùng anh Minh', 'Kiệt', '08/12/2026', 'Chưa làm'],
  ['Đăng bài mời livestream trên Fanpage B và LinkedIn', 'Kiệt', '09/12/2026', 'Chưa làm'],
  ['Chia sẻ bài Feedback CV vào các hội nhóm', 'Kiệt', '10/12/2026', 'Chưa làm'],
  ['Đi sự kiện với Phúc', 'Kiệt', '10/12/2026', 'Chưa làm'],
  ['Kiểm tra phòng và thiết bị livestream', 'Kiệt', '11/12/2026', 'Chưa làm', 'Hoàn thành trước 10h30'],
  ['Livestream trên Fanpage B', 'Kiệt', '11/12/2026', 'Chưa làm', '10h30'],
  ['Sản xuất 5 đi video AI và 3 video khác', 'Trượng', '11/12/2026', 'Đang làm'],
  ['Tham gia setup và chuẩn bị đạo cụ buổi livestream', 'Trượng', '11/12/2026', 'Đang làm'],
  ['Triển khai 3 video về sale dịch vụ và 1 video giới thiệu dịch vụ', 'Trượng', '11/12/2026', 'Đang làm'],
  ['Lên 30 kịch bản cho vlog đời sống hằng ngày', 'Trượng', '11/12/2026', 'Đang làm'],
  ['Set lịch đăng bài cho các video trên 2 nên tảng ytb, fb và theo dõi số liệu tuần', 'Trượng', '11/12/2026', 'Đang làm'],
  ['Đăng bài góc nhìn nghề nghiệp trên LinkedIn', 'Kiệt', '11/12/2026', 'Chưa làm'],
  ['Trả góp ý Feedback CV đợt 08/12', 'Kiệt', '11/12/2026', 'Chưa làm'],
  // Tuần 3
  ['Đăng video BOM BIẾT TUỐT (dự kiến)', 'Kiệt', '15/12/2026', 'Chưa làm'],
  ['Đăng video BOM BIẾT TUỐT (dự kiến)', 'Kiệt', '17/12/2026', 'Chưa làm'],
  ['Gửi 600 data mail', 'Hùng', '14/12/2026', 'Chưa làm'],
  ['Gửi 600 data mail', 'Hùng', '15/12/2026', 'Chưa làm'],
  ['Gửi 600 data mail', 'Hùng', '16/12/2026', 'Chưa làm'],
  ['Gửi 600 data mail', 'Hùng', '17/12/2026', 'Chưa làm'],
  ['Gửi 600 data mail', 'Hùng', '18/12/2026', 'Chưa làm'],
  ['Nghiên cứu content Noel cho công ty', 'Hùng', '18/12/2026', 'Chưa làm'],
  ['Đi sự kiện VDCA Conference 2026 – AI-First Vietnam', 'Phúc', '17/12/2026', 'Chưa làm', 'Đi với team Marketing'],
  ['Làm báo cáo về sự kiện VDCA', 'Phúc', '18/12/2026', 'Chưa làm'],
  ['Trả Feedback CV cho bài ngày 10/12', 'Kiệt', '15/12/2026', 'Chưa làm'],
  ['Đánh giá hiệu quả, tiến độ Feedback CV và cập nhật lịch nếu tiếp tục', 'Kiệt', '15/12/2026', 'Chưa làm'],
  ['Đăng bài Insight trên Facebook và LinkedIn', 'Kiệt', '16/12/2026', 'Chưa làm'],
  ['Đăng bài Insight trên Facebook và LinkedIn', 'Kiệt', '18/12/2026', 'Chưa làm'],
  ['Đổi ảnh đại diện Giáng sinh', 'Kiệt', '18/12/2026', 'Chưa làm'],
  ['Đăng bài Toàn quốc kháng chiến', 'Kiệt', '19/12/2026', 'Chưa làm', 'Việc cả tháng — phối hợp cùng Bảo, chưa có mốc ngày cụ thể'],
  // Tuần 4
  ['Đăng bài tuyển dụng thực tập sinh', 'Kiệt', '21/12/2026', 'Chưa làm', 'Việc cả tháng — phối hợp cùng Hùng, chưa có mốc ngày cụ thể'],
  ['Đăng video BOM BIẾT TUỐT (dự kiến)', 'Kiệt', '22/12/2026', 'Chưa làm', 'Việc cả tháng — phối hợp cùng Bảo, chưa có mốc ngày cụ thể'],
  ['Gửi 500 data mail', 'Hùng', '22/12/2026', 'Chưa làm'],
  ['Đăng video BOM BIẾT TUỐT (dự kiến)', 'Kiệt', '24/12/2026', 'Chưa làm', 'Việc cả tháng — phối hợp cùng Hùng, chưa có mốc ngày cụ thể'],
  ['Đăng bài Ngày thành lập Quân đội nhân dân Việt Nam', 'Kiệt', '22/12/2026', 'Chưa làm'],
  ['Đăng bài Insight trên Facebook và LinkedIn', 'Kiệt', '23/12/2026', 'Chưa làm'],
  ['Đăng bài chúc mừng Giáng sinh', 'Kiệt', '25/12/2026', 'Chưa làm'],
  ['Đăng bài tuyển dụng thực tập sinh', 'Kiệt', '28/12/2026', 'Chưa làm'],
  ['Đăng video BOM BIẾT TUỐT (dự kiến)', 'Kiệt', '29/12/2026', 'Chưa làm'],
  ['Đăng video BOM BIẾT TUỐT (dự kiến)', 'Kiệt', '31/12/2026', 'Chưa làm'],
  ['Đăng bài Insight trên Facebook và LinkedIn', 'Kiệt', '30/12/2026', 'Chưa làm'],
];

const TASK_STATUS: Record<string, TaskStatus> = {
  'Xong': 'DONE', 'Đang làm': 'IN_PROGRESS', 'Chưa làm': 'TODO', 'Chờ duyệt': 'REVIEW', 'Hủy': 'CANCELLED',
};

/** Loại việc suy từ tên việc — chỉ để lọc trên web, sửa tay được. */
const taskType = (title: string): TaskType => {
  if (/^(đăng|set đăng|set lịch|lên lịch bài|chia sẻ bài|livestream trên|đổi ảnh)/i.test(title)) return 'PUBLISHING';
  if (/báo cáo|số liệu|đánh giá/i.test(title)) return 'REPORTING';
  if (/kịch bản|content|soạn/i.test(title)) return 'CONTENT';
  if (/video/i.test(title)) return 'EDITING';
  if (/thiết kế|poster|namecard|name card/i.test(title)) return 'DESIGN';
  return 'OTHER';
};

/** Gắn việc vào kế hoạch tháng theo từ khoá trong tên việc. */
const taskCampaign = (title: string, person: Person): string | null => {
  if (/feedback cv/i.test(title)) return 'KH-T12-03';
  if (/flash ?sales?/i.test(title)) return 'KH-T12-04';
  if (/livestream/i.test(title)) return person === 'Phúc' ? 'KH-T12-08' : 'KH-T12-01';
  if (/giáng sinh|toàn quốc kháng chiến|quân đội nhân dân/i.test(title)) return 'KH-T12-05';
  if (/website/i.test(title)) return 'KH-T12-06';
  if (/hệ thống nội bộ/i.test(title)) return 'KH-T12-07';
  if (/namecard|name card/i.test(title)) return 'KH-T12-02';
  if (person === 'Phúc') return 'KH-T12-08'; // toàn bộ việc của Phúc thuộc Marketing Offline
  return null;
};

/** "Phối hợp với Hùng" / "phối hợp cùng Bảo" -> người phối hợp. */
const collaboratorsOf = (note: string | undefined, owner: Person): Person[] => {
  const m = note && /phối hợp (?:với|cùng) ([^\s,]+)/i.exec(note);
  const who = m?.[1] as Person | undefined;
  return who && PERSON_NAMES.includes(who) && who !== owner ? [who] : [];
};

// ─── SHEET "DANH SÁCH TRIỂN LÃM" -> gắn vào việc của Phúc ─────────────────────
const EVENTS: Array<{ task: string; location: string; description: string }> = [
  { task: 'Đi triển lãm IBTE quận 7', location: 'SECC quận 7 - 799 Nguyễn Văn Linh',
    description: [
      'IBTE HCMC 2026 — Triển lãm sản phẩm & đồ chơi trẻ em (Chaoyu Expo).',
      'Ngành: sản phẩm đồ chơi mẹ & bé, văn phòng, thiết bị trường học.',
      'Ngày diễn ra: 11/12/2026 · Phí: Free · Đã đăng ký · Mục tiêu: 30 doanh nghiệp.',
      'Đăng ký: https://ibte-vn.com/pages/visitor-registration-ibte-vn',
      'Trang phục lịch sự, áo sơ mi sơ vin gọn gàng.',
    ].join('\n') },
  { task: 'Đi sự kiện VDCA Conference 2026 – AI-First Vietnam', location: 'Liberty Citypoint, 59–61 Pasteur, TP.HCM',
    description: [
      'VDCA Conference 2026 – AI-First Vietnam.',
      'Chủ đề: AI Marketing, Thương mại điện tử, retail media, Digital finance.',
      'Ngày diễn ra: 17/12/2026 · Phí: Free · Đã đăng ký.',
      'Đăng ký: https://svdca.org.vn/vdca-conference-2026/',
      'Trang phục lịch sự, áo sơ mi sơ vin gọn gàng.',
    ].join('\n') },
];

// ─── SHEET "Số liệu tuần" ─────────────────────────────────────────────────────
// Sheet chỉ có TỔNG THEO TUẦN, bảng channel_metrics lưu theo ngày: mỗi tuần ghi
// MỘT dòng vào ngày cuối tuần kèm ghi chú, nên tổng tháng vẫn đúng. Hiện mới có
// Tuần 1; các tuần sau điền vào mảng (null = chưa có số) rồi chạy lại --apply.
const hms = (h: number, m: number, s: number) => h * 3600 + m * 60 + s;
type MetricRow = Omit<Prisma.ChannelMetricUncheckedCreateInput, 'channel_id' | 'date' | 'note'>;
const WEEKS = [
  { day: 7,  label: 'Tổng tuần 1 (01/12–07/12)' },
  { day: 14, label: 'Tổng tuần 2 (08/12–14/12)' },
  { day: 21, label: 'Tổng tuần 3 (15/12–21/12)' },
  { day: 31, label: 'Tổng tuần 4 (22/12–31/12)' },
];
const METRICS: Record<string, Array<MetricRow | null>> = {
  // A. Facebook Fanpage — Giải Pháp Ánh Sáng Nhân Sự Light Human (cùng cách map với T11)
  [FB_MAIN]: [
    { views: 3599, views_organic: 3599, views_paid: 0, viewers: 854, views_3s: 68, engagement: 47, watch_time_seconds: hms(0, 25, 1),
      extra: { views_3s_followers: 42, views_3s_non_followers: 26, engagement_followers: 33, engagement_non_followers: 14,
        watch_time_followers_seconds: hms(0, 18, 16), watch_time_non_followers_seconds: hms(0, 6, 45) } },
    null, null, null,
  ],
  // B. Facebook Fanpage — Light Human TV
  [FB_TV]: [
    { views: 1004, views_organic: 1004, views_paid: 0, viewers: 661, views_3s: 173, engagement: 19, watch_time_seconds: hms(1, 0, 0),
      extra: { views_3s_organic: 173, views_3s_paid: 0, engagement_followers: 17, engagement_non_followers: 2,
        watch_time_followers_seconds: hms(0, 36, 9), watch_time_non_followers_seconds: hms(0, 24, 34) } },
    null, null, null,
  ],
  // C. LinkedIn. Như sheet: lượt xem = Impressions, tương tác = Reactions + Comments + Reposts.
  // Phần "(tăng/giảm x%)" trên sheet là so với kỳ trước -> để ở extra.
  [CH_LI]: [
    { views: 1246, impressions: 1246, likes: 30, comments: 0, shares: 1, engagement: 31, page_views: 411, unique_visitors: 179, clicks: 0,
      followers: 2342, searches: 539,
      extra: { new_followers_30d: 56, change_vs_prev: { impressions: '+29.7%', reactions: '+30.4%', page_views: '-34.1%',
        unique_visitors: '-37.2%', new_followers_30d: '-50.4%', searches: '+39.6%' } } },
    null, null, null,
  ],
  // D. YouTube. Sheet mục E cộng "Lượt xem có tương tác" (50) vào tổng tương tác.
  [CH_YT]: [
    { views: 75, engagement: 50, likes: 4, new_followers: 0, watch_time_seconds: Math.round(1.41 * 3600),
      extra: { engaged_views: 50 } },
    null, null, null,
  ],
};

// ══════════════════════════════════════════════════════════════════════════════
class DryRun extends Error {}

async function runImport() {
  const stats: Record<string, { created: number; existed: number; updated?: number }> = {};
  const bump = (k: string, kind: 'created' | 'existed' | 'updated') => {
    stats[k] ??= { created: 0, existed: 0 };
    stats[k][kind] = (stats[k][kind] ?? 0) + 1;
  };

  const newUserHashes = new Map<string, string>();
  for (const p of Object.values(PEOPLE)) {
    if (p.create) newUserHashes.set(p.email, await bcrypt.hash(randomBytes(32).toString('hex'), 12));
  }

  await prisma.$transaction(async (tx) => {
    // 1. Thành viên
    const uid = new Map<Person, number>();
    for (const key of PERSON_NAMES) {
      const p = PEOPLE[key];
      const found = await tx.user.findUnique({ where: { email: p.email }, select: { id: true } });
      if (!found && !p.create) throw new Error(`Không tìm thấy tài khoản ${key} (${p.email}).`);
      const u = found ?? await tx.user.create({
        data: { email: p.email, name: p.name, password: newUserHashes.get(p.email)!, role: 'user', approved: false },
        select: { id: true },
      });
      uid.set(key, u.id);
      bump('Tài khoản', found ? 'existed' : 'created');
    }
    const U = (k: Person) => uid.get(k)!;

    // 2. Kênh
    const cid = new Map<string, number>();
    for (const name of [FB_MAIN, FB_TV, CH_LI, CH_YT]) {
      const c = await tx.channel.findFirst({ where: { name }, select: { id: true, url: true } });
      if (!c) throw new Error(`Không tìm thấy kênh "${name}".`);
      cid.set(name, c.id);
      const url = CHANNEL_URLS[name];
      if (url && c.url !== url) { await tx.channel.update({ where: { id: c.id }, data: { url } }); bump('Kênh', 'updated'); }
      else bump('Kênh', 'existed');
    }
    for (const ch of NEW_CHANNELS) {
      const found = await tx.channel.findFirst({ where: { name: ch.name, platform: ch.platform }, select: { id: true } });
      const c = found ?? await tx.channel.create({ data: { ...ch, handle: ch.handle ?? null }, select: { id: true } });
      cid.set(ch.name, c.id);
      bump('Kênh', found ? 'existed' : 'created');
    }
    const C = (k: string) => cid.get(k)!;

    // 3. Kế hoạch (theo mã; chạy lại thì cập nhật theo sheet)
    const campId = new Map<string, number>();
    for (const c of CAMPAIGNS) {
      const found = await tx.campaign.findUnique({ where: { code: c.code }, select: { id: true } });
      const data = {
        name: c.name, category: c.category, channels_note: c.channels_note,
        objective: c.team ? `${c.objective}\nPhụ trách: ${c.team}` : c.objective,
        start_date: vnDate(c.start), end_date: vnDate(c.end),
        status: c.status, owner_id: U(c.owner),
      };
      const row = found
        ? await tx.campaign.update({ where: { id: found.id }, data, select: { id: true } })
        : await tx.campaign.create({ data: { code: c.code, ...data }, select: { id: true } });
      campId.set(c.code, row.id);
      bump('Kế hoạch', found ? 'updated' : 'created');
    }

    // 4. Việc. Hạn = 23:59 giờ VN của ngày trên sheet (hết ngày mới tính trễ).
    for (const [title, person, day, st, note] of TASKS) {
      const status = TASK_STATUS[st];
      if (!status) throw new Error(`Trạng thái việc lạ: ${st}`);
      const due = day ? vnDate(day, 23, 59) : null;
      const where = { title, owner_id: U(person), due_at: due };
      const found = await tx.task.findFirst({ where, select: { id: true } });
      if (found) { bump('Việc', 'existed'); continue; }
      const event = EVENTS.find((e) => e.task === title);
      const code = taskCampaign(title, person);
      const collab = collaboratorsOf(note, person);
      await tx.task.create({
        data: {
          ...where, status, all_day: true, type: taskType(title),
          note: note ?? null,
          location: event?.location ?? null,
          description: event?.description ?? null,
          campaign_id: code ? campId.get(code)! : null,
          // Sheet không ghi ngày hoàn thành thật -> lấy theo hạn
          completed_at: status === 'DONE' ? due : null,
          collaborators: collab.length ? { create: collab.map((n) => ({ user_id: U(n) })) } : undefined,
        },
      });
      bump('Việc', 'created');
    }

    // 5. Số liệu kênh (mỗi kênh mỗi ngày một dòng -> ghi đè theo sheet)
    for (const [channel, rows] of Object.entries(METRICS)) {
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        if (!row) continue;
        const date = dateOnly(2026, 12, WEEKS[i].day);
        const key = { channel_id_date: { channel_id: C(channel), date } };
        const data = { ...row, note: `${WEEKS[i].label} — nhập từ sheet Số liệu tuần T12` };
        const found = await tx.channelMetric.findUnique({ where: key, select: { id: true } });
        await tx.channelMetric.upsert({ where: key, create: { channel_id: C(channel), date, ...data }, update: data });
        bump('Số liệu kênh', found ? 'updated' : 'created');
      }
    }

    // 6. Trang quản trị
    for (let i = 0; i < TOOLS.length; i += 1) {
      const t = TOOLS[i];
      const found = await tx.adminTool.findFirst({ where: { name: t.name }, select: { id: true } });
      if (!found) {
        await tx.adminTool.create({
          data: {
            platform: t.platform, name: t.name, login_url: t.login_url, page_url: t.page_url ?? null,
            note: t.note ?? null, channel_id: t.channel ? C(t.channel) : null, sort_order: i + 1,
          },
        });
      }
      bump('Trang quản trị', found ? 'existed' : 'created');
    }

    console.table(stats);
    if (!apply) throw new DryRun();
  }, { timeout: 300_000, maxWait: 30_000 });
}

// ─── ĐỐI CHIẾU DB VỚI SHEET ───────────────────────────────────────────────────
async function runVerify() {
  const checks: Array<{ 'Hạng mục': string; Sheet: string | number; Database: string | number; Khớp: string }> = [];
  const check = (name: string, sheet: string | number, db: string | number) =>
    checks.push({ 'Hạng mục': name, Sheet: sheet, Database: db, Khớp: String(sheet) === String(db) ? 'OK' : 'LỆCH' });

  const users = await prisma.user.findMany({ where: { email: { in: Object.values(PEOPLE).map((p) => p.email) } }, select: { id: true, email: true } });
  const idOf = (k: Person) => users.find((u) => u.email === PEOPLE[k].email)?.id ?? -1;

  // Việc tháng 12 (+ việc không có hạn trong danh sách sheet)
  const start = vnDate('01/12/2026'), end = vnDate('01/01/2027');
  const ownerIds = PERSON_NAMES.map(idOf);
  const taskWhere: Prisma.TaskWhereInput = {
    owner_id: { in: ownerIds },
    OR: [{ due_at: { gte: start, lt: end } }, { due_at: null, title: { in: TASKS.filter((t) => !t[2]).map((t) => t[0]) } }],
  };
  check('Việc — tổng số dòng', TASKS.length, await prisma.task.count({ where: taskWhere }));
  for (const person of PERSON_NAMES) {
    check(`Việc — ${person} — tổng`, TASKS.filter((t) => t[1] === person).length,
      await prisma.task.count({ where: { ...taskWhere, owner_id: idOf(person) } }));
    for (const [label, status] of Object.entries(TASK_STATUS)) {
      const expected = TASKS.filter((t) => t[1] === person && t[3] === label).length;
      const actual = await prisma.task.count({ where: { ...taskWhere, owner_id: idOf(person), status } });
      if (expected || actual) check(`Việc — ${person} — ${label}`, expected, actual);
    }
  }

  // Kế hoạch
  check('Kế hoạch — số mã KH-T12', CAMPAIGNS.length, await prisma.campaign.count({ where: { code: { startsWith: 'KH-T12-' } } }));

  // Số liệu: tổng T12 theo cột "Tổng T12" / mục E của sheet
  const range = { gte: dateOnly(2026, 12, 1), lt: dateOnly(2027, 1, 1) };
  const channels = await prisma.channel.findMany({ where: { name: { in: Object.keys(METRICS) } }, select: { id: true, name: true } });
  const agg = await prisma.channelMetric.aggregate({
    where: { channel_id: { in: channels.map((c) => c.id) }, date: range },
    _sum: { views: true, engagement: true },
  });
  check('Số liệu — Tổng lượt xem T12 (mục E)', 5924, Number(agg._sum.views ?? 0));
  check('Số liệu — Tổng tương tác T12 (mục E)', 147, Number(agg._sum.engagement ?? 0));

  // Kênh & trang quản trị
  check('Kênh mới', NEW_CHANNELS.length, await prisma.channel.count({ where: { name: { in: NEW_CHANNELS.map((c) => c.name) } } }));
  check('Trang quản trị', TOOLS.length, await prisma.adminTool.count({ where: { name: { in: TOOLS.map((t) => t.name) } } }));

  console.table(checks);
  const bad = checks.filter((c) => c.Khớp !== 'OK').length;
  console.log(bad ? `Có ${bad} mục LỆCH.` : 'Tất cả khớp với sheet.');
}

(async () => {
  try {
    if (verify) await runVerify();
    else {
      try {
        await runImport();
        console.log('Đã ghi vào database.');
      } catch (err) {
        if (err instanceof DryRun) console.log('CHẠY THỬ — chưa ghi gì. Thêm --apply để ghi thật.');
        else throw err;
      }
    }
  } finally {
    await prisma.$disconnect();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
