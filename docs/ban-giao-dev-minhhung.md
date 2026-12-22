# Bàn giao nhánh `dev/minhhung` → `main` (23/12/2026)

Ghi chú cho người gộp nhánh (Bảo) và AI hỗ trợ code. Quy ước lâu dài đã ghi vào `CLAUDE.md`; file này chỉ nói về **lần gộp này**: có gì mới, database đã chạy gì, cần cấu hình gì, kiểm tra gì sau khi lên bản thật.

## 1. Nhánh có gì (7 commit, mỗi commit một tính năng, tự build được)

| Commit | Tính năng | Chỗ chính trong code |
|---|---|---|
| `ba02842` | **Lịch nội dung**: xem bài theo tháng/tuần, kéo thả dời ngày đăng, cột "Chưa có ngày đăng" | `components/Media/PostCalendar.tsx`, `PostsPage.tsx` (`?view=calendar`), `GET /posts?cal_from&cal_to&unscheduled` |
| `24697a3` | **Duyệt bài**: nút Duyệt / Trả lại (bắt buộc góp ý), ghi timeline, thông báo hai chiều | `POST /posts/:id/review`, `components/Media/ReviewBar.tsx` |
| `75f111e` | **Trang chủ mới (Bảng điều hành)** cho mọi người có `media.view`, có hiệu ứng khi mở trang. Trang chủ cũ `HomeDashboardPage` đã xoá | `pages/Executive/ExecutiveDashboardPage.tsx`, `components/Executive/ViewsTrendChart.tsx` |
| `923f43d` | **Việc lặp lại**: đánh Xong tự tạo lần kế tiếp | `helpers/taskRepeat.ts`, `TaskController.Update`, form công việc |
| `3fbec99` | **Báo cáo tháng** A4, điểm chính tự sinh, Xuất PDF (menu Cài đặt hệ thống) | `pages/Reports/MonthlyReportPage.tsx`, `GET /reports/overview?month=` |
| `127efc6` | **Cài như ứng dụng (PWA)**: manifest, biểu tượng, service worker, trang offline | `public/manifest.webmanifest`, `public/sw.js`, `lib/pwa.ts` |
| `1223b8f` | **Thông báo đẩy** lên điện thoại / máy tính | `helpers/webPush.ts`, `controllers/PushController.ts`, `lib/push.ts`, Cài đặt → Thông báo |

Thay đổi quyền cần biết: `GET /reports/monthly-overview` **không còn giới hạn quản lý** — mọi người có `media.view` xem được, kể cả tiến độ từng người (team chọn minh bạch).

## 2. Database — ĐÃ chạy trên Supabase, không cần làm gì

| Migration | Nội dung | Ảnh hưởng dữ liệu cũ |
|---|---|---|
| `20261223090000_task_repeat` | Thêm 3 cột NULL vào `tasks` (`repeat_rule`, `repeat_until`, `repeat_parent_id` UNIQUE) + enum `TaskRepeat` | Không |
| `20261223120000_push_subscriptions` | Tạo bảng mới `push_subscriptions` | Không |

Khi gộp vào `main`, Render build chạy `prisma migrate deploy` — sẽ báo "không có migration mới", bình thường.

## 3. Cấu hình cần thêm trên Render (service backend → Environment)

| Biến | Bắt buộc? | Ghi chú |
|---|---|---|
| `VAPID_PUBLIC_KEY` | Chỉ để bật thông báo đẩy | Minh Hùng đã tạo sẵn, gửi riêng (không có trong repo) |
| `VAPID_PRIVATE_KEY` | Chỉ để bật thông báo đẩy | **Bí mật** — không dán vào chat / commit |
| `VAPID_SUBJECT` | Không | `https://mkt-lighthuman.vercel.app` |

Thiếu 3 biến này thì thông báo đẩy tự tắt (log `[push] Chưa cấu hình…`), mọi thứ khác chạy bình thường. **Không** đổi khoá sau khi đã có người bật — đổi là mọi thiết bị phải bật lại.

Không có biến mới nào cho Vercel.

## 4. Kiểm tra sau khi gộp và deploy

1. `https://mkt-lighthuman.onrender.com/healthz` → `{"status":"ok","db":"ok"}`.
2. Mở web → trang chủ là **Bảng điều hành** (dải navy, số chạy, biểu đồ vẽ dần).
3. Truyền thông → **Lịch nội dung**: kéo một bài của mình sang ngày khác → có thông báo "Đã dời…".
4. Một bài ở trạng thái Chờ duyệt → trang chi tiết có thanh **Duyệt / Trả lại**.
5. Công việc → tạo việc **Lặp lại: Hằng tuần** → đánh Hoàn thành → báo "Đã tạo lần tiếp theo".
6. Cài đặt hệ thống → **Báo cáo tháng** → Xuất PDF ra 2 trang A4 nền trắng.
7. Điện thoại Android / Chrome máy tính: có biểu tượng **cài ứng dụng**; iPhone: Safari → Chia sẻ → Thêm vào MH chính.
8. (Sau khi có VAPID) Cài đặt → Thông báo → **Bật thông báo** → **Gửi thử** → thông báo hiện trên máy.

## 5. Đã kiểm chứng trước khi bàn giao

- Test API: **81/81** (thêm CAL-01..04, REV-01..04, REP-01..03, RPT-01..06, PUSH-01..03). Cách chạy khi repo không có `playwright.config.ts`: xem mục Test API trong `CLAUDE.md`.
- Backend `tsc`, frontend `lint` + `build`, `npm audit --omit=dev --audit-level=critical` (chốt CI) đều qua.
- Chạy thử trên trình duyệt với DB test (không đụng Supabase): lịch, duyệt bài, trang chủ (máy tính / điện thoại / chế độ tối), việc lặp, báo cáo PDF, PWA offline, thông báo đẩy trọn vòng qua FCM thật.

## 6. Còn tồn / lưu ý cho lần sau

- `npm audit` còn **9 lỗ hổng mức high** có từ trước (đáng chú ý: `engine.io` của Socket.IO). CI chỉ chặn critical nên chưa chặn — nên xử lý riêng một lần.
- Cài đặt → Thông báo còn công tắc **"Khi được nhắc tên (@)"** dù @mention đã gỡ — nên bỏ.
- Ghi chú dự án (timeline) hiện giờ dạng `21:30 22-12` vì `toLocaleDateString('vi-VN')` của Chrome ra dấu gạch — nên tự ghép `dd/mm` như `PostCalendar.tsx`.
- Việc lặp **Hằng tháng** ngày 31: lần sau về cuối tháng (31/1 → 28/2) rồi giữ ngày 28 cho các lần tiếp (không "nhớ" ngày 31 gốc).
- `components/Reports/TodayPanel.tsx` hiện không trang nào dùng (trang "Hôm nay của tôi" đã bỏ theo yêu cầu).
- iPhone chỉ nhận thông báo đẩy khi đã **cài app ra màn hình chính** (iOS 16.4+) — giới hạn của Apple.
