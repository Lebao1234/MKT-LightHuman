# Rà soát hiện trạng và spec điều chỉnh — LightHuman

Ngày: 21/12/2026 · Nguồn: 3 lượt kiểm toán chỉ đọc bằng agent `lighthuman-coder` (bảo mật backend, dữ liệu/job backend, frontend); các phát hiện mức High đã được kiểm lại trực tiếp trên code.

**Cách duyệt:** đánh dấu `[x]` vào ô "Duyệt" của từng spec (hoặc ghi "bỏ" / "để sau"), trả lời các câu hỏi ở mục 2. Spec nào được duyệt sẽ làm theo đúng phạm vi và tiêu chí nghiệm thu ghi ở đây; phát sinh ngoài phạm vi sẽ cập nhật spec trước khi code.

---

## 1. Hiện trạng tổng quát

| Kiểm tra | Kết quả |
|---|---|
| `backend: npx tsc --noEmit` | Đạt, 0 lỗi |
| `backend: npx prisma validate` | Đạt |
| `frontend: npm run lint` | Đạt, 0 lỗi 0 cảnh báo (26 chỗ `eslint-disable`) |
| `frontend: npm run build` | Đạt; chunk `vendor` 571 KB (gzip 184 KB) tải ở mọi trang |
| `backend: npm run test:api` (61 test) | Không chạy lại lần này (container test đang tắt; và nên sửa SPEC-01 trước khi chạy) |

**Nền móng tốt, nên giữ:** phiên đăng nhập (token trong bộ nhớ, refresh xoay vòng + phát hiện dùng lại, CSRF, chống dò email); cổng chặn `authenticateToken → approvedUser → readOnlyViewer` ở cấp router; quyền theo đối tượng trong controller; Role/permission đồng bộ 3 nơi; mọi limiter dùng `HybridRateLimitStore`; QR công khai an toàn; schema Prisma có `onDelete` và index có chủ đích; `services/api.ts` chuẩn; mọi trang lazy; lint/tsc sạch.

**Vấn đề chính:** (1) một lỗ hổng nghiệp vụ cho phép đăng bài không qua duyệt; (2) test API có thể gửi mail thật; (3) dữ liệu người trước còn trong cache khi đổi tài khoản cùng tab; (4) job nền có thể gửi trùng/mất mail; (5) file nhạy cảm nằm ở bucket public; (6) nợ kỹ thuật: hai kiểu xử lý lỗi, tàn dư @mention, code chết, bundle nặng, độ phủ test mỏng ngoài 6 module.

Thống kê: **4 High · 22 Medium · ~25 Low**, gom thành 22 spec trong 6 đợt.

---

## 2. Câu hỏi cần bạn quyết (ảnh hưởng spec)

| # | Câu hỏi | Đề xuất của mình |
|---|---|---|
| Q1 | Bài đã **APPROVED** mà owner/người làm sửa nội dung thì có tự đưa về **REVIEW** (chờ duyệt lại) không? | Có — chỉ khi sửa tiêu đề/nội dung/kênh; đổi lịch đăng thì không. |
| Q2 | Chuyển tệp **khách hàng** và **tài liệu bài đăng** sang bucket private + link có hạn (signed URL)? | Có cho khách hàng (hợp đồng, hồ sơ); bài đăng để sau. Avatar, tài nguyên giữ public. |
| Q3 | Người có quyền `media.manage` (không phải admin/leader) có được **giao người phụ trách** kênh/chiến dịch không? | Có — thống nhất với việc họ đã sửa được mọi kênh/chiến dịch. |
| Q4 | Tự đổi email có bắt **nhập mật khẩu hiện tại** không? | Có. |
| Q5 | "Sổ bài đăng" của một kênh có phải tài liệu chung ai có `media.view` cũng sửa được? | Không — chỉ owner kênh, người thực hiện bài của kênh, hoặc quản lý. (Cần bạn xác nhận nghiệp vụ.) |
| Q6 | **Leader** có được vào Trang chủ (Tổng quan truyền thông) không? Hiện chỉ admin và viewer vào được. | Có — leader là quản lý nội dung. |
| Q7 | Tab "Thông báo" trong Cài đặt (công tắc chỉ giữ trong bộ nhớ, không có tác dụng): gỡ hay làm thật? | Gỡ, chỉ giữ thẻ "Email" đã hoạt động thật. |
| Q8 | Số điện thoại trong Hồ sơ (đang lưu localStorage, không lên server): thêm cột `phone` vào DB hay bỏ ô này? | Thêm cột `users.phone` (migration nhỏ). |

