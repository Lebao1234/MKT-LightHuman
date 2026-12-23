# Tự lấy số liệu kênh (Facebook / YouTube)

Mỗi sáng **7h (giờ VN)** máy chủ tự lấy số liệu của các kênh Facebook / YouTube đã điền **"ID trên nền tảng"**:

- **Số liệu kênh** theo **từng ngày** (`channel_metrics`, nguồn `API`).
- **Số liệu từng bài** có link Facebook / YouTube, đăng trong 90 ngày gần đây (`post_metrics`, mỗi ngày một ảnh chụp).

Quản lý (admin, leader, người có quyền `media.manage`) có nút **"Lấy số liệu ngay"** ở trang **Truyền thông → Kênh**.

Code nằm ở `backend/src/helpers/socialSync/`, `jobs/socialSync.ts` và `controllers/SocialSyncController.ts`. Test nằm ở `backend/tests/api/social-sync.spec.ts`, chạy với máy chủ Facebook/YouTube giả `tests/api/support/fake-social.ts`.

## 1. Cấu hình (backend `.env` / Render → Environment)

| Biến | Giá trị | Ghi chú |
|---|---|---|
| `FACEBOOK_PAGE_TOKENS` | `<id trang>:<token trang>,<id trang>:<token trang>,…` | Token **TRANG**, loại không hết hạn (mục 3) |
| `YOUTUBE_API_KEY` | `AIza…` | Khoá Google Cloud, chỉ bật "YouTube Data API v3" (mục 2) |

- Thiếu cả hai thì tính năng tự tắt, số liệu vẫn nhập tay / CSV như cũ.
- Khoá **không bao giờ** lưu vào database, không trả ra API, không in ra log.
- Đổi biến trên Render thì backend tự khởi động lại, không cần làm gì thêm.

**Gắn kênh:** vào **Kênh → Sửa → "Tự lấy số liệu — ID trên nền tảng"**.
- Facebook: chọn Fanpage trong danh sách (chỉ hiện những trang đã có token).
- YouTube: dán mã kênh dạng `UC…`.

Mỗi Fanpage / kênh YouTube chỉ gắn được với **một** kênh.

## 2. Tạo khoá YouTube (làm một lần)

1. Vào https://console.cloud.google.com, tạo dự án.
2. Vào **APIs & Services → Library**, bật **YouTube Data API v3**.
3. Vào **Credentials → + Create credentials → API key**:
   - **API restrictions**: chọn *Restrict key*, tích *YouTube Data API v3*;
   - **Application restrictions**: chọn *None*, vì IP của Render thay đổi.
4. Copy khoá `AIza…`, dán vào `YOUTUBE_API_KEY`.

Hạn mức miễn phí là 10.000 đơn vị/ngày; mỗi lượt đồng bộ chỉ dùng vài đơn vị.

**Mã kênh:** vào YouTube Studio → **Cài đặt → Kênh → Cài đặt nâng cao** → *Mã kênh* (`UC…`).

## 3. Tạo / làm mới token Facebook (khoảng 5 phút; giao diện tiếng Việt)

**Ai làm được:** tài khoản Facebook là **quản trị viên đầy đủ** của các Fanpage, và **có quyền với app "LightHuman Số liệu"** trên developers.facebook.com.

1. Vào https://developers.facebook.com, chọn **Công cụ → Trình khám phá API Graph**.
2. Ở cột phải:
   - **Ứng dụng Meta**: chọn *LightHuman Số liệu*;
   - **Người dùng hoặc Trang**: chọn *Lấy mã truy cập người dùng*;
   - **Quyền**: thêm `pages_show_list`, `pages_read_engagement`, `read_insights`.
3. Bấm **Tạo mã truy cập**. Khi được hỏi, tích **đủ các Fanpage**, rồi bấm Cho phép.
4. Copy chuỗi `EAA…`. Vào **Công cụ → Trình gỡ lỗi mã truy cập**, dán vào, bấm **Gỡ lỗi**, rồi **Gia hạn mã truy cập**. Copy **token mới**.
5. Quay lại Trình khám phá API Graph, **dán token mới vào ô "Mã truy cập"** thay cho token cũ.

   > ⚠️ Hay quên bước này. Quên thì token trang sẽ hết hạn sau khoảng 1 giờ.

