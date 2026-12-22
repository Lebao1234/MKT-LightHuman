import { PrismaClient } from '@prisma/client';
import { withAudit } from '../helpers/audit';
import { supabase } from './supabase';
import dotenv from 'dotenv';

dotenv.config();

// ─── PRISMA (PostgreSQL) ──────────────────────────────────────────────────────

/**
 * Client GỐC — không ghi nhật ký. Chỉ dùng cho việc kỹ thuật cần tránh
 * extension (ghi/đọc bảng audit_logs, health check). Code nghiệp vụ dùng `prisma`.
 */
export const prismaBase = new PrismaClient({
  log: ['error', 'warn']
});

/** Client dùng chung: tự ghi nhật ký hoạt động (xem helpers/audit.ts). */
export const prisma = withAudit(prismaBase);

/**
 * Client bên trong `prisma.$transaction(async (tx) => …)`. Dùng kiểu này thay cho
 * `Prisma.TransactionClient` — client đã gắn extension có kiểu khác client gốc.
 */
export type TxClient = Parameters<Extract<Parameters<typeof prisma.$transaction>[0], (...args: never[]) => unknown>>[0];

// ─── SUPABASE (Storage) ───────────────────────────────────────────────────────

export { supabase };

// ─── CONNECT ALL — gọi 1 lần duy nhất trong index.ts ─────────────────────────

export const connectAllDatabases = async () => {
  console.log('  Đang kết nối cơ sở dữ liệu...');

  // 1. Kiểm tra Prisma / PostgreSQL
  try {
    await prisma.$connect();
    console.log('PostgreSQL (Prisma)  : Kết nối thành công');
  } catch (err) {
    console.error('PostgreSQL (Prisma)  : Kết nối thất bại', err);
    process.exit(1);
  }

  // 2. Kiểm tra Supabase
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseKey = process.env.SUPABASE_KEY?.trim() || process.env.SUPABASE_SECRET_KEY?.trim();
  if (!supabaseUrl || !supabaseKey) {
    console.warn('Supabase Storage    : SUPABASE_URL hoặc SUPABASE_SECRET_KEY chưa cấu hình — bỏ qua');
  } else {
    console.log('Supabase Storage     : Đã khởi tạo client');
  }
};