---

## 3. Đợt 1 — Khẩn: an toàn dữ liệu và nghiệp vụ

### SPEC-01 · Cách ly mail khỏi test API  `High` — Duyệt: [ ]
- **Vấn đề (BE-TEST-01, đã xác nhận):** `backend/tests/api/support/start-server.ts:22-34` không xoá `BREVO_API_KEY`, `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_REDIRECT_TO`; `.env` máy dev có khoá → test giao việc gửi mail thật tới `*@test.local` (bounce, tốn quota 300/ngày, hại uy tín sender), job nền cũng chạy trong lúc test.
- **Thay đổi:** thêm 4 biến rỗng vào `Object.assign(process.env, …)`; thêm `DISABLE_JOBS=1` khi test và `index.ts` bỏ qua `startTaskReminderJob()` nếu cờ bật.
- **Nghiệm thu:** chạy `npm run test:api` → log chỉ có `[mail] (chưa cấu hình … không gửi)`, không có `[mail] brevo`; 61/61 test đạt.
- **Việc bạn nên làm ngay:** xem Brevo → Transactional → Logs có mail tới `@test.local` không; chưa sửa thì đừng chạy `test:api`.

### SPEC-02 · Chặn đăng bài vượt quy trình duyệt  `High` — Duyệt: [ ]
- **Vấn đề (BE-SEC-01, đã xác nhận):** `PostController.ts:209-226` chỉ chặn `APPROVED`/`PUBLISHED`; user thường đặt `SCHEDULED` rồi `PUBLISHED` → bài "Đã đăng" không qua duyệt.
- **Thay đổi:** người không có quyền duyệt (`isMediaManager`) chỉ được chuyển sang `SCHEDULED` khi trạng thái hiện tại là `APPROVED`/`SCHEDULED`; tạo mới không được đặt `SCHEDULED`/`APPROVED`/`PUBLISHED`. Theo Q1: sửa nội dung bài `APPROVED`/`SCHEDULED` của người không duyệt → trạng thái về `REVIEW`. Dùng `isMediaManager` thay cho kiểm tra chuỗi tay.
- **Hợp đồng:** không đổi endpoint; thêm mã lỗi 403 với thông báo tiếng Việt.
- **Nghiệm thu:** `posts.spec.ts` mới: user tạo bài `SCHEDULED` → 403; `DRAFT → SCHEDULED` → 403; `APPROVED → SCHEDULED → PUBLISHED` → 200; manager mọi chuyển → 200; (Q1) sửa content bài APPROVED → status `REVIEW`.

### SPEC-03 · Xoá cache dữ liệu khi đổi tài khoản  `High` — Duyệt: [ ]
- **Vấn đề (FE-SEC-01, đã xác nhận):** `AuthContext.tsx` (`logout`, session-lost, `login`) không xoá cache TanStack Query; key không chứa user id → người B đăng nhập sau người A trên cùng tab thấy dữ liệu của A tới 5 phút.
- **Thay đổi:** gọi `queryClient.clear()` trong `logout`, handler mất phiên, và trước `setUser` trong `login`. Xoá luôn key localStorage riêng tư (`sid_user_phone`) khi logout (xử lý gốc ở SPEC-21, Q8).
- **Nghiệm thu:** đăng nhập A → mở Việc của tôi → đăng xuất → đăng nhập B: không thấy việc của A, Network có request mới.

### SPEC-04 · Job nền không chạy chồng, không nhắc trùng  `High` — Duyệt: [ ]
- **Vấn đề (BE-JOB-01, đã xác nhận):** `setInterval` 60s không chờ lượt trước; khoá Redis TTL 55s không giải phóng; `runTaskReminderTick` tạo thông báo rồi mới đóng dấu `reminded_at` → hai lượt song song nhắc hai lần.
- **Thay đổi:** cờ `running` trong tiến trình; giành quyền từng việc bằng `updateMany({ where: { id, reminded_at: null } })` trước khi tạo thông báo, lỗi thì trả `reminded_at` về null; giải phóng khoá Redis khi lượt xong.
- **Nghiệm thu:** test gọi `runTaskReminderTick` hai lần bằng `Promise.all` → 1 thông báo; `tsc` đạt.

