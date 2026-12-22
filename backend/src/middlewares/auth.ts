import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../helpers/session';
import { getUserStatus } from '../helpers/userStatusCache';
import { hasAnyPermission, type PermissionKey } from '../helpers/permissions';
import { discardAuditContext, flushAuditContext, runWithAuditContext, type AuditContext } from '../helpers/audit';

export interface AuthRequest extends Request {
  user?: {
    id: number;
    displayId?: string;
    name: string;
    email: string;
    role: string;
    permissions: string[];
    /** Thời điểm token được ký (giây, theo chuẩn JWT). */
    issuedAt?: number;
  };
}

export const authenticateToken = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Format: Bearer TOKEN

  if (!token) {
    return res.status(401).json({ error: 'Từ chối truy cập: Chưa cung cấp token.' });
  }

  try {
    const claims = verifyAccessToken(token);
    req.user = { id: claims.id, name: '', email: '', role: '', permissions: [], issuedAt: claims.iat };
    next();
  } catch {
    return res.status(401).json({ error: 'Token không hợp lệ hoặc đã hết hạn.' });
  }
};

export const authorizeRoles = (roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Bạn không có quyền truy cập tài nguyên này.' });
    }
    next();
  };
};

export const requirePermission = (...perms: PermissionKey[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !hasAnyPermission(req.user, perms)) {
      return res.status(403).json({ error: 'Bạn chưa được cấp quyền truy cập tính năng này.' });
    }
    next();
  };
};

// Chặn tài khoản chưa được quản trị viên duyệt hoặc đã bị vô hiệu hóa/hạ quyền.
// Trạng thái đọc qua bộ đệm 60 giây (xem helpers/userStatusCache) thay vì truy
// vấn thẳng cơ sở dữ liệu, vì middleware này chạy trên mọi request dưới /api.
export const approvedUser = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Chưa xác thực.' });
  }

  try {
    // Đệm 60 giây trong bộ nhớ: nếu không, mỗi request dưới /api đều phải trả
    // thêm một round-trip xuống PostgreSQL chỉ để đọc hai cột.
    // Các thao tác duyệt / đổi quyền / xoá tài khoản gọi `invalidateUserStatus`
    // nên thay đổi vẫn có hiệu lực ngay lập tức.
    const user = await getUserStatus(req.user.id);

    if (!user) {
      return res.status(401).json({ error: 'Tài khoản không còn tồn tại. Vui lòng đăng nhập lại.' });
    }

    // Đổi mật khẩu phải đuổi được mọi phiên cũ ra ngoài. Không có lớp kiểm tra
    // này thì kẻ đã lấy được token vẫn dùng tiếp được suốt 7 ngày, và nạn nhân
    // không có cách nào cắt phiên đó.
    if (user.passwordChangedAt && req.user.issuedAt !== undefined) {
      // `iat` của JWT chỉ có độ phân giải giây, còn `password_changed_at` có cả
      // mili giây. Nếu hai mốc rơi hai bên một ranh giới giây thì token vừa
      // được cấp lại có thể bị chính mốc sinh ra nó từ chối. Dung sai một giây
      // xoá hẳn lớp sai số đó, đổi lại chỉ là một cửa sổ một giây mà token cũ
      // còn sống — không đáng kể so với hạn bảy ngày trước đây.
      const changedAtSeconds = Math.floor(user.passwordChangedAt.getTime() / 1000);
      if (req.user.issuedAt < changedAtSeconds - 1) {
        return res.status(401).json({
          error: 'Mật khẩu đã được thay đổi. Vui lòng đăng nhập lại.'
        });
      }
    }

    // Vai trò, quyền, tên, email luôn lấy từ CSDL (qua bộ đệm) — token không mang chúng
    req.user.role        = user.role;
    req.user.permissions = user.permissions;
    req.user.name        = user.name;
    req.user.email       = user.email;

    if (user.role !== 'admin' && !user.approved) {
      return res.status(403).json({ error: 'Tài khoản của bạn đang chờ duyệt. Vui lòng liên hệ quản trị viên.' });
    }

    return next();
  } catch (err) {
    console.error('Lỗi kiểm tra trạng thái duyệt:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi kiểm tra quyền truy cập.' });
  }
};
// ─── BAN LÃNH ĐẠO: CHỈ XEM ───────────────────────────────────────────────────
// Chặn TẬP TRUNG mọi thao tác ghi của vai trò `viewer` (đặt ngay sau
// approvedUser). Mặc định là chặn: route mới thêm sau này cũng tự bị chặn.
// Chỉ chừa các việc cá nhân không đụng tới dữ liệu của team.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const viewerWriteAllowed = (req: AuthRequest): boolean => {
  const path = req.path.replace(/\/+$/, '');
  const self = String(req.user?.id ?? '');

  // Thông báo của chính mình: đánh dấu đã đọc, tuỳ chọn email
  if (req.method === 'PUT' && /^\/notifications\/(read-all|\d+\/read|email-preferences)$/.test(path)) return true;

  // Thông báo đẩy trên thiết bị của chính mình (bật / tắt / gửi thử)
  if (req.method === 'POST' && /^\/push\/(subscribe|unsubscribe|test)$/.test(path)) return true;

  // Hồ sơ của chính mình: tên, ảnh đại diện, đổi mật khẩu (controller vẫn kiểm tra quyền)
  const own = path.match(/^\/users\/(\d+)(\/avatar|\/reset-password)?$/);
  if (own && own[1] === self) {
    if (req.method === 'PUT' && !own[2]) return true;
    if (req.method === 'POST' && own[2] === '/avatar') return true;
    if (req.method === 'PATCH' && own[2] === '/reset-password') return true;
  }

  // Sổ bài đăng: "xem trước đồng bộ" (dry_run) chỉ đọc, không ghi gì
  if (req.method === 'POST' && /^\/channels\/\d+\/documents\/\d+\/\d+\/sync$/.test(path) && req.body?.dry_run === true) {
    return true;
  }

  return false;
};

export const readOnlyViewer = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (req.user?.role !== 'viewer' || SAFE_METHODS.has(req.method) || viewerWriteAllowed(req)) return next();
  return res.status(403).json({ error: 'Tài khoản Ban lãnh đạo chỉ có quyền xem, không thể thêm, sửa hay xoá dữ liệu.' });
};

// ─── NHẬT KÝ HOẠT ĐỘNG ───────────────────────────────────────────────────────
// Mở ngữ cảnh ghi nhật ký (người thao tác + IP) cho request GHI; Prisma
// extension trong helpers/audit.ts đọc ngữ cảnh này. Nhật ký chỉ được ghi khi
// response kết thúc thành công (status < 400).
export const auditContext = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.user || SAFE_METHODS.has(req.method)) return next();
  const ctx: AuditContext = { actorId: req.user.id, ip: req.ip ?? null, pending: [], flushed: false };
  // 'close' luôn phát (kể cả khi client ngắt giữa chừng), 'finish' thì không
  res.once('close', () => {
    if (res.statusCode < 400) void flushAuditContext(ctx);
    else discardAuditContext(ctx); // request lỗi: bỏ hàng đợi, không ghi gì thêm
  });
  return runWithAuditContext(ctx, next);
};
