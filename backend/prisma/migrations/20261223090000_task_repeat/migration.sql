-- Việc lặp lại: chu kỳ, ngày dừng và liên kết tới lần trước (UNIQUE: mỗi lần chỉ sinh một lần kế tiếp).
-- Chỉ THÊM cột cho phép NULL — không đổi dữ liệu cũ.
-- CreateEnum
CREATE TYPE "TaskRepeat" AS ENUM ('DAILY', 'WEEKDAYS', 'WEEKLY', 'MONTHLY');

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "repeat_parent_id" INTEGER,
ADD COLUMN     "repeat_rule" "TaskRepeat",
ADD COLUMN     "repeat_until" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "tasks_repeat_parent_id_key" ON "tasks"("repeat_parent_id");

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_repeat_parent_id_fkey" FOREIGN KEY ("repeat_parent_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