### SPEC-05 · Viewer và user không thấy nút họ không được dùng  `Medium` — Duyệt: [ ]
- **Vấn đề:** ô soạn ghi chú hiện với viewer (`NoteTimeline.tsx:131-165`, FE-SEC-02); nút "Mã QR" chiến dịch hiện với mọi người dù API chỉ cho admin/leader, lỗi hiện tiếng Anh "Request failed with status code 403" (`CampaignsPage.tsx:75,300`, `CampaignQrModal.tsx:55,100`, FE-UI-01); nút "+ Thêm công việc" chết với viewer (`MyTasksPage.tsx:76`, FE-UI-03).
- **Thay đổi:** ẩn theo `useReadOnly()` / `isManagerRole`; `CampaignQrModal` dùng `withErrorMessage`; chuyển query QR vào hook.
- **Nghiệm thu:** đăng nhập viewer và user thường: không còn các nút trên; lỗi (nếu có) bằng tiếng Việt; lint/build đạt.

---

## 4. Đợt 2 — Bảo mật và phân quyền

### SPEC-06 · Tệp khách hàng sang bucket private (theo Q2)  `Medium` — Duyệt: [ ]
- **Vấn đề (BE-SEC-02):** mọi tệp dùng `getPublicUrl` trên bucket `attachments` → link vĩnh viễn, không cần đăng nhập, không thu hồi được.
- **Thay đổi:** bucket private `customer-files`; DB lưu `path` (migration đổi/thêm cột, script chuyển file cũ); endpoint `GET /customers/:id/documents/:docId/url` kiểm `customers.view` rồi trả signed URL 5 phút; frontend gọi endpoint khi bấm tải.
- **Nghiệm thu:** test: user không có `customers.view` → 403; response không chứa `/object/public/`; file cũ vẫn tải được sau khi chuyển.
- **Rủi ro:** cần chạy migration + script chuyển file trên Supabase thật — sẽ hỏi trước khi chạy.

### SPEC-07 · Quyền `resources.manage` và `media.manage` có tác dụng thật  `Medium` — Duyệt: [ ]
- **Vấn đề (BE-SEC-03):** `AssetController.ts:38,191,367,395,445` chỉ kiểm `isManager` → bật `resources.manage` không có tác dụng; `ChannelController.ts:29`, `CampaignController.ts:98` không cho `media.manage` giao owner (Q3).
- **Thay đổi:** helper `isResourceManager` trong `helpers/permissions.ts`, dùng ở 5 chỗ; theo Q3 cho `isMediaManager` giao owner.
- **Nghiệm thu:** `assets.spec.ts`: user có `resources.manage` sửa/xoá tài nguyên người khác → 200, user thường → 403.

### SPEC-08 · Siết đầu vào và hợp đồng API  `Low/Medium` — Duyệt: [ ]
- Schema id dùng chung thêm `.max(2147483647)` (BE-SEC-05: id lớn → 500).
- Zod cho query `GET /assets`, trường text của `POST /assets/upload`, body `DELETE /note-images` (BE-SEC-06: mảng/kiểu lạ → 500).
- Bulk delete tài nguyên dùng `runBulkDelete`, trả `{ deleted, failed }` (BE-SEC-10); xoá tài liệu bài kiểm `post_id` khớp URL; `DELETE /campaigns/:id` trả 204 không body.
- `/tasks/summary` thêm `requirePermission('tasks.view','tasks.team')` (BE-SEC-12).
- Gom các cụm ghi nhiều bảng vào `$transaction`: người liên hệ chính của khách (`CustomerController.ts:252-277`), `resolveTagIds` dùng `tx` (`PostController.ts:319`), xoá chiến dịch + thông báo (BE-SEC-09, BE-QUAL-02).
- **Nghiệm thu:** test mới cho từng mục trả 400/404/{deleted,failed}; 61 test cũ vẫn đạt.

### SPEC-09 · Thu hẹp dữ liệu lộ ra và chống dò mật khẩu  `Low` — Duyệt: [ ]
- `GET /users`, `/users/:id`: người không phải admin chỉ thấy user đã duyệt, trường tóm tắt (không `permissions`, không người chờ duyệt) (BE-SEC-08).
- Đổi email bắt `currentPassword` (Q4); P2002 → 409 (BE-SEC-11).
- Limiter riêng cho đổi mật khẩu: 10 lần / 15 phút theo user, dùng `HybridRateLimitStore` (BE-SEC-13).
- Swagger `/api-docs` chỉ bật khi `NODE_ENV !== 'production'` hoặc có `ENABLE_API_DOCS=1` (BE-SEC-07).
- "Sổ bài đăng" kiểm quyền theo Q5 (BE-SEC-14).
- **Nghiệm thu:** test tương ứng trong `users-permissions.spec.ts` và `security.spec.ts`.

