import { PrismaClient } from '@prisma/client';
import { supabase } from './supabase';
import dotenv from 'dotenv';

dotenv.config();

// ─── PRISMA (PostgreSQL) ──────────────────────────────────────────────────────

export const prisma = new PrismaClient({
  log: ['error', 'warn']
});

// ─── SUPABASE (Storage) ───────────────────────────────────────────────────────

export { supabase };

// ─── CONNECT ALL — gọi 1 lần duy nhất trong index.ts ─────────────────────────

export const connectAllDatabases = async () => {
  console.log('=============================================');
  console.log('  Đang kết nối cơ sở dữ liệu...');
  console.log('=============================================');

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

  console.log('=============================================');
};
