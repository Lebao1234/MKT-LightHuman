-- CreateTable
CREATE TABLE "channel_documents" (
    "id" SERIAL NOT NULL,
    "channel_id" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "post_count" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "channel_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_documents_year_month_idx" ON "channel_documents"("year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "channel_documents_channel_id_year_month_key" ON "channel_documents"("channel_id", "year", "month");

-- AddForeignKey
ALTER TABLE "channel_documents" ADD CONSTRAINT "channel_documents_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_documents" ADD CONSTRAINT "channel_documents_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

