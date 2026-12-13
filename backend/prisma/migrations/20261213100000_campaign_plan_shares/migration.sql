-- CreateTable
CREATE TABLE "campaign_plan_shares" (
    "id" SERIAL NOT NULL,
    "token" TEXT NOT NULL,
    "campaign_id" INTEGER NOT NULL,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "campaign_plan_shares_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "campaign_plan_shares_token_key" ON "campaign_plan_shares"("token");

-- CreateIndex
CREATE INDEX "campaign_plan_shares_campaign_id_created_at_idx" ON "campaign_plan_shares"("campaign_id", "created_at");

-- AddForeignKey
ALTER TABLE "campaign_plan_shares" ADD CONSTRAINT "campaign_plan_shares_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_plan_shares" ADD CONSTRAINT "campaign_plan_shares_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
