import path from 'path';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/helpers/password';
import { passwordIssues } from '../src/schemas/password';

/**
 * Tạo (hoặc cập nhật) tài khoản quản trị đầu tiên.
 *
 * Thông tin lấy từ biến môi trường, KHÔNG viết thẳng vào mã nguồn: mật khẩu
 * admin nằm trong repo thì ai đọc được repo cũng đăng nhập được.
 *
 *   ADMIN_EMAIL=...  ADMIN_PASSWORD=...  ADMIN_NAME=...  npx prisma db seed
 *
 * Chạy lại nhiều lần vẫn an toàn: tài khoản đã có thì chỉ đảm bảo nó là admin
 * đã duyệt, không đổi mật khẩu đang dùng.
 */

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const prisma = new PrismaClient();

const main = async () => {
  const email    = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? '';
  const name     = process.env.ADMIN_NAME?.trim() || 'Quản trị viên';

  if (!email || !password) {
    throw new Error('Thiếu ADMIN_EMAIL hoặc ADMIN_PASSWORD trong backend/.env.');
  }

  // Cùng một chính sách mật khẩu với form đăng ký, để tài khoản mạnh nhất hệ
  // thống không phải là tài khoản duy nhất được miễn kiểm tra.
  const issues = passwordIssues(password, { email, name });
  if (issues.length > 0) {
    throw new Error(`ADMIN_PASSWORD chưa đạt yêu cầu:\n  - ${issues.join('\n  - ')}`);
  }

  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });

  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data:  { role: 'admin', approved: true },
    });
    console.log(`Tài khoản ${email} đã tồn tại: đã đảm bảo quyền admin (giữ nguyên mật khẩu).`);
    return;
  }

  await prisma.user.create({
    data: {
      email,
      name,
      password: await hashPassword(password),
      role:     'admin',
      approved: true,
    },
  });
  console.log(`Đã tạo tài khoản admin: ${email}`);
};

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
