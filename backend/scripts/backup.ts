import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { prisma } from '../src/config/db';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

// Các cột số liệu kiểu BigInt: JSON.stringify mặc định ném lỗi khi gặp bigint
const jsonReplacer = (_key: string, value: unknown) =>
  typeof value === 'bigint' ? value.toString() : value;

const pad = (n: number) => String(n).padStart(2, '0');

const getTimestamp = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
};

async function runBackup() {
  const timestamp = getTimestamp();
  const rootDir = path.resolve(__dirname, '../../');
  const backupBaseDir = path.join(rootDir, 'backups');
  const backupDir = path.join(backupBaseDir, `backup_${timestamp}`);
  const pgDir = path.join(backupDir, 'postgres');
  const mongoDir = path.join(backupDir, 'mongodb');

  fs.mkdirSync(pgDir, { recursive: true });
  fs.mkdirSync(mongoDir, { recursive: true });

  console.log('====================================================');
  console.log(`  BẮT ĐẦU BACKUP TOÀN BỘ DỮ LIỆU (${timestamp})`);
  console.log(`  Thư mục lưu trữ: ${backupDir}`);
  console.log('====================================================');

  const summary: Record<string, any> = {
    createdAt: new Date().toISOString(),
    backupDir,
    postgres: {},
    mongodb: {},
    totalRecords: 0,
  };

  const consolidated: Record<string, any> = {
    metadata: {
      createdAt: new Date().toISOString(),
      timestamp,
    },
    postgres: {},
    mongodb: {},
  };

  // 1. BACKUP POSTGRESQL (Prisma)
  console.log('\n[1/2] Đang sao lưu PostgreSQL (Prisma)...');
  try {
    await prisma.$connect();

    const pgTasks = [
      { name: 'users', fetch: () => prisma.user.findMany() },
      { name: 'channels', fetch: () => prisma.channel.findMany() },
      { name: 'channel_metrics', fetch: () => prisma.channelMetric.findMany() },
      { name: 'campaigns', fetch: () => prisma.campaign.findMany() },
      { name: 'posts', fetch: () => prisma.post.findMany() },
      { name: 'post_assignees', fetch: () => prisma.postAssignee.findMany() },
      { name: 'post_metrics', fetch: () => prisma.postMetric.findMany() },
      { name: 'tags', fetch: () => prisma.tag.findMany() },
      { name: 'post_tags', fetch: () => prisma.postTag.findMany() },
      { name: 'post_documents', fetch: () => prisma.postDocument.findMany() },
      { name: 'exchanges', fetch: () => prisma.exchange.findMany() },
      { name: 'note_mentions', fetch: () => prisma.noteMention.findMany() },
      { name: 'tasks', fetch: () => prisma.task.findMany() },
      { name: 'assets', fetch: () => prisma.asset.findMany() },
      { name: 'asset_usages', fetch: () => prisma.assetUsage.findMany() },
    ];

    for (const t of pgTasks) {
      try {
        const rows = await t.fetch();
        fs.writeFileSync(path.join(pgDir, `${t.name}.json`), JSON.stringify(rows, jsonReplacer, 2), 'utf-8');
        consolidated.postgres[t.name] = rows;
        summary.postgres[t.name] = rows.length;
        summary.totalRecords += rows.length;
        console.log(`  ✓ [PostgreSQL] ${t.name.padEnd(24)}: ${rows.length} bản ghi`);
      } catch (err: any) {
        console.error(`  ✗ [PostgreSQL] Lỗi khi sao lưu ${t.name}:`, err.message);
        summary.postgres[t.name] = { error: err.message };
      }
    }

    // Sao lưu bảng raw _prisma_migrations nếu có
    try {
      const migrations: any = await prisma.$queryRawUnsafe(`SELECT * FROM "_prisma_migrations" ORDER BY "finished_at" ASC`);
      fs.writeFileSync(path.join(pgDir, '_prisma_migrations.json'), JSON.stringify(migrations, jsonReplacer, 2), 'utf-8');
      consolidated.postgres['_prisma_migrations'] = migrations;
      summary.postgres['_prisma_migrations'] = migrations.length;
      console.log(`  ✓ [PostgreSQL] _prisma_migrations       : ${migrations.length} bản ghi`);
    } catch {
      // bỏ qua nếu không đọc được
    }

    await prisma.$disconnect();
  } catch (err: any) {
    console.error('Lỗi kết nối PostgreSQL:', err);
    summary.postgres.connectionError = err.message;
  }

  // 2. BACKUP MONGODB
  console.log('\n[2/2] Đang sao lưu MongoDB Atlas...');
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.warn('  ! MONGO_URI không tìm thấy trong file .env, bỏ qua MongoDB.');
    summary.mongodb.status = 'SKIPPED_NO_URI';
  } else {
    try {
      await mongoose.connect(mongoUri);
      const db = mongoose.connection.db;
      if (!db) {
        throw new Error('Không truy cập được database MongoDB.');
      }
      const collections = await db.listCollections().toArray();

      for (const col of collections) {
        try {
          const docs = await db.collection(col.name).find({}).toArray();
          fs.writeFileSync(path.join(mongoDir, `${col.name}.json`), JSON.stringify(docs, null, 2), 'utf-8');
          consolidated.mongodb[col.name] = docs;
          summary.mongodb[col.name] = docs.length;
          summary.totalRecords += docs.length;
          console.log(`  ✓ [MongoDB]    ${col.name.padEnd(24)}: ${docs.length} tài liệu`);
        } catch (colErr: any) {
          console.error(`  ✗ [MongoDB] Lỗi khi đọc collection ${col.name}:`, colErr.message);
          summary.mongodb[col.name] = { error: colErr.message };
        }
      }

      await mongoose.disconnect();
    } catch (err: any) {
      console.error('Lỗi kết nối MongoDB:', err);
      summary.mongodb.connectionError = err.message;
    }
  }

  // Lưu file tổng hợp
  fs.writeFileSync(path.join(backupDir, 'full_database_backup.json'), JSON.stringify(consolidated, jsonReplacer, 2), 'utf-8');
  fs.writeFileSync(path.join(backupDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf-8');

  console.log('\n====================================================');
  console.log('  BACKUP HOÀN TẤT THÀNH CÔNG!');
  console.log(`  Tổng số bản ghi đã sao lưu: ${summary.totalRecords}`);
  console.log(`  Vị trí thư mục: ${backupDir}`);
  console.log('====================================================');

  return { backupDir, summary };
}

runBackup()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Fatal backup error:', err);
    process.exit(1);
  });

