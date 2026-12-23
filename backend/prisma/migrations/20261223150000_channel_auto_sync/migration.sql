-- Tự lấy số liệu kênh từ Facebook / YouTube. CHỈ THÊM cột, không sửa dữ liệu cũ.

-- Kênh: ID trên nền tảng (ID Fanpage / mã kênh UC…) + trạng thái lần lấy gần nhất
ALTER TABLE "channels" ADD COLUMN "external_id" TEXT;
ALTER TABLE "channels" ADD COLUMN "last_synced_at" TIMESTAMP(3);
ALTER TABLE "channels" ADD COLUMN "sync_error" TEXT;

-- Một Fanpage / kênh YouTube chỉ gắn với một kênh (NULL không tính trùng)
CREATE UNIQUE INDEX "channels_platform_external_id_key" ON "channels"("platform", "external_id");

-- Nguồn của số liệu kênh. Dòng cũ đều do người nhập → MANUAL.
ALTER TABLE "channel_metrics" ADD COLUMN "source" "MetricSource" NOT NULL DEFAULT 'MANUAL';
