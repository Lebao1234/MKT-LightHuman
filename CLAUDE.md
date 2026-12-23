# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Tổng quan

LightHuman: hệ thống nội bộ cho đội Truyền thông (Media) — quản lý kênh, chiến dịch, bài đăng, số liệu, công việc/lịch, ghi chú, kho tài nguyên, thông báo realtime. Chat nội bộ và MongoDB **đã bỏ hoàn toàn** — đừng thêm lại. Monorepo npm workspaces (`backend`, `frontend`), Node `22.15.0` (xem `.nvmrc`). UI, thông báo lỗi và comment đều bằng **tiếng Việt** — giữ nguyên quy ước này.

Quy trình code (Spec-Driven) và toàn bộ rào chắn bảo mật/phân quyền/rate-limit gom ở agent `.claude/agents/lighthuman-coder.md`; `.claude/rules/` là bản tóm tắt luôn bật, `.claude/skills/` là kỹ thuật chuyên sâu.

**Được nhờ đưa / gộp nhánh `dev/minhhung` lên `main`**: làm theo mục 7 của `docs/ban-giao-dev-minhhung.md` (tự làm đủ các bước, chỉ dừng hỏi ở các điểm ⛔, xong thì báo lại theo mẫu).

Lưu ý: `README.md` đã lỗi thời (còn mô tả module CRM/Customer cũ đã bị gỡ ở commit `960cfd2` — bảng khách hàng hiện tại là thiết kế mới, xem `schema.prisma` — và tham chiếu `DATABASE_SETUP.md` không tồn tại). Hãy tin code hơn README.

## Lệnh thường dùng

Chạy từ thư mục gốc:
- `npm run dev` — chạy đồng thời backend (`:5000`, ts-node-dev) và frontend (`:5173`, Vite)
- `npm run build` — build backend rồi frontend
- `npm run backup` — chạy `backend/scripts/backup.ts`: xuất MỌI bảng schema public ra JSON trong `.backups/` (đọc danh sách bảng từ `information_schema`, bỏ `refresh_sessions`). Bản sao lưu khôi phục được (pg_dump, mã hoá) chạy mỗi đêm trên GitHub Actions — xem `docs/backup-restore.md`.

Backend (`cd backend`):
- `npm run prisma:generate` — sinh Prisma Client (cần chạy sau khi sửa `schema.prisma` hoặc mới clone)
- `npm run prisma:migrate` — `prisma migrate dev` (tạo/áp dụng migration ở local)
- `npm run seed` — tạo admin đầu tiên từ `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME`
- `npm run build` — **`prisma generate && prisma migrate deploy && tsc`**: build sẽ áp migration lên DB trỏ bởi `DIRECT_URL`, đừng chạy bừa với env production.

Frontend (`cd frontend`): `npm run lint` (ESLint), `npm run build` (`tsc -b && vite build`).

Test API (Playwright, không mở trình duyệt) ở `backend/tests/api/` — xem README ở đó: `npm run test:api:db` (tạo Postgres test Docker cổng 55433, một lần) rồi `npm run test:api` trong `backend`. Test xoá sạch và dựng lại DB test mỗi lần chạy, từ chối mọi DB không phải localhost — không bao giờ trỏ vào Supabase. `backend/playwright.config.ts` hiện không có trong repo: muốn chạy thì lấy tạm bản cũ `git show 3153c57:backend/playwright.config.ts > playwright.tmp.config.ts` rồi `npx playwright test -c playwright.tmp.config.ts` (xoá file tạm sau khi chạy). Frontend chưa có test: kiểm tra bằng `tsc`/lint và chạy thử app.

## Môi trường