6. Gõ `me/accounts?fields=id,name,access_token` vào ô cạnh chữ **GET**, rồi bấm **Gửi**.
7. Ghép kết quả thành **một dòng**: `id:access_token` của từng trang, cách nhau dấu phẩy. Dán dòng đó vào `FACEBOOK_PAGE_TOKENS` (Render và `backend/.env`).
8. Kiểm tra: dán từng token trang vào Trình gỡ lỗi, dòng **Hết hạn** phải ghi **Không bao giờ**.

**Gia hạn định kỳ:**
- Token trang không hết hạn, nhưng Meta bắt **xác nhận lại quyền đọc dữ liệu khoảng mỗi 90 ngày**.
- Hệ thống **báo admin trước 14 ngày** qua chuông thông báo và trang Kênh. Lúc đó làm lại các bước trên.
- Token bị thu hồi khi người tạo đổi mật khẩu Facebook hoặc thôi làm quản trị viên trang. Khi đó trang Kênh báo "Lỗi tự lấy"; làm lại các bước trên là xong.

## 4. Máy lấy những gì

| Nền tảng | Số liệu kênh (mỗi ngày) | Số liệu bài |
|---|---|---|
| Facebook | Người theo dõi (`page_follows`), người theo dõi mới, lượt xem (`page_media_view`), tương tác (`page_post_engagements`), lượt xem video ≥ 3 giây, lượt xem trang | Lượt xem, reaction, bình luận, chia sẻ, click |
| YouTube | Người đăng ký, lượt xem trong ngày, tính bằng **chênh lệch tổng lượt xem** giữa hai lần lấy | Lượt xem, thích, bình luận |

**Không lấy được** (vẫn nhập tay nếu cần):
- Facebook: thời gian xem, tách nguồn tự nhiên / quảng cáo, người xem (unique), tiếp cận. Meta đã bỏ nhóm "impressions / reach" của Trang từ 2025–2026.
- Nhóm Facebook: Meta đóng API cho Nhóm từ 2024.
- LinkedIn, TikTok, Zalo.

Meta đổi tên chỉ số thì sửa bảng `PAGE_METRICS` / `POST_METRICS` trong `helpers/socialSync/facebook.ts`. Chỉ số nào bị Meta bỏ thì máy tự bỏ qua (có log cảnh báo), các số còn lại vẫn về bình thường.

## 5. Quy tắc dữ liệu (đọc trước khi sửa code)

1. **Không ghi đè số người nhập.** Dòng có nguồn `MANUAL` / `CSV` giữ nguyên: câu ghi dùng `ON CONFLICT … WHERE source = 'API'`. Người sửa tay một ngày máy đã lấy thì ngày đó thành `MANUAL`, máy không đụng tới nữa.
2. **Không cộng trùng với số tuần nhập tay.** Số tuần cũ được ghi vào **một ngày** (07, 14, 21…), nên máy chỉ ghi các ngày **sau** ngày nhập tay gần nhất của kênh đó.
   - Kênh đã bật tự lấy thì **đừng nhập tổng tuần** lượt xem / tương tác / người theo dõi nữa. Form nhập tay và nhập CSV đều có cảnh báo việc này.
   - Chỉ nhập những chỉ số máy không lấy được.
3. **Lấy lại 3 ngày gần nhất** mỗi lượt: Facebook chốt số theo giờ Thái Bình Dương và còn cập nhật muộn. Kênh mới gắn thì máy lấy lùi tối đa 30 ngày.
4. **Ngày của số Facebook là ngày theo giờ Thái Bình Dương** (giá trị ngày D có `end_time` = D+1), lệch giờ VN 14–15 tiếng. Đây là giới hạn của Meta.
5. **YouTube:**
   - Server nghỉ vài ngày thì phần chênh lệch dồn vào ngày được ghi, không chia đều.
   - Lần đầu lấy chưa có lượt xem theo ngày.
   - Số người đăng ký trên 1.000 bị YouTube làm tròn.
6. **Việc ghi dùng `prismaBase`** (không ghi nhật ký hoạt động): đây là dữ liệu máy lấy, giống job nền.
7. **Chạy một lần mỗi ngày:** bảng `job_runs` chốt lượt chạy (khoá `social-sync`), nên nhiều instance cũng không chạy trùng. Nút "Lấy ngay" có thời gian chờ 1 phút.
