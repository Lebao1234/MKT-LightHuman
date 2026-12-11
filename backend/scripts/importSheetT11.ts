/**
 * Nhập dữ liệu Google Sheet "KẾ HOẠCH MARKETING THÁNG 11/2026" vào PostgreSQL.
 * Dữ liệu được chép cứng trong file này (đọc từ sheet ngày 28/11/2026).
 *
 *   npx ts-node --transpile-only scripts/importSheetT11.ts            # chạy thử, không ghi
 *   npx ts-node --transpile-only scripts/importSheetT11.ts --apply    # ghi thật
 *   npx ts-node --transpile-only scripts/importSheetT11.ts --verify   # đối chiếu DB với sheet
 *
 * Chạy lại nhiều lần không sinh bản sao: mỗi phần đều kiểm tra dòng đã có.
 * Không nhập: Data Mail, Mail đã gửi (chưa đưa vào hệ thống) và 3 sheet tự tính.
 */
import path from 'path';
import { randomBytes } from 'crypto';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import type {
  AdminToolStatus, AssigneeRole, CampaignStatus, CheckFrequency, KpiSource,
  Platform, PostStatus, PostType, Prisma, TaskStatus,
} from '@prisma/client';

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
const MONTH = dateOnly(2026, 11, 1);

// ─── THÀNH VIÊN ───────────────────────────────────────────────────────────────
// Hùng, Bảo đã có tài khoản. Kiệt, Trượng, Minh được tạo ở trạng thái CHƯA DUYỆT
// với mật khẩu ngẫu nhiên: admin sửa email, đặt mật khẩu rồi duyệt sau.
type Person = 'Hùng' | 'Bảo' | 'Kiệt' | 'Trượng' | 'Minh';
const EXISTING: Record<string, string> = { 'Hùng': 'Nguyễn Minh Hùng', 'Bảo': 'Bảo Lê' };
const PENDING: Array<{ key: Person; name: string; email: string }> = [
  { key: 'Kiệt',   name: 'Nguyễn Văn Tuấn Kiệt', email: 'tuankiet1775@gmail.com' },
  { key: 'Trượng', name: 'Trượng', email: 'truong@lighthuman.vn' },
  { key: 'Minh',   name: 'Minh',   email: 'minh@lighthuman.vn' },
];

// ─── KÊNH ─────────────────────────────────────────────────────────────────────
// Hai trang Facebook đã có. "Facebook" trên sheet: Video Reels -> LightHuman TV,
// còn lại -> Tuyendunglighthuman.
const FB_MAIN = 'Tuyendunglighthuman';
const FB_TV   = 'LightHuman TV';
const NEW_CHANNELS: Array<{ name: string; platform: Platform }> = [
  { name: 'Light Human (Threads)',   platform: 'THREADS' },
  { name: 'Light Human (Instagram)', platform: 'INSTAGRAM' },
  { name: 'Light Human (YouTube)',   platform: 'YOUTUBE' },
  { name: 'Giải Pháp Nhân Sự Ánh Sáng (Light Human)', platform: 'LINKEDIN' },
];
const CH_THREADS = NEW_CHANNELS[0].name, CH_IG = NEW_CHANNELS[1].name, CH_YT = NEW_CHANNELS[2].name, CH_LI = NEW_CHANNELS[3].name;

