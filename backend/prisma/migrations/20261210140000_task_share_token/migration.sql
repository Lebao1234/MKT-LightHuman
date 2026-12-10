-- AlterTable
-- Default là hàm ngẫu nhiên nên PostgreSQL tính riêng cho TỪNG dòng khi thêm cột:
-- user đã có cũng nhận mã riêng ngay, user tạo sau tự có mã.
ALTER TABLE "users" ADD COLUMN "task_share_token" TEXT DEFAULT replace((gen_random_uuid())::text, '-'::text, ''::text);

-- CreateIndex
CREATE UNIQUE INDEX "users_task_share_token_key" ON "users"("task_share_token");
