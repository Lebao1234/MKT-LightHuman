# Bàn giao nhánh `dev/minhhung` → `main` (23/12/2026)

Ghi chú cho người gộp nhánh (Bảo) và AI hỗ trợ code. Quy ước lâu dài đã ghi vào `CLAUDE.md`; file này chỉ nói về **lần gộp này**: có gì mới, database đã chạy gì, cần cấu hình gì, kiểm tra gì sau khi lên bản thật.

## 1. Nhánh có gì (mỗi commit một tính năng, tự build được)

| Commit | Tính năng | Chỗ chính trong code |
|---|---|---|
| `ba02842` | **Lịch nội dung**: xem bài theo tháng/tuần, kéo thả dời ngày đăng, cột "Chưa có ngày đăng" | `components/Media/PostCalendar.tsx`, `PostsPage.tsx` (`?view=calendar`), `GET /posts?cal_from&cal_to&unscheduled` |
| `24697a3` | **Duyệt bài**: nút Duyệt / Trả lại (bắt buộc góp ý), ghi timeline, thông báo hai chiều | `POST /posts/:id/review`, `components/Media/ReviewBar.tsx` |
| `75f111e` | **Trang chủ mới (Bảng điều hành)** cho mọi người có `media.view`, có hiệu ứng khi mở trang. Trang chủ cũ `HomeDashboardPage` đã xoá | `pages/Executive/ExecutiveDashboardPage.tsx`, `components/Executive/ViewsTrendChart.tsx` |
| `923f43d` | **Việc lặp lại**: đánh Xong tự tạo lần kế tiếp | `helpers/taskRepeat.ts`, `TaskController.Update`, form công việc |
| `3fbec99` | **Báo cáo tháng** A4, điểm chính tự sinh, Xuất PDF (menu Cài đặt hệ thống) | `pages/Reports/MonthlyReportPage.tsx`, `GET /reports/overview?month=` |
| `127efc6` | **Cài như ứng dụng (PWA)**: manifest, biểu tượng, service worker, trang offline | `public/manifest.webmanifest`, `public/sw.js`, `lib/pwa.ts` |
| `1636508` | **Tự lấy số liệu Facebook / YouTube** mỗi sáng 7h + nút "Lấy số liệu ngay" (trang Kênh), ô "ID trên nền tảng" khi sửa kênh, báo admin trước khi token Facebook hết hạn. Xem `docs/tu-lay-so-lieu.md` | `helpers/socialSync/`, `jobs/socialSync.ts`, `controllers/SocialSyncController.ts`, `components/Media/SocialSyncPanel.tsx` |
| `1223b8f` | **Thông báo đẩy** lên điện thoại / máy tính | `helpers/webPush.ts`, `controllers/PushController.ts`, `lib/push.ts`, Cài đặt → Thông báo |
| `45f00ed` | **Tuyết rơi ở trang chủ** + nút bông tuyết bật/tắt (nhớ theo trình duyệt, tắt khi bật "giảm chuyển động") | `components/common/Snowfall.tsx`, `hooks/useSnowSetting.ts` |

Thay đổi quyền cần biết: `GET /reports/monthly-overview` **không còn giới hạn quản lý** — mọi người có `media.view` xem được, kể cả tiến độ từng người (team chọn minh bạch).

## 2. Database — ĐÃ chạy trên Supabase, không cần làm gì

| Migration | Nội dung | Ảnh hưởng dữ liệu cũ |
|---|---|---|
| `20261223090000_task_repeat` | Thêm 3 cột NULL vào `tasks` (`repeat_rule`, `repeat_until`, `repeat_parent_id` UNIQUE) + enum `TaskRepeat` | Không |
| `20261223120000_push_subscriptions` | Tạo bảng mới `push_subscriptions` | Không |
| `20261223150000_channel_auto_sync` | Thêm 3 cột NULL vào `channels` (`external_id` + UNIQUE theo nền tảng, `last_synced_at`, `sync_error`) và cột `source` (mặc định `MANUAL`) vào `channel_metrics`. Đã gắn ID cho kênh #3, #4, #12, #24 và sửa link kênh #4 thành `facebook.com/congviectothcm` | Không |

