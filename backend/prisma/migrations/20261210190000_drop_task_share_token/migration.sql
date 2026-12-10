-- Bỏ QR lịch công việc tuần của từng người: chỉ còn QR báo cáo team do admin tạo.
DROP INDEX IF EXISTS "users_task_share_token_key";
ALTER TABLE "users" DROP COLUMN IF EXISTS "task_share_token";
