import type { Prisma } from '@prisma/client';

/* ── SỐ MỤC TIÊU / THỰC TẾ / % HOÀN THÀNH ───────────────────────────────────
   kpis.target và kpis.actual là Decimal(15,2): tối đa 13 chữ số phần nguyên,
   2 chữ số thập phân. Gửi số lớn hơn thì PostgreSQL báo lỗi tràn số, nên
   schema chặn trước bằng KPI_VALUE_MAX.                                     */

/** Giá trị lớn nhất lưu được trong Decimal(15,2). */
export const KPI_VALUE_MAX = 9_999_999_999_999.99;

/** Decimal / number / null của Prisma → number | null. */
export const toNumberOrNull = (value: Prisma.Decimal | number | null | undefined): number | null =>
  value == null ? null : Number(value);

/**
 * Giá trị thực tế hiển thị: KPI tự động lấy số vừa tính (`computed`); không
 * tính được (KPI tay hoặc auto_key lạ) thì dùng số đã lưu.
 */
export const resolveActual = (computed: number | null, stored: Prisma.Decimal | null): number | null =>
  computed ?? toNumberOrNull(stored);

/**
 * % hoàn thành, làm tròn 1 chữ số thập phân (vd 66.7). Không có mục tiêu,
 * mục tiêu ≤ 0 hoặc chưa có thực tế thì null.
 */
export const progressPercent = (actual: number | null, target: number | null): number | null => {
  if (actual === null || target === null || target <= 0) return null;
  return Math.round((actual / target) * 1000) / 10;
};