Sao chép `backend/.env.example` và `frontend/.env.example` (file `*.env` bị gitignore). Điểm cần biết:
- `JWT_SECRET` ≥ 32 ký tự, nếu không backend `process.exit(1)` ngay khi khởi động.
- `DATABASE_URL` (pooler 6543, runtime) khác `DIRECT_URL` (5432, Prisma migrate).
- `REDIS_URL` tuỳ chọn — chỉ cần khi chạy nhiều instance (Socket.io adapter cho thông báo, khoá job nhắc việc, rate-limit chung). Không có thì mọi thứ chạy ở chế độ một instance.
- `COOKIE_SAMESITE` (`lax` khi cùng site, `none` khi frontend/API khác domain).
- Frontend: `VITE_API_URL` (có hậu tố `/api`) và `VITE_SOCKET_URL` (không có `/api`) — kênh thông báo realtime.
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` tuỳ chọn — bật thông báo đẩy (Web Push). Thiếu thì thông báo đẩy tự tắt, mọi thứ khác chạy bình thường. Đổi khoá = mọi thiết bị phải bật lại.
- `FACEBOOK_PAGE_TOKENS` (`<id trang>:<token>,…`) / `YOUTUBE_API_KEY` tuỳ chọn — tự lấy số liệu kênh mỗi sáng 7h. Thiếu thì tự tắt. Cách tạo / gia hạn token: `docs/tu-lay-so-lieu.md`.

## Kiến trúc

### Backend — lưu trữ
Express 4 + Socket.io, khởi động trong `backend/src/index.ts` (`connectAllDatabases` → `initSocket` → `startTaskReminderJob` → mount route).
- **PostgreSQL (Prisma, `prisma/schema.prisma`)**: dữ liệu nghiệp vụ có quan hệ — User, Channel, Campaign, Post (+assignees/tags/documents/metrics), Exchange (ghi chú timeline, không còn @mention/tag tên), Task, Asset, Customer (+contacts/documents), `Notification`, `RefreshSession`, `PushSubscription` (thiết bị nhận thông báo đẩy — bảng kỹ thuật, dùng `prismaBase`). Số liệu (views, reach…) là `BigInt`; `index.ts` đã đặt `json replacer` để serialize — không tự `JSON.stringify` BigInt.
- **Supabase Storage**: file upload (multer giữ file trong RAM, tối đa 10MB, nên có `uploadLimiter` riêng — thêm route upload mới thì thêm vào `UPLOAD_PATHS` ở `index.ts`).

Luồng request: `routes/api.ts` → `authenticateToken` + `approvedUser` áp ở cấp router (mọi route dưới `/api`) → `readOnlyViewer` + `auditContext` (cũng ở cấp router; CI kiểm tra đúng nguyên văn hai dòng `router.use(...)` này — đừng gộp/đổi) → `validate({ body/query: zodSchema })` (schemas trong `src/schemas/`, Zod 4) → controller. `routes/authRoute.ts` tách riêng (login/register/refresh/logout) với rate-limit riêng.

Quy ước controller mới (module Media): bọc bằng `asyncHandler` (alias `h`), ném `HttpError`/`forbidden`/`notFound` từ `helpers/http.ts`; handler lỗi tập trung ở cuối `index.ts` map sang `{ error }` (cả lỗi Prisma, multer, CORS). Các controller cũ (User, Task, Asset…) còn tự try/catch.

### Xác thực & phiên (`helpers/session.ts`, `middlewares/auth.ts`)
- Access token JWT 15 phút, **chỉ chứa `id`**; frontend giữ trong biến bộ nhớ (không localStorage).
- Refresh token là cookie httpOnly (`lh_rt`, path `/api/auth`), xoay vòng mỗi lần dùng, lưu băm ở PostgreSQL (`refresh_sessions`).
- `approvedUser` điền `role/name/email` từ DB qua `userStatusCache` (đệm 60s trong bộ nhớ). Khi đổi duyệt/vai trò/xoá user phải gọi `invalidateUserStatus`, nếu không thay đổi trễ tới 60s. Đổi mật khẩu vô hiệu mọi token có `iat` < `password_changed_at`.
- `/auth/refresh` và `/auth/logout` dùng cookie nên có chống CSRF (`middlewares/csrf.ts`: allowlist Origin + header `X-Requested-With`). Allowlist CORS ở `config/cors.ts` (lấy từ `FRONTEND_URL`, phân tách bằng dấu phẩy).
- Rate limit (`index.ts`) dùng `HybridRateLimitStore` (Redis nếu có, không thì bộ nhớ); API nghiệp vụ khoá theo user id đã xác minh chữ ký, không theo IP.

### Phân quyền (đọc kỹ trước khi sửa route)
Role enum `admin | leader | user | viewer` — phải đồng bộ giữa `schema.prisma`, `backend/src/helpers/permissions.ts` và `frontend/src/constants/roles.ts`.
- `viewer` (Ban lãnh đạo): CHỈ XEM mọi thứ của team (`VIEWER_PERMISSIONS`), không nhận email. Mọi thao tác ghi bị chặn tập trung ở middleware `readOnlyViewer` (`middlewares/auth.ts`, gắn ở cấp router) — route ghi mới tự bị chặn; chỉ mở thêm vào whitelist ở đó nếu là thao tác cá nhân. Frontend ẩn nút ghi qua `useReadOnly()`.
- `admin`: quản trị tài khoản (duyệt/tạo/xoá user, đổi vai trò) + toàn quyền nội dung.
- `leader`: toàn quyền nội dung của team, **không** quản trị tài khoản. `isManager` = admin hoặc leader.
- `user`: sửa nội dung mình sở hữu/được giao.
- Quyền sửa/xoá Media **không nằm ở route** mà trong controller qua `helpers/permissions.ts` (`assertCanEditPost`, `assertCanDeletePost`…): người thực hiện (`post_assignees`) được sửa nhưng không được xoá bài; `owner_id = null` (người tạo bị xoá) thì chỉ quản lý còn quyền. Route chỉ dùng `authorizeRoles(['admin'])` cho quản trị user.
- **Quyền với Khách hàng** (`CustomerController.ts` + `assertCanEditCustomer`): cần `customers.view` để xem/thêm (có trong quyền mặc định của `user`; admin có thể tắt riêng từng người); sửa/xoá khách, người liên hệ, file: người phụ trách hoặc quản lý (admin, leader, `customers.manage`). Chỉ quản lý được giao khách cho người khác.
- **Duyệt bài**: `POST /posts/:id/review` (`decision: approve | return`, trả lại bắt buộc `comment`) chỉ cho `isMediaManager`; chỉ đổi khi bài còn `REVIEW` (`updateMany` có điều kiện → người bấm sau nhận 409); ghi một Exchange vào timeline và báo người phụ trách + người thực hiện (thông báo loại `review`). Bài chuyển sang `REVIEW` thì báo người duyệt.
- **Quyền với Task** (`TaskController.ts`, không nằm ở route): người thường chỉ thấy việc mình tạo / được giao / cộng tác; sửa nếu là owner hoặc assignee; xoá nếu là owner. Ai có quyền `tasks.team` (admin, leader có sẵn; user phải được bật) thì xem/sửa/xoá việc của cả team. Báo cáo QR team (`TeamReportController`, chỉ admin) cũng đọc việc của mọi thành viên.

### Nghiệp vụ mới cần nhớ
- **Việc lặp lại** (`helpers/taskRepeat.ts`): Task có `repeat_rule` (DAILY | WEEKDAYS | WEEKLY | MONTHLY), `repeat_until`, `repeat_parent_id` (UNIQUE). Chỉ khi PUT chuyển sang `DONE` từ trạng thái khác mới sinh lần kế tiếp (dời start/end/due cùng khoảng, giờ VN; xong trễ thì nhảy tới mốc chưa qua); UNIQUE + bắt P2002 nên không sinh trùng. Việc lặp bắt buộc có `start_at` hoặc `due_at`. PUT trả thêm `next_occurrence`.
- **Lịch nội dung**: `GET /posts` có `cal_from`/`cal_to` (ngày dự kiến | ngày đăng | hạn duyệt trong khoảng) và `unscheduled=true`; kéo thả chỉ PUT `scheduled_at` (`components/Media/PostCalendar.tsx`, `?view=calendar`).
- **Tự lấy số liệu** (`helpers/socialSync/`, `jobs/socialSync.ts`, `/social-sync/status|run`): kênh có `external_id` (ID Fanpage / mã kênh `UC…`) được máy ghi `channel_metrics` THEO NGÀY (`source = API`) + ảnh chụp `post_metrics` từ link bài. Máy KHÔNG ghi đè dòng `MANUAL`/`CSV` (`ON CONFLICT … WHERE source = 'API'`) và chỉ ghi các ngày SAU ngày nhập tay gần nhất (số tuần nhập tay nằm ở một ngày → tránh cộng trùng). Nhập tay vào một ngày máy đã lấy ⇒ ngày đó thành `MANUAL`. Token chỉ ở env, không lưu DB / không trả API. Test dùng máy chủ giả `tests/api/support/fake-social.ts` (URL thay thế chỉ có hiệu lực khi `NODE_ENV=test`). Chi tiết: `docs/tu-lay-so-lieu.md`.
- **Báo cáo**: `GET /reports/overview` nhận `month=YYYY-MM` (tháng đã qua so với TRỌN tháng trước); `/reports/monthly-overview` mở cho mọi người có `media.view`. Trang `/reports/monthly` in A4 bằng portal `.print-only` ngoài `#root` + `.paper` (luôn nền sáng) — xem index.css.