// ─── SHEET "Việc theo tuần" ───────────────────────────────────────────────────
// [Tuần, Nhiệm vụ, Tên, Ngày, Trạng thái, Ghi chú]
const TASKS: Array<[string, string, Person, string, string, string?]> = [
  ['Tuần 1', 'Họp team chốt kế hoạch & KPI tháng 11 (gồm thu thập KPI cá nhân từng người)', 'Hùng', '02/11/2026', 'Xong'],
  ['Tuần 1', 'Test tool AI video', 'Trượng', '06/11/2026', 'Xong'],
  ['Tuần 1', 'Lên content video', 'Trượng', '06/11/2026', 'Xong'],
  ['Tuần 1', 'Thiết kế hình ảnh, viết nội dung và lên lịch 02 bài đăng cho Fanpage Light Human.', 'Kiệt', '06/11/2026', 'Xong'],
  ['Tuần 1', 'Đào tạo AI viết content chuẩn SEO phục vụ Blog và tuyển dụng thực tập sinh.', 'Kiệt', '06/11/2026', 'Xong'],
  ['Tuần 1', 'Thống kê và tổng hợp dữ liệu Fanpage Light Human và LinkedIn.', 'Kiệt', '06/11/2026', 'Xong'],
  ['Tuần 1', 'Báo cáo & phân tích hiệu quả video/Fanpage #1', 'Hùng', '07/11/2026', 'Xong'],
  ['Tuần 1', 'Hệ thống quản trị nội bộ: lên kế hoạch dựng lại hệ thống theo dõi (có thể lấy từ dữ liệu BD hệ thống trước đó)', 'Bảo', '08/11/2026', 'Xong'],
  ['Tuần 2', 'Automation: xác định các tác vụ cần tự động hoá', 'Bảo', '08/11/2026', 'Xong'],
  ['Tuần 2', 'Đăng bài Linkedin', 'Kiệt', '09/11/2026', 'Xong'],
  ['Tuần 2', 'Họp report tuần (thứ Hai 09/11): kiểm tiến độ KPI, bài hoàn thành/hủy, chốt tuyến nội dung tuần tới', 'Hùng', '09/11/2026', 'Xong'],
  ['Tuần 2', 'Đăng bài Linkedin', 'Kiệt', '10/11/2026', 'Xong'],
  ['Tuần 2', 'Clone website LightHuman, bổ sung thêm tính năng', 'Bảo', '10/11/2026', 'Xong', 'Hoàn thành chức năng, chờ làm lại giao diện'],
  ['Tuần 2', 'Triển khai dự án fill CV cho chị Trâm', 'Bảo', '11/11/2026', 'Xong', 'Đang nghiên cứu bước đưa dự án lên nền tảng lưu trũ phù hợp'],
  ['Tuần 2', 'Đăng bài Linkedin', 'Kiệt', '12/11/2026', 'Xong', 'Đã set lịch'],
  ['Tuần 2', 'Thiết kế Website LH', 'Hùng', '12/11/2026', 'Xong'],
  ['Tuần 2', 'Đăng 6 clip lên facebook và youtube', 'Trượng', '13/11/2026', 'Xong', 'đã set lịch'],
  ['Tuần 2', 'Gửi 1000 mail JD', 'Kiệt', '13/11/2026', 'Xong'],
  ['Tuần 2', 'Đăng bài Linkedin', 'Kiệt', '13/11/2026', 'Xong', 'Đã set lịch'],
  ['Tuần 2', 'Website LightHuman: Thiết kế lại giao diện', 'Hùng', '13/11/2026', 'Xong'],
  ['Tuần 2', 'Website LightHuman: Thiết kế lại giao diện', 'Bảo', '13/11/2026', 'Xong', 'Đã xong giao diện, chờ feedback thêm'],
  ['Tuần 2', 'Nghiên cứu tool làm video hoạt hình 2d', 'Hùng', '13/11/2026', 'Xong'],
  ['Tuần 2', 'Báo cáo & phân tích hiệu quả video/Fanpage #2', 'Hùng', '13/11/2026', 'Xong'],
  ['Tuần 2', 'Hệ thống quản trị nội bộ: dựng hệ thống, nhập dữ liệu ban đầu, cho team dùng thử và đưa vào sử dụng', 'Bảo', '15/11/2026', 'Xong', 'Đã xong các tính năng cơ bản, chờ đánh giá để bổ sung (theo sheet Bảo cũ)'],
  ['Tuần 2', 'Automation: cài n8n trên VPS, kết nối Zalo OA', 'Bảo', '15/11/2026', 'Xong', 'n8n, VPS, Zalo OA đang ghi "Chưa có" — xem mục Cần hỗ trợ ở Tổng quan'],
  ['Tuần 2', 'Website Light Human: đánh giá hiện trạng', 'Bảo', '15/11/2026', 'Xong', 'Cần source code website hiện tại (nếu có)'],
  ['Tuần 3', 'Họp report tuần (thứ Hai 16/11): kiểm tiến độ KPI, bài hoàn thành/hủy, chốt tuyến nội dung tuần tới', 'Hùng', '16/11/2026', 'Xong'],
  ['Tuần 3', 'Automation: xây dựng & kiểm thử các luồng tự động', 'Bảo', '22/11/2026', 'Hủy'],
  ['Tuần 3', 'Automation: kết nối Zalo OA với Automation', 'Bảo', '16/11/2026', 'Hủy', 'Trên Zalo OA đang phải nghiên cứu lại cách lấy API key để kết nối, cần đánh giá lại về triển khai cũng như khởi tạo TK khác hỗ trợ thêm'],
  ['Tuần 3', 'Website Light Human: Khảo sát UX/UI', 'Bảo', '16/11/2026', 'Xong'],
  ['Tuần 3', 'Website Light Human: Thay đổi hình ảnh thực tế trên website', 'Bảo', '22/11/2026', 'Xong'],
  ['Tuần 3', 'Đánh giá và thiết kế sơ bộ giao diện JobLightHuman', 'Bảo', '22/11/2026', 'Xong'],
  ['Tuần 3', 'Hỗ trợ các phần kỹ thuật về quản trị page như Meta Business', 'Bảo', '22/11/2026', 'Xong'],
  ['Tuần 3', 'Website Light Human: Thiết kế lại website', 'Hùng', '22/11/2026', 'Xong'],
  ['Tuần 3', 'Website Light Human: Khảo sát UX/UI', 'Hùng', '22/11/2026', 'Xong'],
  ['Tuần 3', 'Website Light Human: Research tìm kiếm các tài liệu hình ảnh thực tế từ LH', 'Hùng', '22/11/2026', 'Xong'],
  ['Tuần 4', 'Đánh giá file kế hoạch Live Cv', 'Hùng', '22/11/2026', 'Hủy'],
  ['Tuần 3', 'Clone Website JobLightHuman', 'Hùng', '22/11/2026', 'Xong'],
  ['Tuần 3', 'Lên content ảnh  Insigjht / Ngày Lễ T2-T4-T6 (Facebook - Linkedin)', 'Kiệt', '27/11/2026', 'Xong', 'đã done thứ 2 ,hứ 6'],
  ['Tuần 4', 'Lên content ảnh Linkedin T3-', 'Kiệt', '20/11/2026', 'Xong', 'đã done thứ 3'],
  ['Tuần 3', 'Xây dựng AI tạo content', 'Kiệt', '22/11/2026', 'Xong'],
  ['Tuần 3', 'Thiết kế video T3-T5 đăng facebook', 'Kiệt', '22/11/2026', 'Xong'],
  ['Tuần 3', 'Sản xuất 10 đi video AI và 5 video khác', 'Trượng', '22/11/2026', 'Xong'],
  ['Tuần 3', 'set lịch đăng bài cho các video trên 2 nên tảng ytb và fb', 'Trượng', '22/11/2026', 'Xong'],
  ['Tuần 3', 'Báo cáo & phân tích hiệu quả video/Fanpage #3', 'Hùng', '22/11/2026', 'Xong'],
  ['Tuần 4', 'Họp report tuần (thứ Hai 23/11): kiểm tiến độ KPI, bài hoàn thành/hủy, chốt tuyến nội dung tuần tới', 'Hùng', '23/11/2026', 'Xong'],
  ['Tuần 4', 'Báo cáo & phân tích hiệu quả video/Fanpage #4', 'Hùng', '28/11/2026', 'Xong'],
  ['Tuần 4', 'Đánh giá file kế hoạch Live Cv', 'Hùng', '27/11/2026', 'Xong'],
  ['Tuần 4', 'Website Light Human:Tiến hành nghiên cứu về triển khai trang quản trị nội dung', 'Bảo', '17/11/2026', 'Xong'],
  ['Tuần 4', 'Workflow video: hỗ trợ nghiên cứu, đánh giá triển khai video AI', 'Bảo', '22/11/2026', 'Đang làm'],
  ['Tuần 4', 'Hệ thống quản trị nội bộ: thu thập phản hồi & điều chỉnh', 'Bảo', '27/11/2026', 'Chưa làm'],
  ['Tuần 4', 'Automation: tinh chỉnh + tài liệu hướng dẫn, sẵn sàng golive', 'Bảo', '27/11/2026', 'Chưa làm'],
  ['Tuần 4', 'Website Light Human: đề xuất phương án triển khai kèm thứ tự ưu tiên', 'Bảo', '27/11/2026', 'Chưa làm'],
  ['Tuần 4', 'Họp report tuần (thứ Hai 30/11): kiểm tiến độ KPI, bài hoàn thành/hủy, chốt tuyến nội dung tuần tới', 'Hùng', '27/11/2026', 'Chưa làm'],
  ['Tuần 4', 'Quay 2 video content tiktok', 'Hùng', '27/11/2026', 'Đang làm', 'Phối hợp: Kiệt, Trượng, Bảo'],
  ['Tuần 4', 'Chốt kế hoạch tháng 12 & quý tiếp theo', 'Hùng', '27/11/2026', 'Chưa làm', 'Phối hợp: Kiệt, Trượng, Bảo'],
  ['Tuần 4', 'Sản xuất 10 đi video AI và 5 video khác', 'Trượng', '27/11/2026', 'Đang làm'],
  ['Tuần 4', 'set lịch đăng bài cho các video trên 2 nên tảng ytb và fb', 'Trượng', '27/11/2026', 'Đang làm'],
  ['Cả tháng', 'Nghiên cứu / học Google Ads, Facebook Ads (+ SEO, GEO): chọn khóa học, học theo kế hoạch, ghi chú và áp dụng thử', 'Bảo', '27/11/2026', 'Chưa làm'],
  ['Cả tháng', 'Đăng bài marketing cho team: lập lịch hằng tuần, đăng, theo dõi tương tác & báo cáo', 'Bảo', '27/11/2026', 'Chưa làm'],
  ['Tuần 4', 'Lên content ảnh đăng Facebook Linkedin', 'Kiệt', '27/11/2026', 'Xong'],
  ['Tuần 4', 'Làm video BOM BIẾT TUỐT', 'Kiệt', '27/11/2026', 'Xong'],
  ['Tuần 4', 'Đăng 2 video tiktok đầu tiên', 'Kiệt', '27/11/2026', 'Xong'],
];
// Bỏ qua trên sheet: 3 dòng tiêu đề tuần ("Tuần 2 ( 09/11 - 13/11 )"...) và 2 dòng
// của Kiệt (09/11, 10/11 — Xong) không có nội dung ở cột Nhiệm vụ.

