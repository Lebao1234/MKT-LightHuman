-- CreateEnum
CREATE TYPE "KpiPeriod" AS ENUM ('MONTH', 'WEEK');

-- DropIndex
DROP INDEX IF EXISTS "kpis_month_name_key";

-- AlterTable
ALTER TABLE "kpis" ADD COLUMN "period_type" "KpiPeriod" NOT NULL DEFAULT 'MONTH';

-- CreateIndex
CREATE INDEX "kpis_period_type_month_idx" ON "kpis"("period_type", "month");