### Nhật ký hoạt động (`helpers/audit.ts`)
- `prisma` trong `config/db.ts` là client ĐÃ GẮN Prisma extension `withAudit`: mọi create/update/upsert/delete/…Many trên model trong `AUDITED_MODELS` tự ghi vào bảng `audit_logs` (ai, hành động, đối tượng, `{field: [trước, sau]}`). Controller không gọi gì thêm. Thêm model nghiệp vụ mới → thêm vào `AUDITED_MODELS` (và `AUDIT_ENTITY_LABEL` ở `frontend/src/types/audit.ts`).
- Chỉ ghi khi có ngữ cảnh request (middleware `auditContext`, request ghi đã đăng nhập) và request kết thúc với status < 400; job nền / script / seed không ghi. Trường nhạy cảm (`pass|token|secret|hash`) chỉ ghi `[đã ẩn]`.
- `prismaBase` = client gốc KHÔNG ghi nhật ký: chỉ dùng cho việc kỹ thuật (đọc/ghi `audit_logs`, health check, script). Code nghiệp vụ luôn dùng `prisma`.
- Kiểu tham số transaction: dùng `TxClient` từ `config/db.ts`, KHÔNG dùng `Prisma.TransactionClient` (client đã gắn extension có kiểu khác).
- Xem qua `GET /api/audit-logs` (admin, leader, viewer) và trang `/admin/activity`. Giữ 365 ngày (`jobs/auditRetention.ts`, dọn mỗi ngày một lần qua `job_runs`).