const TASK_STATUS: Record<string, TaskStatus> = {
  'Xong': 'DONE', 'Đang làm': 'IN_PROGRESS', 'Chưa làm': 'TODO', 'Chờ duyệt': 'REVIEW', 'Hủy': 'CANCELLED',
};

// ─── SHEET "Lịch đăng bài" ────────────────────────────────────────────────────
// [Ngày đăng, Loại, Kênh, Nội dung, Người làm, Hạn nộp duyệt, Trạng thái, Link bài, Ghi chú]
const FTI = 'Facebook, Threads, Instagram';
const FY  = 'Facebook, youtube';
const POSTS: Array<[string, string, string, string, Person, string, string, string, string]> = [
  ['03/11/2026', 'Video Reels', FTI, 'Về công ty / công việc', 'Trượng', '01/11/2026', 'Đã đăng', '', 'Kiệt đăng bài'],
  ['04/11/2026', 'Video Reels', FTI, 'Daily – không khí công ty', 'Trượng', '02/11/2026', 'Đã đăng', '', 'Kiệt đăng bài'],
  ['05/11/2026', 'Poster', FTI, 'Daily – không khí công ty', 'Kiệt', '03/11/2026', 'Chưa làm', '', ''],
  ['05/11/2026', 'JD', FTI, 'JD tuần 1 — vị trí theo bộ phận bàn giao', 'Kiệt', '03/11/2026', 'Chưa làm', '', 'Đăng khi có job'],
  ['12/11/2026', 'JD', FTI, 'JD tuần 2 — vị trí theo bộ phận bàn giao', 'Kiệt', '10/11/2026', 'Chưa làm', '', 'Đăng khi có job'],
  ['19/11/2026', 'JD', FTI, 'JD tuần 3 — vị trí theo bộ phận bàn giao', 'Kiệt', '17/11/2026', 'Chưa làm', '', 'Đăng khi có job'],
  ['26/11/2026', 'JD', FTI, 'JD tuần 4 — vị trí theo bộ phận bàn giao', 'Kiệt', '24/11/2026', 'Chưa làm', '', 'Đăng khi có job'],
  ['', 'Poster', FTI, 'Về công ty / công việc', 'Kiệt', '', 'Chưa làm', '', 'Chưa có ngày đăng'],
  ['09/11/2026', 'Video Reels', FY, 'Chuyện công sở', 'Trượng', '07/11/2026', 'Đã đăng', 'https://www.facebook.com/share/r/1E7cDjwbwm/', 'Trượng đăng bài'],
  ['10/11/2026', 'Video Reels', FY, 'Chuyện công sở', 'Trượng', '08/11/2026', 'Đã đăng', 'https://www.facebook.com/share/r/19u3g6YPUF/', 'Trượng đăng bài'],
  ['11/11/2026', 'Video Reels', FY, 'Chuyện công sở', 'Trượng', '09/11/2026', 'Đã đăng', 'https://www.facebook.com/share/r/19iS6V3NvZ/', 'Trượng đăng bài'],
  ['12/11/2026', 'Video Reels', FY, 'Chuyện công sở', 'Trượng', '', 'Đã đăng', 'https://www.facebook.com/share/r/1PsVLx8EZY/', 'Trượng đăng bài'],
  ['13/11/2026', 'Video Reels', FY, 'Chuyện công sở', 'Trượng', '', 'Đã đăng', 'https://www.facebook.com/share/r/1LDGmKShvh/', 'Trượng đăng bài'],
  ['14/11/2026', 'Video Reels', FY, 'Chuyện công sở', 'Trượng', '', 'Đã đăng', 'https://www.facebook.com/share/r/1BvHqHn62E/', 'Trượng đăng bài'],
  ['15/11/2026', 'Video Reels', FY, 'Chuyện công sở', 'Trượng', '', 'Đã đăng', 'https://www.facebook.com/share/r/1CaGAJfBSB/', 'Trượng đăng bài'],
  ['16/11/2026', 'Video Reels', FY, 'Chuyện công sở', 'Trượng', '', 'Đang làm', '', 'Trượng đăng bài'],
  ['09/11/2026', 'Poster', 'Facebook', 'Insight', 'Kiệt', '07/11/2026', 'Đã đăng', '', ''],
  ['09/11/2026', 'Poster', 'Linkedin', 'Tuyển dụng thực tập sinh', 'Kiệt', '07/11/2026', 'Đã đăng', '', ''],
  ['10/11/2026', 'Poster', 'Facebook', 'Tuyển dụng thực tập sinh', 'Kiệt', '08/11/2026', 'Đã đăng', '', ''],
  ['10/11/2026', 'Poster', 'Linkedin', 'Insight', 'Kiệt', '08/11/2026', 'Đã đăng', '', ''],
  ['11/11/2026', 'Video Reels', 'Facebook', 'Insight', 'Kiệt', '09/11/2026', 'Đã đăng', '', 'Đã set lịch (updated 6:08 11/11)'],
  ['12/11/2026', 'Poster', 'Linkedin', 'Insight', 'Kiệt', '10/11/2026', 'Đã đăng', '', 'Đã set lịch (updated 6:08 11/11)'],
  ['12/11/2026', 'Poster', 'Facebook', 'Insight', 'Kiệt', '10/11/2026', 'Đã đăng', '', ''],
  ['13/11/2026', 'Poster', 'Facebook', 'Insight', 'Kiệt', '11/11/2026', 'Đã đăng', '', 'Đã set lịch (updated 6:08 11/11)'],
  ['13/11/2026', 'Poster', 'Facebook', 'Insight', 'Kiệt', '11/11/2026', 'Đã đăng', '', ''],
];

