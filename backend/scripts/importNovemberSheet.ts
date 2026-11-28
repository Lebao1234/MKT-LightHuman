/**
 * Script nhập dữ liệu tháng 11 từ Google Sheet (xuất CSV/JSON).
 *
 * Chế độ mặc định là DRY-RUN (chạy thử không ghi DB). Truyền `--apply` để ghi thật:
 *   npx ts-node --transpile-only scripts/importNovemberSheet.ts --file=./sheet-t11.json
 *   npx ts-node --transpile-only scripts/importNovemberSheet.ts --file=./sheet-t11.json --apply
 */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { prisma } from '../src/config/db';
import type { PostStatus, PostType } from '@prisma/client';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

interface SheetPayload {
  campaigns?: Array<{
    code?: string;
    name: string;
    category?: string;
    channels_note?: string;
    objective?: string;
    doc_url?: string;
  }>;
  posts?: Array<{
    title: string;
    type?: PostType;
    status?: PostStatus;
    channel_names?: string[];
    campaign_code?: string;
    scheduled_at?: string;
    published_at?: string;
    review_due_at?: string;
    url?: string;
    note?: string;
  }>;
  kpis?: Array<{
    month?: string;
    name: string;
    target?: number;
    actual?: number;
    unit?: string;
    source?: 'MANUAL' | 'AUTO';
    auto_key?: string;
    note?: string;
  }>;
}

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const fileArg = args.find((a) => a.startsWith('--file='))?.slice('--file='.length);

async function main() {
  console.log(`=== IMPORT DỮ LIỆU THÁNG 11 (${apply ? 'GHI THẬT' : 'CHẠY THỬ / DRY-RUN'}) ===`);
  if (!fileArg) {
    console.log('Cách dùng: npx ts-node --transpile-only scripts/importNovemberSheet.ts --file=<duong-dan.json> [--apply]');
    process.exit(0);
  }

  const fullPath = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(fullPath)) {
    console.error(`Không tìm thấy file: ${fullPath}`);
    process.exit(1);
  }

  const data = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as SheetPayload;
  console.log(`Đã đọc: ${data.campaigns?.length ?? 0} kế hoạch, ${data.posts?.length ?? 0} bài đăng, ${data.kpis?.length ?? 0} KPI.`);

  if (!apply) {
    console.log('Dry-run hoàn tất (chưa ghi vào PostgreSQL). Thêm --apply để thực thi.');
    return;
  }

  await prisma.$connect();

  const channels = await prisma.channel.findMany({ select: { id: true, name: true } });
  const channelByName = new Map(channels.map((c) => [c.name.trim().toLowerCase(), c.id]));

  for (const c of data.campaigns ?? []) {
    await prisma.campaign.upsert({
      where:  { code: c.code ?? c.name },
      create: {
        code:          c.code,
        name:          c.name,
        category:      c.category,
        channels_note: c.channels_note,
        objective:     c.objective,
        doc_url:       c.doc_url,
      },
      update: {
        name:          c.name,
        category:      c.category,
        channels_note: c.channels_note,
        objective:     c.objective,
        doc_url:       c.doc_url,
      },
    });
  }

  const campaigns = await prisma.campaign.findMany({ select: { id: true, code: true } });
  const campaignByCode = new Map(campaigns.filter((c) => c.code).map((c) => [c.code!, c.id]));

  for (const p of data.posts ?? []) {
    const channelIds = (p.channel_names ?? [])
      .map((n) => channelByName.get(n.trim().toLowerCase()))
      .filter((id): id is number => id !== undefined);

    await prisma.post.create({
      data: {
        title:         p.title,
        type:          p.type ?? 'ARTICLE',
        status:        p.status ?? 'IDEA',
        channel_id:    channelIds[0] ?? null,
        campaign_id:   p.campaign_code ? (campaignByCode.get(p.campaign_code) ?? null) : null,
        scheduled_at:  p.scheduled_at ? new Date(p.scheduled_at) : null,
        published_at:  p.published_at ? new Date(p.published_at) : null,
        review_due_at: p.review_due_at ? new Date(p.review_due_at) : null,
        url:           p.url,
        note:          p.note,
        channels:      channelIds.length > 0 ? { create: channelIds.map((channel_id) => ({ channel_id })) } : undefined,
      },
    });
  }

  for (const k of data.kpis ?? []) {
    const monthDate = new Date(`${(k.month ?? '2026-11').slice(0, 7)}-01T00:00:00Z`);
    await prisma.kpi.upsert({
      where:  { month_name: { month: monthDate, name: k.name } },
      create: {
        month:    monthDate,
        name:     k.name,
        target:   k.target,
        actual:   k.actual,
        unit:     k.unit,
        source:   k.source ?? 'MANUAL',
        auto_key: k.auto_key,
        note:     k.note,
      },
      update: {
        target:   k.target,
        actual:   k.actual,
        unit:     k.unit,
        source:   k.source ?? 'MANUAL',
        auto_key: k.auto_key,
        note:     k.note,
      },
    });
  }

  console.log('Import dữ liệu tháng 11 thành công.');
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('Lỗi import:', err);
  process.exit(1);
});