### SPEC-10 · Header bảo mật cho frontend  `Medium` — Duyệt: [ ]
- **Vấn đề (FE-SEC-04):** `vercel.json` không có CSP, `frame-ancestors`, `Referrer-Policy`, `X-Content-Type-Options`, `Permissions-Policy`.
- **Thay đổi:** thêm block `headers`; CSP cho phép API onrender, `wss` socket, Vercel Speed Insights, Supabase Storage (ảnh). Triển khai trước ở chế độ `Content-Security-Policy-Report-Only` một tuần rồi mới bật thật.
- **Nghiệm thu:** `curl -I` production có đủ header; không có lỗi CSP trong console khi dùng các trang chính.

### SPEC-11 · Cache trạng thái user khi chạy nhiều instance  `Medium` — Duyệt: [ ]
- **Vấn đề (BE-SEC-04):** `invalidateUserStatus` chỉ xoá cache của instance nhận request → khoá tài khoản/đổi mật khẩu trễ tới 60s ở instance khác.
- **Thay đổi:** khi có `REDIS_URL`, phát/nhận pub/sub `user-status:invalidate`; không có Redis giữ như cũ. Ghi rõ vào CLAUDE.md.
- **Ghi chú:** hiện chạy một instance trên Render → có thể **để sau**.

### SPEC-12 · Nâng cấp phụ thuộc có rủi ro  `Medium` — Duyệt: [ ]
- `multer` 1.4.5 → 2.x (CVE DoS 2025); đồng bộ Prisma CLI và `@prisma/client` cùng phiên bản; `@types/node` → 22; `pg` sang `devDependencies`; khai báo `ts-node`; đổi tên package `crm-chat-backend`; thống nhất một `package-lock.json` ở gốc (BE-DEP-01).
- **Nghiệm thu:** `tsc`, test API (upload) đạt; `npm ci` sạch ở gốc.

---

## 5. Đợt 3 — Độ tin cậy dữ liệu, mail và job

### SPEC-13 · Mail có retry và có nhật ký  `Medium` — Duyệt: [ ]
- **Vấn đề (BE-JOB-02):** không retry; `overdue_notified_at` và `job_runs` chốt trước khi gửi → lỗi tạm thời là mất mail; không tra được mail nào đã gửi.
- **Thay đổi:** `sendMail` retry 3 lần (backoff 1s/4s) cho 429/5xx/timeout; bảng `email_logs` (kind, user_id, status, provider_message_id, error, created_at) — **cần migration**; digest ghi trạng thái hoàn tất sau khi gửi.
- **Nghiệm thu:** test đơn vị với fetch giả trả 503 hai lần rồi 201 → gửi thành công, 1 dòng log `sent`.

### SPEC-14 · Truy vấn job không bỏ sót  `Medium` — Duyệt: [ ]
- `taskReminder.ts:48-59`: lọc theo thời điểm nhắc bằng SQL (`start_at - remind_before_minutes * interval '1 minute' <= now`) hoặc `orderBy start_at` + cửa sổ hẹp; `loadOverdue` thêm `orderBy` (BE-JOB-03).
- **Nghiệm thu:** test có 250 việc chưa tới giờ + 1 việc tới giờ → việc tới giờ được nhắc.

### SPEC-15 · Dọn dữ liệu và file mồ côi  `Medium` — Duyệt: [ ]
- Đổi avatar xoá file cũ; xoá user xoá avatar; xoá ghi chú xoá ảnh nhúng (BE-DATA-01).
- Job dọn hằng ngày (chốt bằng `job_runs`): `refresh_sessions` hết hạn/thu hồi > 30 ngày, thông báo đã đọc > 90 ngày; xoá task thì xoá thông báo `ref_type='task'` (BE-DATA-02).
- Script `scripts/storage-orphans.ts` liệt kê (không tự xoá) file không còn bản ghi.
- **Nghiệm thu:** test xoá task không còn thông báo trỏ tới; chạy job dọn trên DB test.