const POST_TYPE: Record<string, PostType> = { 'Video Reels': 'REEL', 'Poster': 'POSTER', 'JD': 'JD' };
const POST_STATUS: Record<string, PostStatus> = {
  'Đã đăng': 'PUBLISHED', 'Đã duyệt': 'APPROVED', 'Chờ duyệt': 'REVIEW', 'Đang làm': 'PRODUCING', 'Chưa làm': 'IDEA', 'Hủy': 'CANCELLED',
};
const MAKER_ROLE: Record<PostType, AssigneeRole> = {
  REEL: 'EDITOR', VIDEO: 'EDITOR', POSTER: 'DESIGNER', IMAGE: 'DESIGNER', JD: 'WRITER', ARTICLE: 'WRITER', OTHER: 'OTHER',
};

// ─── SHEET "Số liệu tuần" ─────────────────────────────────────────────────────
// Sheet chỉ có TỔNG THEO TUẦN, bảng channel_metrics lưu theo ngày. Mỗi tuần được
// ghi thành MỘT dòng vào ngày cuối tuần (07/11, 14/11, 21/11) kèm ghi chú, nên
// tổng tháng vẫn đúng. Tuần 4 và YouTube trên sheet đang trống.
const hms = (h: number, m: number, s: number) => h * 3600 + m * 60 + s;
type MetricRow = Omit<Prisma.ChannelMetricUncheckedCreateInput, 'channel_id' | 'date' | 'note'>;
const WEEKS = [
  { day: 7,  label: 'Tổng tuần 1 (01/11–07/11)' },
  { day: 14, label: 'Tổng tuần 2 (08/11–14/11)' },
  { day: 21, label: 'Tổng tuần 3 (15/11–21/11)' },
];
const METRICS: Record<string, MetricRow[]> = {
  // A. Facebook Fanpage — Giải Pháp Ánh Sáng Nhân Sự Light Human
  [FB_MAIN]: [
    { views: 3302, views_organic: 3302, views_paid: 0, viewers: 605, views_3s: 9,   engagement: 22,  watch_time_seconds: hms(0, 8, 7),
      extra: { views_3s_followers: 2,  views_3s_non_followers: 7,  engagement_followers: 12, engagement_non_followers: 10,  watch_time_followers_seconds: hms(0, 4, 7),   watch_time_non_followers_seconds: hms(0, 4, 0) } },
    { views: 3895, views_organic: 3895, views_paid: 0, viewers: 959, views_3s: 183, engagement: 108, watch_time_seconds: hms(1, 12, 0),
      extra: { views_3s_followers: 89, views_3s_non_followers: 94, engagement_followers: 74, engagement_non_followers: 34,  watch_time_followers_seconds: hms(0, 42, 23), watch_time_non_followers_seconds: hms(0, 30, 15) } },
    { views: 5653, views_organic: 5653, views_paid: 0, viewers: 892, views_3s: 112, engagement: 225, watch_time_seconds: hms(0, 46, 6),
      extra: { views_3s_followers: 65, views_3s_non_followers: 47, engagement_followers: 99, engagement_non_followers: 126, watch_time_followers_seconds: hms(0, 29, 25), watch_time_non_followers_seconds: hms(0, 16, 41) } },
  ],
  // B. Facebook Fanpage — Light Human TV
  [FB_TV]: [
    { views: 189,  views_organic: 189,  views_paid: 0, viewers: 20,   views_3s: 9,   engagement: 2,  watch_time_seconds: hms(0, 3, 40),
      extra: { views_3s_organic: 9,   views_3s_paid: 0, engagement_non_followers: 2,  watch_time_followers_seconds: hms(0, 0, 27), watch_time_non_followers_seconds: hms(0, 3, 13) } },
    { views: 3273, views_organic: 3273, views_paid: 0, viewers: 2349, views_3s: 363, engagement: 58, watch_time_seconds: hms(2, 39, 0),
      extra: { views_3s_organic: 363, views_3s_paid: 0, engagement_followers: 35, engagement_non_followers: 23, watch_time_followers_seconds: hms(1, 1, 0),  watch_time_non_followers_seconds: hms(1, 37, 0) } },
    { views: 2458, views_organic: 2458, views_paid: 0, viewers: 1586, views_3s: 381, engagement: 23, watch_time_seconds: hms(2, 28, 0),
      extra: { views_3s_organic: 381, views_3s_paid: 0, engagement_followers: 20, engagement_non_followers: 3,  watch_time_followers_seconds: hms(1, 26, 0), watch_time_non_followers_seconds: hms(1, 1, 0) } },
  ],
  // C. LinkedIn. Sheet tính "lượt xem" của LinkedIn = Impressions và "tương tác"
  // = Reactions + Comments + Reposts, nên views và engagement được điền theo đó.
  // "New followers in the last 30 days" bị sheet đánh dấu nghi nhầm -> để ở extra.
  [CH_LI]: [
    { views: 986,  impressions: 986,  likes: 8,  comments: 0, shares: 0, engagement: 8,  page_views: 139, unique_visitors: 55,  clicks: 0, followers: 2299,
      extra: { new_followers_30d: 30 } },
    { views: 1114, impressions: 1114, likes: 20, comments: 0, shares: 0, engagement: 20, page_views: 76,  unique_visitors: 39,  clicks: 0, followers: 2299, searches: 480,
      extra: { new_followers_30d: 8 } },
    { views: 2865, impressions: 2865, likes: 83, comments: 2, shares: 1, engagement: 86, page_views: 564, unique_visitors: 259, clicks: 0, followers: 2311, searches: 501,
      extra: { new_followers_30d: 112 } },
  ],
};

// ─── SHEET "Plan Kế Hoạch" ────────────────────────────────────────────────────
const CAMPAIGNS: Array<{ code: string; name: string; category: string; channels_note: string; objective: string; start: [number, number, number]; end: [number, number, number]; owner: Person; status: CampaignStatus }> = [
  { code: 'KH-MKT-01', name: 'Kế hoạch Livestream Bán hàng & Tuyển dụng T11', category: 'Livestream', channels_note: 'TikTok & Facebook Fanpage', objective: '4 phiên live/tháng; tiếp cận 25.000 lượt xem; 150 đơn & 80 CV ứng viên', start: [2026, 11, 3], end: [2026, 11, 28], owner: 'Hùng', status: 'ACTIVE' },
  { code: 'KH-MKT-02', name: 'Kế hoạch Xây dựng & Tăng trưởng Kênh TikTok', category: 'Xây dựng kênh', channels_note: 'TikTok Channel', objective: 'Đăng 20 video ngắn/tháng; tăng 12.000 follower; 3 video đạt >100k view', start: [2026, 11, 1], end: [2026, 11, 30], owner: 'Kiệt', status: 'ACTIVE' },
  { code: 'KH-MKT-03', name: 'Kế hoạch Phát triển Nội dung Fanpage & Rebranding', category: 'Content & Branding', channels_note: 'Facebook Fanpage', objective: '24 bài post chuẩn format; tiếp cận 40.000 user; tăng tương tác 30%', start: [2026, 11, 2], end: [2026, 11, 30], owner: 'Hùng', status: 'ACTIVE' },
  { code: 'KH-MKT-04', name: 'Chiến dịch Email Marketing Nurturing & Tuyển dụng', category: 'Email Marketing', channels_note: 'Email System / Mailchimp', objective: 'Gửi 12.000 email; tỷ lệ mở >22%; chuyển đổi 250 hồ sơ ứng tuyển', start: [2026, 11, 5], end: [2026, 11, 25], owner: 'Kiệt', status: 'COMPLETED' },
  { code: 'KH-MKT-05', name: 'Chuỗi Workshop Trực tuyến Kết nối Ứng viên', category: 'Sự kiện & Hội thảo', channels_note: 'Zoom / Google Meet & Fanpage', objective: '2 buổi workshop; 300 người đăng ký tham dự; NPS đánh giá >85%', start: [2026, 11, 10], end: [2026, 11, 26], owner: 'Minh', status: 'PENDING_REVIEW' },
  { code: 'KH-MKT-06', name: 'Chiến dịch Chạy Quảng cáo Tuyển dụng & Lead Gen', category: 'Paid Ads', channels_note: 'Meta Ads & TikTok Ads', objective: 'Thu hút 500 CV tiềm năng; chi phí trên mỗi lead (CPL) < 30.000 VNĐ', start: [2026, 11, 12], end: [2026, 11, 30], owner: 'Hùng', status: 'PLANNED' },
];

