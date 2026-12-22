# Sao lưu & khôi phục cơ sở dữ liệu

## Có những bản sao lưu nào

| Loại | Chạy khi nào | Định dạng | Dùng để |
|---|---|---|---|
| **Tự động hằng đêm** (`.github/workflows/db-backup.yml`) | 02:00 giờ VN mỗi ngày, hoặc bấm *Run workflow* | `pg_dump` dạng custom, **mã hoá AES-256** (gpg), giữ 30 ngày | Khôi phục khi mất / hỏng dữ liệu |
| **Thủ công** (`npm run backup`) | Khi bạn chạy | JSON từng bảng trong `.backups/` (bị gitignore) | Xem lại, trích dữ liệu bằng tay, sao lưu nhanh trước thao tác lớn |

Cả hai bỏ dữ liệu bảng `refresh_sessions` (phiên đăng nhập): sau khi khôi phục, mọi người chỉ cần đăng nhập lại.

## Cài đặt sao lưu tự động (một lần)

Trong repo GitHub: **Settings → Secrets and variables → Actions**.

1. Tab **Secrets** → *New repository secret*:
   - `BACKUP_DATABASE_URL`: đúng giá trị `DIRECT_URL` trong `backend/.env` (session pooler, cổng **5432**). **Không** dùng `DATABASE_URL` (cổng 6543): `pg_dump` không chạy qua transaction pooler.
   - `BACKUP_PASSPHRASE`: một mật khẩu dài ≥ 20 ký tự. **Cất bản sao ở trình quản lý mật khẩu** (Bitwarden, 1Password…). Mất mật khẩu này thì **không giải mã được** bất kỳ bản sao lưu nào.
2. Tab **Actions** → *Database backup* → **Run workflow** để chạy thử. Lần chạy thành công có artifact `lighthuman-db-YYYY-MM-DD_HHMM`.

Workflow tự kiểm tra trước khi lưu: bản dump phải có ≥ 20 bảng dữ liệu và **giải mã lại được**. Thiếu passphrase thì workflow báo lỗi chứ không bao giờ lưu bản không mã hoá (repo đang công khai).

## Khôi phục

> Khôi phục **ghi đè** dữ liệu hiện có. Luôn khôi phục thử vào một database **mới** trước (tạo project Supabase tạm hoặc Postgres local), kiểm tra xong mới làm trên production.

Cần: `gpg`, và `pg_restore` **bản 17** (cùng bản chính với Supabase). Không cài được thì dùng Docker như ví dụ dưới.

```bash
# 1. Tải artifact từ tab Actions → lần chạy "Database backup" → Artifacts, giải nén zip.
#    Kiểm tra tệp không bị hỏng:
sha256sum -c lighthuman-db-2026-12-22_0200.dump.gpg.sha256

# 2. Giải mã (nhập BACKUP_PASSPHRASE khi được hỏi)
gpg --output db.dump --decrypt lighthuman-db-2026-12-22_0200.dump.gpg

# 3. Xem trước nội dung (không ghi gì)
pg_restore --list db.dump | head -40

# 4. Khôi phục vào database đích (chuỗi kết nối session pooler / cổng 5432)
pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction \
  --dbname "postgresql://USER:PASSWORD@HOST:5432/postgres" db.dump

# Không có pg_restore 17 trên máy? Dùng Docker:
docker run --rm -i postgres:17-alpine pg_restore --clean --if-exists --no-owner \
  --no-privileges --single-transaction --dbname "postgresql://…:5432/postgres" < db.dump

# 5. Xoá bản giải mã khi xong — đây là dữ liệu thật, không mã hoá
rm db.dump
```

`--single-transaction`: lỗi giữa chừng thì không thay đổi gì (không để database nửa cũ nửa mới).

Sau khi khôi phục production: khởi động lại backend trên Render để xoá bộ đệm trạng thái người dùng.