### SPEC-16 · Backup đủ bảng, shutdown sạch  `Medium` — Duyệt: [ ]
- `scripts/backup.ts`: thêm `customers`, `customer_contacts`, `customer_documents`, `channel_documents`, `team_report_shares`, `campaign_plan_shares`, `job_runs`; loại cột `password` khỏi dump (BE-OPS-01).
- `index.ts`: gọi `io.close()` trước `server.close`; `start().catch` + handler `unhandledRejection` (BE-OPS-02).
- **Nghiệm thu:** chạy backup trên DB test có đủ file; `Ctrl+C` dừng dưới 2 giây, exit 0.

### SPEC-17 · Frontend làm mới đúng và báo lỗi đúng  `High/Medium` — Duyệt: [ ]
- Gom query inline (`TasksByDuePage`, `KpisPage`, `KpiPlanDocPage`, `TaskDock`, `CampaignQrModal`, `TeamReportsTab`, `Admin/Dashboard`, `RolesPage`) vào `src/hooks/`, đặt key dưới gốc chung (`['tasks', …]`) và một file bảng query key (FE-DATA-01, FE-QUAL-02).
- Đổi người thực hiện bài invalidate `posts`; lưu số liệu invalidate `monthlyOverview`, `channelSummary` (FE-DATA-03).
- Component `QueryError` có nút "Thử lại", dùng ở các trang đang hiện "rỗng" khi lỗi: Posts, Metrics, MyTasks, TasksByDue, TaskReports, KpiPlanDoc, CampaignDoc, Settings (FE-DATA-02).
- **Nghiệm thu:** đổi hạn task ở `/tasks/by-due` → chuyển nhóm ngay; tắt backend → trang báo lỗi có nút thử lại.

---

## 6. Đợt 4 — Hiệu năng

### SPEC-18 · Giảm tải trang đầu  `High` — Duyệt: [ ]
- `vite.config.ts`: tách `@tiptap/*`, `prosemirror-*`, `qrcode.react` khỏi `vendor` (chỉ tải ở trang Notebook/QR); cập nhật comment exceljs đã lỗi thời (FE-PERF-01).
- Logo: xuất WebP ~2× kích thước hiển thị (< 30 KB), `BrandMark` chỉ render ảnh của theme hiện tại (FE-PERF-02 — hiện tải 2,4 MB ảnh ở mọi trang).
- Backend: sort bài theo views bằng một truy vấn SQL; index trgm cho `content`; `PostController` gọi `invalidateReportCache` sau khi ghi (BE-PERF-01/02).
- **Nghiệm thu:** build: `vendor` < 250 KB; màn Login tổng ảnh < 50 KB, JS gzip giảm ≥ 40%.

---

## 7. Đợt 5 — Dọn dẹp và chất lượng code

### SPEC-19 · Gỡ tàn dư @mention / chat / Mongo  `Medium` — Duyệt: [ ]
- Frontend: gỡ `react-mentions`, `@types/react-mentions`; gỡ key `mention` trong `lib/notificationPreferences.ts`, nhánh `type === 'mention'` ở `GlobalToast.tsx`, `NotificationBell.tsx`; `n._id` trong `SocketContext.tsx`; comment chat/@mention (FE-QUAL-01).
- Theo Q7: gỡ tab "Thông báo" giả (`NotificationsTab`, mục trong `AccountSidebar`) (FE-UI-02).
- Backend: `Notification.type` đổi default `"mention"` → `"system"` (**migration nhỏ**); xoá comment cột QR cũ trong `schema.prisma:40-43` (BE-DATA-03).
- **Nghiệm thu:** `grep -ri mention frontend/src backend/src` chỉ còn dòng ghi chú "đã gỡ"; lint/build/tsc đạt.

### SPEC-20 · Thống nhất xử lý lỗi backend  `Medium` — Duyệt: [ ]
- **Vấn đề (BE-QUAL-01):** Task, User, Asset, Notification, NoteImage, Auth, Admin controller tự try/catch trả 500 chung → P2002/P2025 không thành 409/404, code lặp.
- **Thay đổi:** chuyển dần sang `h()` + `HttpError`, **mỗi controller một commit**, thứ tự Task → Asset → User → còn lại. Không đổi hợp đồng ngoài mã lỗi 500 → 409/404 có thông báo tiếng Việt. Gỡ `any` ở `AssetController.ts:40,42`.
- **Nghiệm thu:** sau mỗi controller: test cũ đạt + 1 test mã lỗi mới.