// ─── SHEET "Tổng quan T11" — KPI THÁNG ────────────────────────────────────────
// Cột Mục tiêu trên sheet đang là 0 (chưa điền) -> lưu null. `actual` là số "Tổng
// kết tháng" của sheet tại thời điểm nhập; KPI có auto_key sẽ được hệ thống tính lại.
const KPIS: Array<{ name: string; owner: Person; actual: number | null; note: string; source: KpiSource; auto_key?: string }> = [
  { name: 'Video Reels/AI — sản xuất', owner: 'Trượng', actual: 10, note: 'Tính từ lúc video ở trạng thái Chờ duyệt trở đi', source: 'MANUAL' },
  { name: 'Video Reels/AI — đăng', owner: 'Trượng', actual: 10, note: 'Video Reels đã đăng', source: 'AUTO', auto_key: 'posts_published:REEL' },
  { name: 'Poster / bài thiết kế — Facebook', owner: 'Kiệt', actual: 5, note: 'Poster đã đăng có kênh Facebook', source: 'MANUAL' },
  { name: 'Bài JD tuyển dụng', owner: 'Kiệt', actual: 0, note: 'Có job là đăng', source: 'AUTO', auto_key: 'posts_published:JD' },
  { name: 'Tổng bài đăng MXH', owner: 'Kiệt', actual: 8, note: '16 FB + 4 JD · tính Poster + JD đã đăng (không tính video, Trend)', source: 'MANUAL' },
  { name: 'Workflow automation (n8n)', owner: 'Bảo', actual: null, note: 'Ô nhập tay: ghi 1 khi golive', source: 'MANUAL' },
  { name: 'Tổng lượt xem video (cả trang)', owner: 'Hùng', actual: 23735, note: 'Tự cộng từ sheet Số liệu tuần (Facebook ×2 + LinkedIn + YouTube)', source: 'AUTO', auto_key: 'channel_views' },
  { name: 'Follower mới', owner: 'Hùng', actual: null, note: 'Từ Số liệu tuần mục F (nhập follower Facebook; LinkedIn mặc định chưa tính)', source: 'MANUAL' },
  { name: 'Tổng lượt tương tác', owner: 'Hùng', actual: 552, note: 'Tự cộng từ sheet Số liệu tuần (Facebook ×2 + LinkedIn + YouTube)', source: 'AUTO', auto_key: 'channel_engagement' },
];

// ─── SHEET "Trang quản trị" ───────────────────────────────────────────────────
const TOOLS: Array<{ platform: string; name: string; purpose: string; login_url: string; page_url?: string; checklist: string; frequency: CheckFrequency; checker: Person; status: AdminToolStatus; note?: string; channel?: string }> = [
  { platform: 'Meta', name: 'Meta Business Suite', purpose: 'Inbox, bình luận, lịch đăng bài và Insights của Fanpage và Instagram', login_url: 'https://business.facebook.com/latest/home', page_url: 'https://www.facebook.com/Tuyendunglighthuman',
    checklist: '• Inbox và bình luận chưa trả lời trong ngày\n• Bài đã set lịch đúng giờ, đúng kênh\n• Lấy Insights tuần để nhập ‘Số liệu tuần’', frequency: 'DAILY', checker: 'Kiệt', status: 'UNCHECKED', channel: FB_MAIN },
  { platform: 'Meta', name: 'Business Settings (Business Manager)', purpose: 'Quản lý quyền admin, tài sản (Page, IG, tài khoản QC), bảo mật, thanh toán', login_url: 'https://business.facebook.com/settings',
    checklist: '• Danh sách người có quyền (đủ ≥ 2 admin, không còn người đã nghỉ)\n• Đã bật xác thực 2 bước\n• Trạng thái xác minh doanh nghiệp\n• Phương thức thanh toán còn hiệu lực', frequency: 'MONTHLY', checker: 'Hùng', status: 'UNCHECKED',
    note: 'Task ‘Hỗ trợ kỹ thuật quản trị page như Meta Business’ của Bảo (tuần 3).' },
  { platform: 'TikTok', name: 'TikTok Studio / tài khoản TikTok', purpose: 'Đăng video, xem analytics', login_url: 'https://www.tiktok.com/tiktokstudio',
    checklist: '• Video đã đăng đồng bộ với Reels\n• Lượt xem, follower tuần này\n• Thông báo vi phạm tiêu chuẩn cộng đồng', frequency: 'WEEKLY', checker: 'Trượng', status: 'UNCHECKED',
    note: 'File chưa thấy kế hoạch hay KPI cho TikTok; cần xác nhận trang đã có chưa.' },
  { platform: 'TikTok', name: 'TikTok Business Center / Ads', purpose: 'Quyền thành viên, tài khoản QC, thanh toán', login_url: 'https://ads.tiktok.com',
    checklist: '• Danh sách thành viên và quyền\n• Trạng thái tài khoản QC\n• Phương thức thanh toán', frequency: 'MONTHLY', checker: 'Hùng', status: 'UNCHECKED' },
  { platform: 'LinkedIn', name: 'Trang LinkedIn — Giải Pháp Nhân Sự Ánh Sáng (Light Human)', purpose: 'Đăng bài, xem Analytics của trang', login_url: 'https://www.linkedin.com/',
    checklist: '• Analytics (impressions, followers, visitors) để nhập ‘Số liệu tuần’\n• Bài đã lên lịch\n• Danh sách admin của trang\n• Yêu cầu theo dõi / kết nối chờ duyệt', frequency: 'WEEKLY', checker: 'Kiệt', status: 'UNCHECKED',
    note: 'Vào Me → Pages → chọn trang để mở chế độ quản trị. Điền link trang ở cột F.', channel: CH_LI },
  { platform: 'LinkedIn', name: 'LinkedIn Campaign Manager', purpose: 'Quảng cáo LinkedIn (hiện chưa chạy)', login_url: 'https://www.linkedin.com/campaignmanager',
    checklist: '• Quyền truy cập tài khoản QC\n• Phương thức thanh toán\n• Chuẩn bị nội dung nếu thử ads', frequency: 'MONTHLY', checker: 'Bảo', status: 'UNCHECKED' },
  { platform: 'LinkedIn', name: 'LinkedIn Jobs (đăng JD)', purpose: 'Đăng tin tuyển dụng khi có job', login_url: 'https://www.linkedin.com/jobs/',
    checklist: '• JD đang mở và còn hạn\n• Ứng viên mới\n• JD trùng với bài JD trên Fanpage', frequency: 'WEEKLY', checker: 'Kiệt', status: 'UNCHECKED',
    note: 'Xác nhận team có đăng JD trên LinkedIn hay chỉ đăng ở Fanpage.' },
  { platform: 'YouTube', name: 'YouTube Studio', purpose: 'Đăng video, Analytics kênh Light Human', login_url: 'https://studio.youtube.com',
    checklist: '• Video đăng đủ theo lịch\n• Lượt xem, giờ xem, người đăng ký mới để nhập ‘Số liệu tuần’ mục D', frequency: 'WEEKLY', checker: 'Trượng', status: 'UNCHECKED',
    note: 'Mục D ‘Số liệu tuần’ (YouTube) đang trống.', channel: CH_YT },
  { platform: 'Zalo', name: 'Zalo OA (trang quản trị)', purpose: 'Kênh liên lạc, chăm sóc khách; kết nối vào automation', login_url: 'https://oa.zalo.me',
    checklist: '• Kết nối API tới automation\n• Tin nhắn chờ\n• Quyền quản trị OA', frequency: 'WEEKLY', checker: 'Bảo', status: 'NEEDS_ACTION',
    note: 'Đang kẹt lấy API key (task ‘Kết nối Zalo OA với Automation’, hạn 16/11).' },
];

