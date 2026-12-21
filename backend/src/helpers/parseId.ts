// Khoá chính là cột INT của Postgres: lớn hơn thế Prisma ném lỗi -> 500.
const MAX_DB_INT = 2_147_483_647;

/**
 * Đọc id từ URL. Chỉ nhận số nguyên dương thuần ("42") hoặc dạng PREFIX-SỐ
 * ("TK-042"); mọi thứ khác trả null để route báo 400.
 *
 * Bản cũ dùng parseInt nên "1 OR 1=1" thành 1, "-1" thành -1 và "12abc" thành
 * 12 — đọc nhầm sang bản ghi khác thay vì báo id không hợp lệ.
 */
export const parseId = (raw: string | number | undefined | null): number | null => {
  if (raw === undefined || raw === null) return null;

  const str = String(raw).trim();
  const digits = str.match(/^(?:[A-Za-z]+-)?(\d{1,10})$/)?.[1];
  if (!digits) return null;

  const num = Number(digits);
  return num >= 1 && num <= MAX_DB_INT ? num : null;
};

export const formatUserId = (id: number): string => `TK-${String(id).padStart(3, '0')}`;
