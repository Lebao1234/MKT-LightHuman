import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
// Client gốc: script không chạy trong request nên không ghi nhật ký hoạt động.
// `npm run backup` chạy trong thư mục backend nên config/db nạp được .env.
import { prismaBase as prisma } from '../src/config/db';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

/*
 * Sao lưu nhanh toàn bộ bảng PostgreSQL (schema public) ra JSON — dùng để xem
 * lại hoặc trích dữ liệu bằng tay: `npm run backup`.
 *
 * Danh sách bảng đọc THẲNG từ information_schema, nên bảng mới thêm sau này tự
 * được sao lưu (bản cũ liệt kê tay và đã bỏ sót nhiều bảng).
 *
 * Bản sao lưu ĐẦY ĐỦ, khôi phục được (pg_dump, mã hoá) chạy tự động mỗi đêm
 * trên GitHub Actions — xem .github/workflows/db-backup.yml và docs/backup-restore.md.
 */

/** Không sao lưu: phiên đăng nhập (băm refresh token) — vô dụng khi khôi phục và nhạy cảm. */
const EXCLUDED_TABLES = new Set(['refresh_sessions']);
const SAFE_IDENT = /^[a-z_][a-z0-9_]*$/;

// BigInt (số liệu) không JSON.stringify được mặc định
const jsonReplacer = (_key: string, value: unknown) => (typeof value === 'bigint' ? value.toString() : value);

const pad = (n: number) => String(n).padStart(2, '0');
const timestampOf = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;

interface Summary {
  createdAt: string;
  backupDir: string;
  excludedTables: string[];
  tables: Record<string, number | { error: string }>;
  totalRecords: number;
  failed: string[];
}

async function runBackup(): Promise<Summary> {
  const timestamp = timestampOf();
  const backupDir = path.join(path.resolve(__dirname, '../../'), '.backups', `backup_${timestamp}`);
  const pgDir = path.join(backupDir, 'postgres');
  fs.mkdirSync(pgDir, { recursive: true });

  console.log('====================================================');
  console.log(`  SAO LƯU POSTGRESQL (${timestamp})`);
  console.log(`  Thư mục: ${backupDir}`);
  console.log('====================================================');

  const summary: Summary = {
    createdAt: new Date().toISOString(),
    backupDir,
    excludedTables: [...EXCLUDED_TABLES],
    tables: {},
    totalRecords: 0,
    failed: [],
  };
  const consolidated: Record<string, unknown> = { metadata: { createdAt: summary.createdAt, timestamp }, postgres: {} as Record<string, unknown> };

  await prisma.$connect();
  try {
    const tables = (
      await prisma.$queryRaw<{ table_name: string }[]>`
        SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        ORDER BY table_name`
    )
      .map((t) => t.table_name)
      .filter((t) => !EXCLUDED_TABLES.has(t));

    for (const table of tables) {
      try {
        if (!SAFE_IDENT.test(table)) throw new Error('tên bảng không hợp lệ');
        // Tên bảng lấy từ catalog và đã kiểm tra mẫu ở trên → nối chuỗi an toàn
        const rows = await prisma.$queryRawUnsafe<unknown[]>(`SELECT * FROM "${table}"`);
        fs.writeFileSync(path.join(pgDir, `${table}.json`), JSON.stringify(rows, jsonReplacer, 2), 'utf-8');
        (consolidated.postgres as Record<string, unknown>)[table] = rows;
        summary.tables[table] = rows.length;
        summary.totalRecords += rows.length;
        console.log(`  ✓ ${table.padEnd(26)}: ${rows.length} bản ghi`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        summary.tables[table] = { error: message };
        summary.failed.push(table);
        console.error(`  ✗ ${table.padEnd(26)}: ${message}`);
      }
    }
  } finally {
    await prisma.$disconnect();
  }

  fs.writeFileSync(path.join(backupDir, 'full_database_backup.json'), JSON.stringify(consolidated, jsonReplacer, 2), 'utf-8');
  fs.writeFileSync(path.join(backupDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf-8');

  console.log('\n====================================================');
  console.log(summary.failed.length ? `  SAO LƯU XONG NHƯNG LỖI ${summary.failed.length} BẢNG: ${summary.failed.join(', ')}` : '  SAO LƯU HOÀN TẤT');
  console.log(`  Tổng số bản ghi: ${summary.totalRecords}`);
  console.log('====================================================');
  return summary;
}

runBackup()
  .then((summary) => process.exit(summary.failed.length ? 1 : 0))
  .catch((err) => {
    console.error('Lỗi sao lưu:', err);
    process.exit(1);
  });