// ─── SHEET "Tổng quan T11" — CẦN HỖ TRỢ ───────────────────────────────────────
const SUPPORT: Array<[string, string, string]> = [
  ['Workflow automation', 'n8n để xây dựng các luồng tự động hoá', 'Đang Build'],
  ['Hạ tầng chạy automation', 'VPS để cài đặt và vận hành n8n, chạy ổn định 24/7', 'Chưa có'],
  ['Kênh liên lạc, chăm sóc khách', 'Zalo OA (1 tài khoản) để kết nối vào các luồng automation', 'Đã có'],
  ['Công cụ AI hỗ trợ', 'ChatGPT Plus hoặc Claude để viết nội dung, kịch bản, xử lý workflow', 'Chưa có'],
];

// ══════════════════════════════════════════════════════════════════════════════

const channelsOf = (kenh: string, type: PostType): string[] =>
  kenh.split(',').map((k) => k.trim().toLowerCase()).map((k) => {
    if (k === 'facebook') return type === 'REEL' ? FB_TV : FB_MAIN;
    if (k === 'threads') return CH_THREADS;
    if (k === 'instagram') return CH_IG;
    if (k === 'youtube') return CH_YT;
    if (k === 'linkedin') return CH_LI;
    throw new Error(`Kênh lạ trên sheet: ${k}`);
  });