Khi gộp vào `main`, Render build chạy `prisma migrate deploy` — sẽ báo "không có migration mới", bình thường.

**Dữ liệu số liệu kênh đã ghi sẵn (nguồn `API`, đã đối chiếu với Meta / YouTube):**
- Facebook #3, #24, #4: đủ **tháng 11** (01–30/11). Kênh #4 có thêm 01/12–22/12 (trước đó chưa từng nhập tay). Kênh #3, #24 có ngày 22/12 (ngày sau tuần nhập tay cuối 15–21/12).
- YouTube #12: một dòng ngày 22/12 (50 người đăng ký, tổng 6.337 lượt xem). Lượt xem theo ngày có từ lần chạy kế tiếp.
- 40 bài đăng đã có ảnh chụp số liệu (`post_metrics`).
- Dòng `MANUAL` cũ (các tuần T12) giữ nguyên. Đối chiếu: lượt xem tuần 1–2 khớp gần như tuyệt đối với số team chép từ Meta.

## 3. Cấu hình cần thêm trên Render (service backend → Environment)

| Biến | Bắt buộc? | Ghi chú |
|---|---|---|
| `VAPID_PUBLIC_KEY` | Chỉ để bật thông báo đẩy | Minh Hùng đã tạo sẵn, gửi riêng (không có trong repo) |
| `VAPID_PRIVATE_KEY` | Chỉ để bật thông báo đẩy | **Bí mật** — không dán vào chat / commit |
| `VAPID_SUBJECT` | Không | `https://mkt-lighthuman.vercel.app` |
| `FACEBOOK_PAGE_TOKENS` | Chỉ để tự lấy số liệu Facebook | **Bí mật** — Minh Hùng gửi riêng. Dạng `<id trang>:<token>,…` (cách tạo: `docs/tu-lay-so-lieu.md` mục 3) |
| `YOUTUBE_API_KEY` | Chỉ để tự lấy số liệu YouTube | **Bí mật** — Minh Hùng gửi riêng |

Thiếu 3 biến này thì thông báo đẩy tự tắt (log `[push] Chưa cấu hình…`), mọi thứ khác chạy bình thường. **Không** đổi khoá sau khi đã có người bật — đổi là mọi thiết bị phải bật lại.

Thiếu `FACEBOOK_PAGE_TOKENS` / `YOUTUBE_API_KEY` thì tự lấy số liệu tự tắt, số liệu vẫn nhập tay như cũ.

Dán giá trị **nguyên một dòng**, không thêm dấu nháy, không xuống dòng. Token Facebook là loại **không hết hạn**, nhưng quyền đọc dữ liệu hết hạn **23/03/2027**: khoảng 09/03 admin nhận thông báo → Minh Hùng (quản trị viên Fanpage) tạo token mới theo `docs/tu-lay-so-lieu.md` mục 3 rồi gửi Bảo thay trên Render. Máy chạy `npm run dev` có khoá trong `.env` cũng tự lấy số — chạy cùng Render vẫn không trùng (khoá theo ngày ở bảng `job_runs`).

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
9. (Sau khi có khoá Facebook / YouTube) Truyền thông → **Kênh**: khối "Tự lấy số liệu" → **Lấy số liệu ngay** → báo "Đã lấy … ngày số liệu kênh"; các kênh đã gắn hiện "Lấy lúc …" và nhãn **Tự động**.

## 5. Đã kiểm chứng trước khi bàn giao

- Test API: **86/86** (thêm CAL-01..04, REV-01..04, REP-01..03, RPT-01..06, PUSH-01..03, SYNC-01..05 — SYNC dùng máy chủ Facebook/YouTube giả `tests/api/support/fake-social.ts`, không gọi mạng thật). Cách chạy khi repo không có `playwright.config.ts`: xem mục Test API trong `CLAUDE.md`.
- Tự lấy số liệu: đã chạy thật với 3 Fanpage + kênh YouTube (4/4 kênh, 40 bài, không bài nào lệch).
- Backend `tsc`, frontend `lint` + `build`, `npm audit --omit=dev --audit-level=critical` (chốt CI) đều qua.
- Chạy thử trên trình duyệt với DB test (không đụng Supabase): lịch, duyệt bài, trang chủ (máy tính / điện thoại / chế độ tối), việc lặp, báo cáo PDF, PWA offline, thông báo đẩy trọn vòng qua FCM thật.

