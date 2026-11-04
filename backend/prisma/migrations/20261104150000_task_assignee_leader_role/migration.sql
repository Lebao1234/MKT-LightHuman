-- Vai trò Trưởng nhóm + người thực hiện công việc. Chỉ THÊM, không đổi dữ liệu cũ.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'leader';

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "assignee_id" INTEGER;

-- CreateIndex
CREATE INDEX "tasks_assignee_id_status_idx" ON "tasks"("assignee_id", "status");

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