async function runImport() {
  const stats: Record<string, { created: number; existed: number }> = {};
  const bump = (k: string, created: boolean) => {
    stats[k] ??= { created: 0, existed: 0 };
    stats[k][created ? 'created' : 'existed'] += 1;
  };

  // Mật khẩu ngẫu nhiên, không ai biết: tài khoản chờ chỉ dùng được sau khi admin đặt lại.
  const pendingHashes = new Map<string, string>();
  for (const p of PENDING) pendingHashes.set(p.email, await bcrypt.hash(randomBytes(32).toString('hex'), 12));

  await prisma.$transaction(async (tx) => {
    // 1. Thành viên
    const uid = new Map<string, number>();
    for (const [key, name] of Object.entries(EXISTING)) {
      const u = await tx.user.findFirst({ where: { name }, select: { id: true } });
      if (!u) throw new Error(`Không tìm thấy tài khoản "${name}" trong database.`);
      uid.set(key, u.id);
      bump('Tài khoản', false);
    }
    for (const p of PENDING) {
      const found = await tx.user.findUnique({ where: { email: p.email }, select: { id: true } });
      const u = found ?? await tx.user.create({
        data: { email: p.email, name: p.name, password: pendingHashes.get(p.email)!, role: 'user', approved: false },
        select: { id: true },
      });
      uid.set(p.key, u.id);
      bump('Tài khoản', !found);
    }
    const U = (k: string) => uid.get(k)!;

    // 2. Kênh
    const cid = new Map<string, number>();
    for (const name of [FB_MAIN, FB_TV]) {
      const c = await tx.channel.findFirst({ where: { name }, select: { id: true } });
      if (!c) throw new Error(`Không tìm thấy kênh "${name}" trong database.`);
      cid.set(name, c.id);
      bump('Kênh', false);
    }
    for (const ch of NEW_CHANNELS) {
      const found = await tx.channel.findFirst({ where: { name: ch.name, platform: ch.platform }, select: { id: true } });
      const c = found ?? await tx.channel.create({ data: ch, select: { id: true } });
      cid.set(ch.name, c.id);
      bump('Kênh', !found);
    }
    const C = (k: string) => cid.get(k)!;

    // 3. Kế hoạch (theo mã)
    for (const c of CAMPAIGNS) {
      const found = await tx.campaign.findUnique({ where: { code: c.code }, select: { id: true } });
      const data = {
        name: c.name, category: c.category, channels_note: c.channels_note, objective: c.objective,
        start_date: new Date(Date.UTC(c.start[0], c.start[1] - 1, c.start[2]) - VN),
        end_date:   new Date(Date.UTC(c.end[0], c.end[1] - 1, c.end[2]) - VN),
        status: c.status, owner_id: U(c.owner),
      };
      if (found) await tx.campaign.update({ where: { id: found.id }, data });
      else await tx.campaign.create({ data: { code: c.code, ...data } });
      bump('Kế hoạch', !found);
    }

    // 4. Việc. Hạn = 23:59 giờ VN của ngày trên sheet (hết ngày mới tính trễ).
    for (const [week, title, person, day, st, note] of TASKS) {
      const due = vnDate(day, 23, 59);
      const status = TASK_STATUS[st];
      if (!status) throw new Error(`Trạng thái việc lạ: ${st}`);
      const where = { title, owner_id: U(person), due_at: due };
      const found = await tx.task.findFirst({ where, select: { id: true } });
      if (!found) {
        const collab = note?.startsWith('Phối hợp:')
          ? note.slice('Phối hợp:'.length).split(',').map((n) => n.trim()).filter((n) => n !== person)
          : [];
        await tx.task.create({
          data: {
            ...where, status, all_day: true, note: note ?? null,
            description: week === 'Cả tháng' ? 'Việc cả tháng' : null,
            // Sheet không ghi ngày hoàn thành thật -> lấy theo hạn
            completed_at: status === 'DONE' ? due : null,
            collaborators: collab.length ? { create: collab.map((n) => ({ user_id: U(n) })) } : undefined,
          },
        });
      }
      bump('Việc', !found);
    }

    // 5. Bài đăng. Sheet có dòng trùng hệt nhau (2 poster "Insight" ngày 13/11),
    // nên đếm theo số lần xuất hiện thay vì coi trùng là đã nhập.
    const seen = new Map<string, number>();
    for (const [day, loai, kenh, title, person, reviewDay, st, link, note] of POSTS) {
      const type = POST_TYPE[loai];
      const status = POST_STATUS[st];
      if (!type || !status) throw new Error(`Loại / trạng thái bài lạ: ${loai} / ${st}`);
      const names = channelsOf(kenh, type);
      const scheduled = day ? vnDate(day) : null;
      const where = { title, type, owner_id: U(person), scheduled_at: scheduled, channel_id: C(names[0]) };
      const key = JSON.stringify(where);
      const nth = (seen.get(key) ?? 0) + 1;
      seen.set(key, nth);
      const existing = await tx.post.count({ where });
      if (existing >= nth) { bump('Bài đăng', false); continue; }

      const published = status === 'PUBLISHED' ? scheduled : null;
      const publisher = /^(Kiệt|Trượng) đăng bài$/.exec(note)?.[1];
      const assignees: Array<{ user_id: number; role: AssigneeRole }> = [{ user_id: U(person), role: MAKER_ROLE[type] }];
      if (publisher && publisher !== person) assignees.push({ user_id: U(publisher), role: 'PUBLISHER' });

      await tx.post.create({
        data: {
          ...where, status, url: link || null, note: note || null,
          published_at: published,
          review_due_at: reviewDay ? vnDate(reviewDay, 23, 59) : null,
          channels: {
            create: names.map((n) => ({
              channel_id: C(n),
              published_at: published,
              // Link trên sheet là link Facebook
              url: link && (n === FB_TV || n === FB_MAIN) ? link : null,
            })),
          },
          assignees: { create: assignees },
        },
      });
      bump('Bài đăng', true);
    }

    // 6. Số liệu kênh (mỗi kênh mỗi ngày một dòng -> ghi đè nếu đã có)
    for (const [channel, rows] of Object.entries(METRICS)) {
      for (let i = 0; i < rows.length; i += 1) {
        const date = dateOnly(2026, 11, WEEKS[i].day);
        const key = { channel_id_date: { channel_id: C(channel), date } };
        const data = { ...rows[i], note: `${WEEKS[i].label} — nhập từ sheet Số liệu tuần` };
        const found = await tx.channelMetric.findUnique({ where: key, select: { id: true } });
        await tx.channelMetric.upsert({ where: key, create: { channel_id: C(channel), date, ...data }, update: data });
        bump('Số liệu kênh', !found);
      }
    }

    // 7. KPI tháng
    for (let i = 0; i < KPIS.length; i += 1) {
      const k = KPIS[i];
      const key = { month_name: { month: MONTH, name: k.name } };
      const data = { owner_id: U(k.owner), target: null, actual: k.actual, source: k.source, auto_key: k.auto_key ?? null, note: k.note, sort_order: i + 1 };
      const found = await tx.kpi.findUnique({ where: key, select: { id: true } });
      await tx.kpi.upsert({ where: key, create: { month: MONTH, name: k.name, ...data }, update: data });
      bump('KPI', !found);
    }

    // 8. Trang quản trị
    for (let i = 0; i < TOOLS.length; i += 1) {
      const t = TOOLS[i];
      const found = await tx.adminTool.findFirst({ where: { name: t.name }, select: { id: true } });
      if (!found) {
        await tx.adminTool.create({
          data: {
            platform: t.platform, name: t.name, purpose: t.purpose, login_url: t.login_url, page_url: t.page_url ?? null,
            checklist: t.checklist, frequency: t.frequency, checker_id: U(t.checker), status: t.status,
            note: t.note ?? null, channel_id: t.channel ? C(t.channel) : null, sort_order: i + 1,
          },
        });
      }
      bump('Trang quản trị', !found);
    }

    // 9. Cần hỗ trợ
    for (const [category, request, status] of SUPPORT) {
      const found = await tx.supportRequest.findFirst({ where: { category, request }, select: { id: true } });
      if (!found) await tx.supportRequest.create({ data: { category, request, status } });
      bump('Cần hỗ trợ', !found);
    }

    console.table(stats);
    if (!apply) throw new DryRun();
  }, { timeout: 300_000, maxWait: 30_000 });
}

class DryRun extends Error {}

