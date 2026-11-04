import { NextFunction, Request, RequestHandler, Response } from 'express';
import { Prisma } from '@prisma/client';

/**
 * Lỗi nghiệp vụ có mã HTTP đi kèm. Controller ném ra, handler lỗi tập trung ở
 * index.ts trả về `{ error }` với đúng mã đó.
 */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const forbidden  = (message = 'Bạn không có quyền thực hiện thao tác này.') => new HttpError(403, message);
export const notFound   = (message = 'Không tìm thấy dữ liệu.') => new HttpError(404, message);

/**
 * Express 4 không tự bắt promise bị reject: một `await` ném lỗi trong handler
 * async sẽ treo request cho tới khi hết thời gian chờ. Bọc handler bằng hàm này
 * để mọi lỗi đều đi về handler lỗi tập trung, thay vì mỗi controller tự viết
 * một khối try/catch trả 500 giống hệt nhau.
 */
export const asyncHandler =
  <R extends Request>(fn: (req: R, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req as R, res, next).catch(next);
  };

/**
 * Đổi lỗi đã biết của Prisma sang phản hồi 4xx. Trả về null nếu không phải
 * lỗi Prisma cần xử lý riêng.
 */
export const prismaErrorResponse = (err: unknown): { status: number; error: string } | null => {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return null;

  switch (err.code) {
    case 'P2002':
      return { status: 409, error: 'Dữ liệu bị trùng với một bản ghi đã có.' };
    case 'P2003':
      return { status: 409, error: 'Dữ liệu đang được tham chiếu tới bản ghi không tồn tại hoặc đang được dùng.' };
    case 'P2025':
      return { status: 404, error: 'Không tìm thấy dữ liệu.' };
    default:
      return null;
  }
};