### SPEC-21 · Dọn code chết, phụ thuộc, kiểu, giao diện  `Low` — Duyệt: [ ]
- Xoá 6 file không ai import (~368 dòng): `Button/Button.tsx`, `TaskDonutChart.tsx`, `reports/TodayPanel.tsx`, `constants/notes.ts`, `hooks/useIsMobile.ts`, `services/noteImages.ts` (FE-QUAL-03).
- Gỡ `exceljs`, `file-saver`, `@types/exceljs`, `@types/file-saver`, `@types/react-router-dom`, `autoprefixer` (FE-DEP-01).
- Token `--color-success` thay `emerald-*` hardcode (`KpisPage.tsx`) (FE-UI-04); `aria-label` nút đóng `ResourceModal.tsx:221` (FE-A11Y-01).
- Kiểu: `role: Role` union, bỏ `avatarUrl` trùng, số liệu `number | string`; gỡ `any` còn lại (FE-TYPE-01, FE-QUAL-05).
- Định dạng ngày luôn truyền `timeZone: 'Asia/Ho_Chi_Minh'` (FE-I18N-01).
- `api.ts`/`SocketContext.tsx`: production thiếu `VITE_API_URL` thì báo lỗi rõ thay vì về localhost; bổ sung biến vào `.env.example` (FE-CFG-01).
- Số điện thoại theo Q8: cột `users.phone` (migration) hoặc bỏ ô (FE-SEC-03).
- Theo Q6: thêm leader vào `/` và sidebar; sửa comment "chỉ Admin" (FE-ROUTE-01).
- Tách file lớn khi đụng tới: `KpisPage.tsx` (1176 dòng), `NotebookWorkspace.tsx`, `useMedia.ts` (FE-QUAL-04) — **không** refactor riêng nếu không có lý do.
- **Nghiệm thu:** lint/build đạt; kích thước build không tăng.

### SPEC-22 · Tài liệu khớp code  `Low` — Duyệt: [ ]
- `README.md` viết lại (còn Chat, MongoDB); `docs/database-erd.html` thêm `channel_documents`, `job_runs`, vai trò `viewer`; `docs/architecture-diagram.html` thêm `viewer`; `.env.example` thêm `MAIL_LOGO_URL`, `DISABLE_JOBS` (BE-DOC-01).
- `.claude/agents/lighthuman-coder.md`: Role thêm `viewer` + `readOnlyViewer`; ghi chú quyền ghi chú (`NoteController.ts:16`) (BE-SEC-15).

---

## 8. Đợt 6 — Mở rộng test API (chạy song song các đợt)

| File test mới | Nội dung |
|---|---|
| `posts.spec.ts` | quy trình duyệt (SPEC-02), quyền owner/assignee/manager, bulk delete |
| `viewer.spec.ts` | duyệt mọi route ghi trong `routes/api.ts` → viewer nhận 403; whitelist cá nhân vẫn 200 |
| `assets.spec.ts` | `resources.manage` (SPEC-07), upload validate (SPEC-08) |
| `campaigns-channels.spec.ts` | quyền sửa/giao owner, QR chỉ admin/leader, Sổ bài đăng (Q5) |
| `jobs.spec.ts` | gọi trực tiếp `runTaskReminderTick` / `runOverdueTick` / `runOverdueDigestTick` với `now` giả: không trùng, đúng giờ 8h–11h, opt-out email |
| `notifications.spec.ts` | đọc/đánh dấu, email preferences |

Điều kiện: SPEC-01 xong trước. **Nghiệm thu:** toàn bộ test đạt, thời gian chạy < 90 giây.

---

## 9. Thứ tự đề xuất

1. **Đợt 1** (SPEC-01 → 05) — nhỏ, rủi ro thấp, giá trị cao; làm ngay sau khi duyệt.
2. **Đợt 6** phần `posts` + `viewer` song song để khoá lại hành vi.
3. **Đợt 2, 3** theo câu trả lời Q2–Q5, Q8.
4. **Đợt 4, 5** khi rảnh; SPEC-20 làm cuốn chiếu.

Mỗi spec: `cd backend && npx tsc --noEmit` (+ `npx prisma validate` nếu đổi schema, + `npm run test:api`) và `cd frontend && npm run lint && npm run build`. Migration chỉ áp lên Supabase thật sau khi bạn đồng ý từng lần.
