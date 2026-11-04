-- Chuẩn hoá loại công việc sang quy trình sản xuất nội dung LightHuman.
-- Bộ cũ (TASK, MEETING, CALL, FOLLOW_UP) là của CRM. Lúc viết migration bảng
-- tasks đang trống, nhưng vẫn ánh xạ mọi giá trị cũ về OTHER cho an toàn.

ALTER TYPE "TaskType" RENAME TO "TaskType_old";

CREATE TYPE "TaskType" AS ENUM ('IDEA', 'CONTENT', 'DESIGN', 'SHOOTING', 'EDITING', 'PUBLISHING', 'REPORTING', 'OTHER');

ALTER TABLE "tasks" ALTER COLUMN "type" DROP DEFAULT;

ALTER TABLE "tasks"
  ALTER COLUMN "type" TYPE "TaskType"
  USING ('OTHER'::"TaskType");

ALTER TABLE "tasks" ALTER COLUMN "type" SET DEFAULT 'OTHER';

DROP TYPE "TaskType_old";