### Realtime & job nền
- `sockets/socketManager.ts`: Socket.io (có Redis adapter khi có `REDIS_URL`), **chỉ** dùng để đẩy thông báo (`sendRealtimeNotification`) vào room `user:{id}` (bắt tay bằng JWT). Không còn chat, không còn trạng thái online. Notification lưu PostgreSQL rồi đẩy qua socket; `sendRealtimeNotification` đồng thời gửi **thông báo đẩy** (`helpers/webPush.ts`) tới mọi thiết bị đã bật của người nhận — thêm loại thông báo mới cứ gọi hàm này là có đủ chuông + toast + push. Endpoint đăng ký chỉ nhận HTTPS tới push service chính thức (chặn SSRF, `schemas/notification.ts`); `readOnlyViewer` cho phép Ban lãnh đạo gọi `/push/*` của chính mình. @mention đã gỡ hẳn (bảng `note_mentions` đã drop ở migration `20261215110000`) — đừng thêm lại.
- `GET /healthz` (ngoài `/api`, không rate-limit, kết quả đệm 15s): kiểm tra cả DB. `.github/workflows/keep-alive.yml` gọi nó mỗi 10 phút để Render gói Free không ngủ (cần biến repo `BACKEND_URL`); `.github/workflows/db-backup.yml` sao lưu mỗi đêm (cần secret `BACKUP_DATABASE_URL`, `BACKUP_PASSPHRASE`).
- `jobs/taskReminder.ts`: tick mỗi 60s nhắc trước giờ bắt đầu task; giành khoá Redis (`acquireJobLock`) để nhiều instance không nhắc trùng. Giờ hiển thị theo `Asia/Ho_Chi_Minh` (`helpers/vnTime.ts`).
- Graceful shutdown ngắt Prisma, Redis (timeout cứng 10s).

### Frontend (React 19 + Vite + Tailwind 4)
- `src/services/api.ts`: axios client duy nhất. Interceptor tự gọi `/auth/refresh` khi 401 rồi gửi lại request một lần; gom các lần refresh đồng thời và dùng Web Locks giữa các tab (409 = tab khác vừa xoay cookie → thử lại). Không tự tạo axios instance khác cho API có xác thực.
- Provider lồng nhau trong `App.tsx`: Theme → Auth → Socket (thông báo: chuông + toast) → Sidebar. Mọi trang (trừ Login/Register) là `lazy()` chunk riêng; thêm trang mới theo cùng cách và bọc `PrivateRoute allowedRoles={...}`. Trang chủ `/` là **Bảng điều hành** (`pages/Executive/ExecutiveDashboardPage.tsx`) cho mọi người có quyền `media.view` — kể cả tiến độ từng người (team chọn minh bạch, nên `/reports/monthly-overview` không còn giới hạn quản lý); `/dashboard`, `/reports`, `/executive` là alias giữ link cũ. Hiệu ứng mở trang dùng `.animate-rise` / `.animate-draw` / `.animate-grow-x` (index.css) + `AnimatedCounter`, tự tắt khi bật giảm chuyển động.
- Data fetching: TanStack Query (`lib/react-query.ts`, hooks trong `src/hooks/`). Zustand chỉ còn dùng ở `lib/notify.ts`. Kiểu dữ liệu dùng chung ở `src/types/`.
- Triển khai frontend trên Vercel (`vercel.json`: SPA rewrite + cache assets; `sw.js` và manifest không cache).
- **PWA** (`public/manifest.webmanifest`, `public/sw.js`, `lib/pwa.ts`, `lib/push.ts`): service worker chỉ đăng ký ở bản build. Quy tắc `sw.js`: KHÔNG BAO GIỜ đụng `/api/*`; điều hướng luôn lấy mạng trước (mất mạng → `offline.html`); chỉ `/assets/*` và vài file lưu sẵn là lấy bộ đệm trước. Sửa `sw.js` thì đổi `VERSION` nếu cần dọn bộ đệm cũ.
- Sidebar: `NavChild.activeCheck(pathname, search)` — dùng `search` khi hai mục cùng trang (Bài đăng / Lịch nội dung).
