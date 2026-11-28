-- CreateEnum
CREATE TYPE "KpiSource" AS ENUM ('MANUAL', 'AUTO');

-- CreateEnum
CREATE TYPE "CheckFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "AdminToolStatus" AS ENUM ('UNCHECKED', 'OK', 'NEEDS_ACTION', 'NO_ACCESS');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Platform" ADD VALUE 'THREADS';
ALTER TYPE "Platform" ADD VALUE 'LINKEDIN';
ALTER TYPE "Platform" ADD VALUE 'ZALO';

-- AlterEnum
ALTER TYPE "CampaignStatus" ADD VALUE 'PENDING_REVIEW';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PostType" ADD VALUE 'POSTER';
ALTER TYPE "PostType" ADD VALUE 'JD';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PostStatus" ADD VALUE 'APPROVED';
ALTER TYPE "PostStatus" ADD VALUE 'CANCELLED';

-- AlterEnum
ALTER TYPE "AssigneeRole" ADD VALUE 'PUBLISHER';

-- AlterEnum
ALTER TYPE "TaskStatus" ADD VALUE 'REVIEW';

-- AlterTable
ALTER TABLE "channel_metrics" ADD COLUMN     "clicks" BIGINT,
ADD COLUMN     "comments" BIGINT,
ADD COLUMN     "extra" JSONB,
ADD COLUMN     "impressions" BIGINT,
ADD COLUMN     "likes" BIGINT,
ADD COLUMN     "new_followers" INTEGER,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "page_views" BIGINT,
ADD COLUMN     "searches" BIGINT,
ADD COLUMN     "shares" BIGINT,
ADD COLUMN     "unique_visitors" BIGINT,
ADD COLUMN     "viewers" BIGINT,
ADD COLUMN     "views" BIGINT,
ADD COLUMN     "views_3s" BIGINT,
ADD COLUMN     "views_organic" BIGINT,
ADD COLUMN     "views_paid" BIGINT,
ADD COLUMN     "watch_time_seconds" BIGINT;

-- AlterTable
ALTER TABLE "campaigns" ADD COLUMN     "category" TEXT,
ADD COLUMN     "channels_note" TEXT,
ADD COLUMN     "code" TEXT,
ADD COLUMN     "doc_url" TEXT;

-- AlterTable
ALTER TABLE "posts" ADD COLUMN     "note" TEXT,
ADD COLUMN     "review_due_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "note" TEXT;

-- CreateTable
CREATE TABLE "post_channels" (
    "id" SERIAL NOT NULL,
    "post_id" INTEGER NOT NULL,
    "channel_id" INTEGER NOT NULL,
    "url" TEXT,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "post_channels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_collaborators" (
    "task_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_collaborators_pkey" PRIMARY KEY ("task_id","user_id")
);

-- CreateTable
CREATE TABLE "kpis" (
    "id" SERIAL NOT NULL,
    "month" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "owner_id" INTEGER,
    "target" DECIMAL(15,2),
    "actual" DECIMAL(15,2),
    "unit" TEXT,
    "source" "KpiSource" NOT NULL DEFAULT 'MANUAL',
    "auto_key" TEXT,
    "note" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kpis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_tools" (
    "id" SERIAL NOT NULL,
    "platform" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "purpose" TEXT,
    "login_url" TEXT,
    "page_url" TEXT,
    "primary_admin" TEXT,
    "secondary_admin" TEXT,
    "checklist" TEXT,
    "frequency" "CheckFrequency" NOT NULL DEFAULT 'WEEKLY',
    "checker_id" INTEGER,
    "last_checked_at" TIMESTAMP(3),
    "status" "AdminToolStatus" NOT NULL DEFAULT 'UNCHECKED',
    "note" TEXT,
    "channel_id" INTEGER,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_tools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_requests" (
    "id" SERIAL NOT NULL,
    "category" TEXT NOT NULL,
    "request" TEXT NOT NULL,
    "status" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "post_channels_channel_id_idx" ON "post_channels"("channel_id");

-- CreateIndex
CREATE UNIQUE INDEX "post_channels_post_id_channel_id_key" ON "post_channels"("post_id", "channel_id");

-- CreateIndex
CREATE INDEX "task_collaborators_user_id_idx" ON "task_collaborators"("user_id");

-- CreateIndex
CREATE INDEX "kpis_owner_id_idx" ON "kpis"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "kpis_month_name_key" ON "kpis"("month", "name");

-- CreateIndex
CREATE INDEX "admin_tools_checker_id_idx" ON "admin_tools"("checker_id");

-- CreateIndex
CREATE INDEX "admin_tools_status_idx" ON "admin_tools"("status");

-- CreateIndex
CREATE UNIQUE INDEX "campaigns_code_key" ON "campaigns"("code");

-- AddForeignKey
ALTER TABLE "post_channels" ADD CONSTRAINT "post_channels_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_channels" ADD CONSTRAINT "post_channels_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_collaborators" ADD CONSTRAINT "task_collaborators_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_collaborators" ADD CONSTRAINT "task_collaborators_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kpis" ADD CONSTRAINT "kpis_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_tools" ADD CONSTRAINT "admin_tools_checker_id_fkey" FOREIGN KEY ("checker_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_tools" ADD CONSTRAINT "admin_tools_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE SET NULL ON UPDATE CASCADE;
