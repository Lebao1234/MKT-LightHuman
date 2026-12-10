-- CreateEnum
CREATE TYPE "TeamReportPeriod" AS ENUM ('DAY', 'WEEK');

-- CreateTable
CREATE TABLE "team_report_shares" (
    "id" SERIAL NOT NULL,
    "token" TEXT NOT NULL,
    "period" "TeamReportPeriod" NOT NULL,
    "start_date" TIMESTAMP(3) NOT NULL,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "team_report_shares_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "team_report_shares_token_key" ON "team_report_shares"("token");

-- CreateIndex
CREATE INDEX "team_report_shares_created_at_idx" ON "team_report_shares"("created_at");

-- AddForeignKey
ALTER TABLE "team_report_shares" ADD CONSTRAINT "team_report_shares_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