// ─── ĐỐI CHIẾU DB VỚI SHEET ───────────────────────────────────────────────────
async function runVerify() {
  const checks: Array<{ 'Hạng mục': string; Sheet: string | number; Database: string | number; Khớp: string }> = [];
  const check = (name: string, sheet: string | number, db: string | number) =>
    checks.push({ 'Hạng mục': name, Sheet: sheet, Database: db, Khớp: String(sheet) === String(db) ? 'OK' : 'LỆCH' });

  const start = vnDate('01/11/2026'), end = vnDate('01/12/2026');
  const users = await prisma.user.findMany({ select: { id: true, name: true } });
  const idOf = (key: string) => users.find((u) => u.name === (EXISTING[key] ?? key))?.id ?? -1;

  // Việc theo từng người và trạng thái
  const taskWhere = { due_at: { gte: start, lt: end } };
  check('Việc — tổng số dòng', TASKS.length, await prisma.task.count({ where: taskWhere }));
  for (const person of ['Hùng', 'Bảo', 'Kiệt', 'Trượng']) {
    for (const [label, status] of Object.entries(TASK_STATUS)) {
      const expected = TASKS.filter((t) => t[2] === person && t[4] === label).length;
      const actual = await prisma.task.count({ where: { ...taskWhere, owner_id: idOf(person), status } });
      if (expected || actual) check(`Việc — ${person} — ${label}`, expected, actual);
    }
  }
  check('Việc — có người phối hợp', TASKS.filter((t) => t[5]?.startsWith('Phối hợp:')).length,
    await prisma.task.count({ where: { ...taskWhere, collaborators: { some: {} } } }));

  // Bài đăng
  const sheetCodes = CAMPAIGNS.map((c) => c.code);
  const postWhere = { owner_id: { in: [idOf('Kiệt'), idOf('Trượng')] } };
  check('Bài đăng — tổng số dòng', POSTS.length, await prisma.post.count({ where: postWhere }));
  for (const [label, type] of Object.entries(POST_TYPE)) {
    for (const [sLabel, status] of Object.entries(POST_STATUS)) {
      const expected = POSTS.filter((p) => p[1] === label && p[6] === sLabel).length;
      const actual = await prisma.post.count({ where: { ...postWhere, type, status } });
      if (expected || actual) check(`Bài đăng — ${label} — ${sLabel}`, expected, actual);
    }
  }
  check('Bài đăng — số lượt gắn kênh', POSTS.reduce((n, p) => n + p[2].split(',').length, 0),
    await prisma.postChannel.count({ where: { post: postWhere } }));
  check('Bài đăng — có link bài', POSTS.filter((p) => p[7]).length, await prisma.post.count({ where: { ...postWhere, url: { not: null } } }));
  check('Bài đăng — có hạn nộp duyệt', POSTS.filter((p) => p[5]).length, await prisma.post.count({ where: { ...postWhere, review_due_at: { not: null } } }));
  // Các con số "Tổng kết tháng" của bảng KPI trên sheet
  check('KPI sheet — Video Reels đã đăng', 10, await prisma.post.count({ where: { ...postWhere, type: 'REEL', status: 'PUBLISHED', published_at: { gte: start, lt: end } } }));
  check('KPI sheet — Tổng bài đăng MXH (Poster + JD đã đăng)', 8, await prisma.post.count({ where: { ...postWhere, type: { in: ['POSTER', 'JD'] }, status: 'PUBLISHED' } }));
  check('KPI sheet — Poster đã đăng có kênh Facebook', 5, await prisma.post.count({
    where: { ...postWhere, type: 'POSTER', status: 'PUBLISHED', channels: { some: { channel: { platform: 'FACEBOOK' } } } },
  }));

  // Số liệu kênh: tổng tháng theo cột "Tổng T11" của sheet
  const range = { gte: MONTH, lt: dateOnly(2026, 12, 1) };
  const sumOf = async (channel: string | null) => {
    const a = await prisma.channelMetric.aggregate({
      where: { date: range, ...(channel ? { channel: { name: channel } } : {}) },
      _sum: { views: true, engagement: true, viewers: true, views_3s: true, impressions: true, likes: true, page_views: true, unique_visitors: true },
    });
    return Object.fromEntries(Object.entries(a._sum).map(([k, v]) => [k, Number(v ?? 0)]));
  };
  const a = await sumOf(FB_MAIN), b = await sumOf(FB_TV), li = await sumOf(CH_LI), all = await sumOf(null);
  check('Số liệu — FB Light Human — lượt xem', 12850, a.views);
  check('Số liệu — FB Light Human — người xem', 2456, a.viewers);
  check('Số liệu — FB Light Human — xem ≥3 giây', 304, a.views_3s);
  check('Số liệu — FB Light Human — tương tác', 355, a.engagement);
  check('Số liệu — FB Light Human TV — lượt xem', 5920, b.views);
  check('Số liệu — FB Light Human TV — người xem', 3955, b.viewers);
  check('Số liệu — FB Light Human TV — xem ≥3 giây', 753, b.views_3s);
  check('Số liệu — FB Light Human TV — tương tác', 83, b.engagement);
  check('Số liệu — LinkedIn — impressions', 4965, li.impressions);
  check('Số liệu — LinkedIn — reactions', 111, li.likes);
  check('Số liệu — LinkedIn — page views', 779, li.page_views);
  check('Số liệu — LinkedIn — unique visitors', 353, li.unique_visitors);
  check('Số liệu — LinkedIn — tương tác (mục F)', 114, li.engagement);
  check('Số liệu — Tổng lượt xem tất cả kênh (mục E)', 23735, all.views);
  check('Số liệu — Tổng tương tác tất cả kênh (mục E)', 552, all.engagement);
  const liLast = await prisma.channelMetric.findFirst({ where: { channel: { name: CH_LI }, date: range }, orderBy: { date: 'desc' }, select: { followers: true } });
  check('Số liệu — LinkedIn — total followers (tuần 3)', 2311, liLast?.followers ?? '—');
  check('Số liệu — số dòng (3 kênh × 3 tuần)', 9, await prisma.channelMetric.count({ where: { date: range } }));

  // Kế hoạch, KPI, Trang quản trị, Cần hỗ trợ
  const camps = await prisma.campaign.findMany({ where: { code: { in: sheetCodes } }, select: { code: true, status: true, owner_id: true, name: true } });
  check('Kế hoạch — số dòng', CAMPAIGNS.length, camps.length);
  check('Kế hoạch — khớp tên, trạng thái, người phụ trách',
    CAMPAIGNS.length, CAMPAIGNS.filter((c) => camps.some((d) => d.code === c.code && d.name === c.name && d.status === c.status && d.owner_id === idOf(c.owner))).length);

  const kpis = await prisma.kpi.findMany({ where: { month: MONTH } });
  check('KPI — số hạng mục', KPIS.length, kpis.length);
  check('KPI — khớp tổng kết tháng và người phụ trách', KPIS.length,
    KPIS.filter((k) => kpis.some((d) => d.name === k.name && d.owner_id === idOf(k.owner) && (d.actual === null ? null : Number(d.actual)) === k.actual)).length);

  const tools = await prisma.adminTool.findMany();
  check('Trang quản trị — số dòng', TOOLS.length, tools.length);
  check('Trang quản trị — khớp tần suất, người check, tình trạng', TOOLS.length,
    TOOLS.filter((t) => tools.some((d) => d.name === t.name && d.frequency === t.frequency && d.checker_id === idOf(t.checker) && d.status === t.status)).length);
  check("Trang quản trị — tình trạng 'Cần xử lý'", 1, tools.filter((t) => t.status === 'NEEDS_ACTION').length);
  check('Trang quản trị — đã điền link trang Light Human', 1, tools.filter((t) => t.page_url).length);

  const support = await prisma.supportRequest.findMany();
  check('Cần hỗ trợ — số dòng', SUPPORT.length, support.length);
  check('Cần hỗ trợ — khớp tình trạng', SUPPORT.length,
    SUPPORT.filter(([c, r, s]) => support.some((d) => d.category === c && d.request === r && d.status === s)).length);

  console.table(checks);
  const bad = checks.filter((c) => c.Khớp !== 'OK');
  console.log(bad.length === 0 ? `\nKHỚP: ${checks.length}/${checks.length} hạng mục.` : `\nLỆCH ${bad.length}/${checks.length} hạng mục.`);
  if (bad.length) process.exitCode = 1;
}

(async () => {
  if (verify) {
    await runVerify();
  } else {
    console.log(`=== NHẬP SHEET THÁNG 11 — ${apply ? 'GHI THẬT' : 'CHẠY THỬ (không ghi)'} ===`);
    try {
      await runImport();
      console.log('Đã ghi vào database.');
    } catch (e) {
      if (!(e instanceof DryRun)) throw e;
      console.log('Chạy thử xong: mọi thay đổi đã được hoàn tác, database không đổi. Thêm --apply để ghi thật.');
    }
  }
})()
  .catch((e) => { console.error('LỖI:', e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
