# Test API — LightHuman (Playwright)

Bộ test API chạy bằng `@playwright/test`, dùng `request` fixture nên **không mở trình duyệt**. Mỗi lần chạy, test dựng lại một PostgreSQL riêng chạy trên Docker. Test **không bao giờ** chạm vào Supabase thật: `support/env.ts` từ chối mọi URL không phải localhost.

## Chạy

```bash
cd backend
npm run test:api:db        # lần đầu: tạo container Postgres test (cổng 55433)
docker start lh-api-test   # những lần sau, nếu container đang tắt
npm run test:api           # chạy toàn bộ (~25 giây)
npm run test:api:report    # mở báo cáo HTML của lần chạy gần nhất
npx playwright test tasks  # chỉ chạy một file
```

Biến tuỳ chọn:
- `TEST_DATABASE_URL`: mặc định `postgresql://postgres:test@127.0.0.1:55433/lighthuman_test`.
- `TEST_API_PORT`: mặc định `5056`.

## Cách hoạt động

1. `playwright.config.ts` gọi `support/start-server.ts` (khai báo trong mục `webServer`). Script này làm 4 bước:
   - ép các biến môi trường trỏ về DB test, tắt Redis, dùng Storage giả;
   - `DROP SCHEMA public` rồi chạy `prisma migrate deploy` (đúng các migration sẽ lên production);
   - seed 6 tài khoản;
   - khởi động `src/index.ts`.
2. `support/fixtures.ts` cung cấp các tiện ích sau:

   | Tiện ích | Dùng để |
   |---|---|
   | `as('admin' \| 'leader' \| 'userA' \| 'userB' \| 'noPerm' \| 'pending')` | Context đã gắn Bearer token. Mỗi vai trò chỉ đăng nhập 1 lần, vì giới hạn đăng nhập là 8 lần / 15 phút / tài khoản. |
   | `anon` | Context không đăng nhập. |
   | `db` | Đọc thẳng DB test, ví dụ token QR, vì API không trả token. |
   | `expectStatus(res, code)` | Kiểm tra mã trạng thái; khi sai thì in kèm body. |

3. Test chạy tuần tự (`workers: 1`) vì dùng chung một DB. Dữ liệu được đặt tên duy nhất (`uniq()`), nên các test không phụ thuộc thứ tự chạy.

## Kế hoạch test (61 ca)

| Nhóm | File | Ca chính |
|---|---|---|
| Xác thực (AUTH-01…12) | `auth.spec.ts` | Đăng nhập; email hoa/khoảng trắng; 401 giống nhau cho sai mật khẩu và email không tồn tại; tài khoản chờ duyệt → 403; refresh xoay vòng cookie, cookie cũ bị chặn; CSRF ở refresh/logout; logout xoá phiên; đăng ký |
| Phân quyền (PERM-01…05) | `users-permissions.spec.ts` | Route chỉ admin; user không có quyền → 403; quyền mặc định có `customers.view`; leader có `tasks.team` |
| Quản trị user (USER-01…06) | `users-permissions.spec.ts` | Chính sách mật khẩu; `PUT /users` strict (không đổi mật khẩu được); không sửa hồ sơ người khác; đổi quyền có hiệu lực ngay; admin không tự xoá |
| Công việc (TASK-01…13) | `tasks.spec.ts` | Mặc định; validate; việc riêng → 404; assignee sửa nhưng không xoá / giao lại; thông báo; người phối hợp; leader xem cả team; sửa một phần; lọc lịch from/to (kể cả việc chỉ có hạn chót); trễ hạn; xoá hàng loạt; id sai |
| Khách hàng (CUS-01…11) | `customers.spec.ts` | Liên hệ chính tự gán; validate MST/email/website/trường lạ; MST trùng → 409; quyền người phụ trách; chỉ quản lý được giao khách; sửa một phần; tìm theo SĐT/MST; đổi liên hệ chính; không sửa chéo; upload thiếu file; xoá hàng loạt |
| QR (QR-01…07, 10) | `qr-shares.spec.ts` | Số ngày giữa QR = ngày đầu kỳ (không phải ngày tạo); tuần: thứ Hai → Chủ nhật; link công khai trả HTML no-store / DOCX; thu hồi → 404; báo cáo lấy số liệu live; QR kế hoạch chiến dịch |
| Bảo mật (SEC-01…06) | `security.spec.ts` | JSON hỏng → 400 không lộ stack; body > 1MB → 413; CORS allowlist; helmet; 404; id kiểu injection → 400/404 |

Ngoài phạm vi (cố ý): upload file thành công, vì cần Supabase Storage thật; socket realtime; job nhắc việc.

## Nhật ký debug (15/12/2026)

Lần chạy đầu có **58/61 ca pass**. 3 ca fail là do 2 lỗi thật trong code, cả hai đã được sửa:

| # | Phát hiện | Nguyên nhân | Sửa |
|---|---|---|---|
| 1 | Body JSON > 1MB trả **500** thay vì 413 | Handler lỗi chung ở `index.ts` không nhận diện lỗi `entity.too.large` của `express.json` | Ánh xạ lỗi này sang 413 kèm thông báo tiếng Việt |
| 2 | `GET /api/customers/1%20OR%201=1` trả **200** (đọc nhầm sang khách id 1); `/api/tasks/-1` trả 404 thay vì 400; id quá lớn có thể gây 500 | `helpers/parseId.ts` dùng `parseInt` nên `"1 OR 1=1"` → 1, `"-1"` → -1, `"12abc"` → 12 | Chỉ nhận số nguyên dương thuần hoặc dạng `TK-042`, trong khoảng INT của Postgres |

Sau khi sửa: **61/61 pass**.

### Dò bằng Chrome DevTools (frontend thật nối với backend test)

- Payload UI gửi khi tạo QR: `POST /api/team-reports {"period":"DAY","date":"2026-12-17"}`, khớp với test.
- Response có các trường `id, period, start_date, end_date, created_at, created_by, revoked, qr`, và không lộ token.
- Trên luồng UI thật, tạo QR vào ngày 15/12 cho kỳ 17/12: ảnh QR in đúng số **17**.
- Tải lại trang: `POST /api/auth/refresh` → 200, phiên được khôi phục từ cookie.
- Console không có lỗi hay cảnh báo.
- **Còn tồn đọng (UI):** Cài đặt → Thông báo vẫn còn công tắc "Khi được nhắc tên — Ai đó gõ @ tên bạn trong ghi chú", trong khi @mention đã gỡ hẳn.