## 6. Còn tồn / lưu ý cho lần sau

- ~~9 lỗ hổng mức high~~ — **đã xử lý** (commit "chore: vá lỗ hổng…"): nâng Socket.IO (engine.io 6.6.13, ws 8.23), react-router 7.18.8; gỡ `exceljs` / `file-saver` (không còn code nào dùng từ commit `c651d9e`). `npm audit --omit=dev --audit-level=high` = 0. Còn vài lỗi **moderate** trong `swagger-jsdoc` (vá cần nâng major, để sau).
- ~~Công tắc "Khi được nhắc tên" / "Nhắc lịch hẹn"~~ — **đã bỏ**: chúng chỉ là trạng thái trong bộ nhớ, không có tác dụng. Điều khiển thật: email (lưu trên server) + thông báo đẩy theo thiết bị.
- ~~Ngày dạng `22-12`~~ — **đã sửa** bằng `formatDayMonth` (`utils/datetime.ts`) ở ghi chú, kanban bài / chiến dịch, biểu đồ chi tiết bài. Đừng dùng `toLocaleDateString('vi-VN', { day, month })` nữa.
- ~~Chunk `vendor` ~760KB tải ở mọi trang~~ — **đã tách**: `vite.config.ts` chỉ giữ `vendor-react`, còn lại để Rollup chia theo trang. Trang chủ tải 1.154 → 553 KB JS (gzip 365 → 180 KB). Đừng thêm lại chunk "vendor" gom tất cả.
- ⚠️ Đừng chạy `npm audit fix --omit=dev`: nó gỡ luôn devDependencies (TypeScript, Prisma CLI…) khỏi `node_modules`. Dùng `npm audit fix` rồi `npm install`.
- Việc lặp **Hằng tháng** ngày 31: lần sau về cuối tháng (31/1 → 28/2) rồi giữ ngày 28 cho các lần tiếp (không "nhớ" ngày 31 gốc).
- ~~`TodayPanel.tsx` không dùng~~ — **đã xoá**.
- iPhone chỉ nhận thông báo đẩy khi đã **cài app ra màn hình chính** (iOS 16.4+) — giới hạn của Apple.
- **Tự lấy số liệu — nhập tay cần biết**: máy ghi theo TỪNG ngày; nhập tay "Tổng tuần" vào ngày cuối tuần cho kênh đã có số máy ⇒ lượt xem **cộng trùng**. Với kênh Facebook đã gắn: thôi nhập tay lượt xem/tương tác. Với YouTube: chỉ nhập tay các dòng máy không lấy được (thời gian xem, lượt xem có tương tác, lượt thích), để trống lượt xem.
- YouTube bằng API key chỉ có **tổng lượt xem + người đăng ký** (lượt xem theo ngày = chênh lệch tổng). Muốn thời gian xem, người đăng ký mới, số các tháng trước → cần YouTube Analytics (chủ kênh đăng nhập Google cấp quyền) — chưa làm.
- "Tương tác" máy lấy = `page_post_engagements` của Meta (gồm cả click) ≈ gấp 2–3 số team từng chép tay → đừng so tương tác tháng máy lấy với tháng nhập tay.
- Tuần 15–21/12 nhập tay lúc 20/12 (trước khi hết tuần) nên thấp hơn thực tế (vd #24: tay 4.544, Meta 6.190). Máy không ghi đè; muốn đúng thì sửa tay dòng 21/12.
- Khoá giả trong test **không được giống khoá thật** (`EAA…`, `AIza…`) — GitGuardian sẽ báo lộ bí mật trên PR.

## 7. Dành cho AI: khi Bảo nhờ "đưa / push / gộp dev/minhhung lên main"

Bảo nhờ là đã đồng ý gộp và push lên `main` — tự làm hết các bước dưới, **chỉ dừng lại hỏi** khi gặp ô ⛔. Nói chuyện với Bảo bằng tiếng Việt, ngắn gọn.

**Bước 1 — Chuẩn bị (chỉ đọc)**
- `git status` phải sạch. Có thay đổi chưa commit → ⛔ hỏi Bảo commit hay cất (`git stash`) trước, không tự xoá.
- `git fetch origin` rồi xem `git log --oneline origin/main..origin/dev/minhhung` (phải thấy các commit ở mục 1) và `git log --oneline origin/dev/minhhung..origin/main` (commit Bảo đã thêm vào `main` sau ngày bàn giao — ghi lại để báo).

**Bước 2 — Gộp**
- `git switch main && git pull --ff-only origin main`
- `git merge --no-ff origin/dev/minhhung -m "Merge dev/minhhung: lịch nội dung, duyệt bài, trang chủ mới, việc lặp lại, báo cáo tháng, PWA, thông báo đẩy, tự lấy số liệu Facebook/YouTube"`
- Có xung đột: giữ thay đổi của **cả hai** bên; tuyệt đối giữ nguyên hai dòng `router.use(authenticateToken, approvedUser);` và `router.use(readOnlyViewer, auditContext);` trong `backend/src/routes/api.ts` (CI kiểm nguyên văn). Không chắc nên giữ bên nào → ⛔ dừng, `git merge --abort`, báo Bảo file + đoạn xung đột.

**Bước 3 — Kiểm tra trước khi push** (đều phải qua; hỏng thì sửa đúng nguyên nhân, không tắt kiểm tra)
- `npm install` (gốc repo) → `cd backend && npx prisma generate && npx tsc --noEmit`
- `cd frontend && npm run lint && npm run build`
- `npm audit --omit=dev --audit-level=critical` (gốc repo — giống chốt CI)
- `cd backend && npx prisma migrate status` (chỉ đọc): phải "up to date" vì migration đã chạy trên Supabase. Báo còn migration chưa áp → ⛔ hỏi Bảo trước khi làm gì.
- Có Docker thì chạy thêm test API (mục Test API trong `CLAUDE.md`). Không có Docker thì ghi rõ "chưa chạy test API" khi báo cáo.
- ⛔ KHÔNG chạy `npm run build` trong `backend` với `.env` thật (nó chạy `prisma migrate deploy` lên Supabase).

**Bước 4 — Push và theo dõi**
- `git push origin main`
- CI: `gh run list --branch main --limit 3` / `gh run watch` — chờ "LightHuman CI" xanh. Đỏ → đọc log, sửa, commit lên `main`, push lại.
- Render tự deploy (~5 phút): gọi `https://mkt-lighthuman.onrender.com/healthz` đến khi ra `{"status":"ok","db":"ok"}`.
- Vercel tự deploy frontend: mở `https://mkt-lighthuman.vercel.app/manifest.webmanifest` phải ra JSON (chứng tỏ bản mới đã lên).
- Tự lấy số liệu (chỉ khi Bảo đã thêm `FACEBOOK_PAGE_TOKENS` / `YOUTUBE_API_KEY` trên Render): đăng nhập web → Truyền thông → Kênh, khối "Tự lấy số liệu" phải hiện 3 Fanpage "token còn hạn" + YouTube đã cấu hình. Log Render khi chạy có dòng `[social-sync] Xong …`. Chưa thêm khoá thì ghi nhắc Bảo trong báo cáo (mục 3). ⛔ Không tự đọc / in giá trị token, không dán token vào chat hay commit.

**Bước 5 — Báo cho Bảo** (mẫu)

> Đã đưa dev/minhhung lên main (commit `<sha>`).
> - CI: ✅ / ❌ (…) · Render `/healthz`: ✅ · Vercel: ✅
> - Kiểm tra trước push: backend tsc ✅, frontend lint + build ✅, audit critical ✅, migrate status: up to date, test API: ✅ N/N | chưa chạy (không có Docker)
> - Có xung đột không: không / có ở … (đã giữ cả hai bên)
> - Việc Bảo cần làm: (1) thêm 3 biến `VAPID_*` và `FACEBOOK_PAGE_TOKENS` / `YOUTUBE_API_KEY` trên Render nếu chưa có (mục 3); (2) thử nhanh 9 bước ở mục 4.

Sau khi gộp xong, **không xoá** nhánh `dev/minhhung` (Minh Hùng còn làm tiếp trên đó).
