import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { verifyAccessToken, type AccessClaims } from '../helpers/session';
import { GlobalMessage } from '../models/GlobalMessage';
import { corsOriginHandler } from '../config/cors';
import { createRedisPair } from '../config/redis';
import { prisma } from '../config/db';
import { getUserStatus } from '../helpers/userStatusCache';

// Định danh đã xác thực, gắn vào socket sau khi verify JWT
interface SocketUser {
  id:   number;
  name: string;
  role: string;
}

declare module 'socket.io' {
  interface Socket {
    authUser?: SocketUser;
  }
}

// Trần độ dài một tin nhắn.
//
// Trước đây server chỉ kiểm tra nội dung có rỗng hay không, không có giới hạn
// trên nào. Rào chắn duy nhất là `maxHttpBufferSize` mặc định 1MB của Socket.io
// — nghĩa là một client sửa đổi có thể nhét gần một megabyte văn bản vào MỘT
// tin nhắn, ghi thẳng vào MongoDB rồi phát cho mọi người đang online.
const MAX_MESSAGE_LENGTH = 4000;

// Quy ước dùng chung với ChatController: receiver_id = 0 là kênh diễn đàn.
const FORUM_RECEIVER_ID = 0;

// Mỗi user một room. Room nằm trong adapter chứ không trong bộ nhớ một tiến
// trình, nên khi chạy nhiều instance với Redis adapter, `io.to(room)` tới được
// người dùng dù họ đang kết nối vào instance nào. Bản cũ tra một Map cục bộ
// (`userSocketMap`) nên tin nhắn riêng chỉ tới được người cùng instance.
const userRoom = (userId: number | string) => `user:${userId}`;

// Tệp đính kèm trong chat phải là tệp vừa tải lên qua POST /chat/attachments,
// tức nằm dưới thư mục chat/ của bucket. Không kiểm tra thì client sửa đổi
// gửi được một đường dẫn bất kỳ, hiển thị như tệp đính kèm thật.
const chatFilePrefix = (): string | null => {
  const base = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  return base ? `${base}/storage/v1/object/public/attachments/chat/` : null;
};

// Kiểm tra nội dung dùng chung cho cả tin nhắn riêng lẫn diễn đàn.
// Trả về thông báo lỗi, hoặc null nếu hợp lệ.
const validateMessageBody = (content?: string, fileUrl?: string): string | null => {
  const text = (content ?? '').trim();

  if (!text && !fileUrl) return 'Nội dung tin nhắn trống';
  if (text.length > MAX_MESSAGE_LENGTH) {
    return `Tin nhắn quá dài (tối đa ${MAX_MESSAGE_LENGTH} ký tự).`;
  }
  if (fileUrl) {
    const prefix = chatFilePrefix();
    if (typeof fileUrl !== 'string' || !prefix || !fileUrl.startsWith(prefix)) {
      return 'Tệp đính kèm không hợp lệ.';
    }
  }
  return null;
};

let io: Server;

// ── Danh sách online ─────────────────────────────────────────────────────────
// Hỏi adapter thay vì đọc Map cục bộ, để đếm đủ người ở mọi instance.
const getOnlineUserIds = async (): Promise<string[]> => {
  if (!io) return [];
  const sockets = await io.fetchSockets();
  const ids = new Set<string>();
  for (const s of sockets) {
    const id = (s.data as { userId?: number }).userId;
    if (id) ids.add(String(id));
  }
  return [...ids];
};

const broadcastOnlineUsers = () => {
  getOnlineUserIds()
    .then((ids) => io.emit('online_users', ids))
    .catch((err) => console.error('Không lấy được danh sách online:', err));
};

// Gửi một event tới mọi kết nối của user
const emitToUser = (userId: number | string, event: string, payload: unknown) => {
  io.to(userRoom(userId)).emit(event, payload);
};

// ── Xác thực trước khi cho phép kết nối ──────────────────────────────────────
// Token lấy từ handshake.auth.token (ưu tiên) hoặc header Authorization.
// KHÔNG bao giờ tin userId do client tự khai báo.
//
// Verify chữ ký thôi là chưa đủ. Bản cũ dừng ở đó, nên tài khoản đã bị xoá,
// bị thu hồi duyệt, hoặc token bị đánh cắp từ trước lần đổi mật khẩu vẫn chat
// và nhận thông báo được suốt 7 ngày. Lớp kiểm tra dưới đây giống hệt
// middleware `approvedUser` của REST API.
const authenticateSocket = async (socket: Socket, next: (err?: Error) => void) => {
  const rawToken =
    (socket.handshake.auth?.token as string | undefined) ||
    (socket.handshake.headers.authorization || '').replace(/^Bearer\s+/i, '');

  if (!rawToken) {
    return next(new Error('Từ chối kết nối: Chưa cung cấp token.'));
  }

  // Cùng loại token với REST: access token 15 phút. Hết hạn thì client tự
  // làm mới qua /api/auth/refresh rồi kết nối lại.
  let claims: AccessClaims;
  try {
    claims = verifyAccessToken(rawToken);
  } catch {
    return next(new Error('Token không hợp lệ hoặc đã hết hạn.'));
  }
  const userId = claims.id;

  try {
    const status = await getUserStatus(userId);
    if (!status) {
      return next(new Error('Tài khoản không còn tồn tại. Vui lòng đăng nhập lại.'));
    }
    if (status.role !== 'admin' && !status.approved) {
      return next(new Error('Tài khoản đang chờ duyệt.'));
    }

    // Cùng dung sai một giây với middleware approvedUser (xem middlewares/auth.ts)
    const issuedAt = claims.iat;
    if (status.passwordChangedAt && issuedAt !== undefined) {
      const changedAtSeconds = Math.floor(status.passwordChangedAt.getTime() / 1000);
      if (issuedAt < changedAtSeconds - 1) {
        return next(new Error('Mật khẩu đã được thay đổi. Vui lòng đăng nhập lại.'));
      }
    }

    // Tên lấy từ CSDL (qua bộ đệm trạng thái), token chỉ mang id
    socket.authUser = { id: userId, name: status.name, role: status.role };
    socket.data.userId = userId;
    return next();
  } catch (err) {
    console.error('Lỗi kiểm tra tài khoản khi kết nối socket:', err);
    return next(new Error('Lỗi hệ thống khi xác thực.'));
  }
};

// Hạn mức theo từng kết nối: [số sự kiện tối đa] trong [cửa sổ ms]
const SOCKET_EVENT_LIMITS: Record<string, { limit: number; windowMs: number }> = {
  send_message:       { limit: 20, windowMs: 10_000 },
  send_forum_message: { limit: 20, windowMs: 10_000 },
  revoke_message:     { limit: 20, windowMs: 10_000 },
  get_online_users:   { limit: 10, windowMs: 10_000 },
  register:           { limit: 5,  windowMs: 10_000 },
};

const socketBuckets = (socket: Socket): Map<string, number[]> => {
  if (!socket.data.rateBuckets) socket.data.rateBuckets = new Map<string, number[]>();
  return socket.data.rateBuckets as Map<string, number[]>;
};

export const initSocket = async (server: HttpServer) => {
  io = new Server(server, {
    cors: {
      origin: corsOriginHandler,
      methods: ['GET', 'POST'],
      credentials: true
    }
  });

  // Adapter Redis cho phép nhiều instance cùng phục vụ socket. Không cấu hình
  // REDIS_URL thì bỏ qua và chạy một instance như trước.
  const redis = await createRedisPair();
  if (redis) {
    const { createAdapter } = await import('@socket.io/redis-adapter');
    io.adapter(createAdapter(redis.pubClient, redis.subClient));
    console.log('Socket.io           : dùng Redis adapter (chạy được nhiều instance)');
  } else {
    console.log('Socket.io           : chế độ một instance (chưa cấu hình REDIS_URL)');
  }

  io.use((socket, next) => {
    authenticateSocket(socket, next);
  });

  io.on('connection', (socket: Socket) => {
    const authUser = socket.authUser;
    if (!authUser) {
      socket.disconnect(true);
      return;
    }

    socket.join(userRoom(authUser.id));
    broadcastOnlineUsers();

    // Giới hạn tần suất sự kiện. REST có express-rate-limit, còn socket thì
    // trước đây không có gì: một vòng lặp gửi `send_message` liên tục là ghi
    // thẳng hàng nghìn bản ghi vào MongoDB và đẩy tới mọi người trong diễn đàn.
    socket.use(([event], next) => {
      const rule = SOCKET_EVENT_LIMITS[event];
      if (!rule) return next();
      const now = Date.now();
      const bucket = socketBuckets(socket);
      const hits = (bucket.get(event) ?? []).filter((t) => now - t < rule.windowMs);
      if (hits.length >= rule.limit) {
        bucket.set(event, hits);
        socket.emit('error_message', { message: 'Bạn thao tác quá nhanh. Vui lòng chậm lại một chút.' });
        return; // bỏ qua sự kiện, không gọi next()
      }
      hits.push(now);
      bucket.set(event, hits);
      return next();
    });

    // Client yêu cầu danh sách online hiện tại
    socket.on('get_online_users', () => {
      getOnlineUserIds()
        .then((ids) => socket.emit('online_users', ids))
        .catch((err) => console.error('Không lấy được danh sách online:', err));
    });

    // Giữ lại để tương thích với client cũ — định danh vẫn lấy từ token và room
    // đã được join ngay khi kết nối
    socket.on('register', () => broadcastOnlineUsers());

    // ── Tin nhắn trực tiếp (DM) ──────────────────────────────────────────────
    // senderId/senderName do client gửi lên bị bỏ qua: luôn dùng định danh đã xác thực.
    socket.on('send_message', async (data: { receiverId: string | number; content: string; fileUrl?: string }) => {
      const { receiverId, content, fileUrl } = data ?? {};

      const receiver = Number(receiverId);
      if (!Number.isInteger(receiver) || receiver <= 0) {
        return socket.emit('error_message', { message: 'Người nhận không hợp lệ' });
      }
      const invalid = validateMessageBody(content, fileUrl);
      if (invalid) {
        return socket.emit('error_message', { message: invalid });
      }

      try {
        // Không ghi tin nhắn cho một người nhận không tồn tại
        if (!(await getUserStatus(receiver))) {
          return socket.emit('error_message', { message: 'Người nhận không tồn tại' });
        }

        const newMsg = await GlobalMessage.create({
          sender_id:   authUser.id,
          sender_name: authUser.name,
          receiver_id: receiver,
          content:     content ?? '',
          file_url:    fileUrl || null
        });

        // Người nhận (mọi thiết bị) + các tab khác của chính người gửi
        io.to(userRoom(receiver)).emit('receive_message', newMsg);
        socket.to(userRoom(authUser.id)).emit('receive_message', newMsg);

        socket.emit('message_sent', newMsg);
      } catch (err) {
        console.error('Lỗi gửi tin nhắn socket:', err);
        socket.emit('error_message', { message: 'Không thể gửi tin nhắn' });
      }
    });

    // ── Tin nhắn Diễn đàn (Forum) ────────────────────────────────────────────
    socket.on('send_forum_message', async (data: { content: string; fileUrl?: string }) => {
      const { content, fileUrl } = data ?? {};

      const invalid = validateMessageBody(content, fileUrl);
      if (invalid) {
        return socket.emit('error_message', { message: invalid });
      }

      try {
        const newMsg = await GlobalMessage.create({
          sender_id:   authUser.id,
          sender_name: authUser.name,
          receiver_id: FORUM_RECEIVER_ID,
          content:     content ?? '',
          file_url:    fileUrl || null
        });

        // Broadcast cho TẤT CẢ clients đang kết nối
        io.emit('forum_message', newMsg);
      } catch (err) {
        console.error('Lỗi gửi tin nhắn forum:', err);
        socket.emit('error_message', { message: 'Không thể gửi tin nhắn diễn đàn' });
      }
    });

    // ── Thu hồi tin nhắn ──────────────────────────────────────────────────────
    // Chỉ người gửi hoặc admin mới được thu hồi.
    socket.on('revoke_message', async (data: { messageId: string }) => {
      const { messageId } = data ?? {};
      if (!messageId) return;

      try {
        const msg = await GlobalMessage.findById(messageId);
        if (!msg) return;

        const isOwner = Number(msg.sender_id) === authUser.id;
        // Quản lý (admin, trưởng nhóm) gỡ được tin của người khác trong diễn đàn
        if (!isOwner && authUser.role !== 'admin' && authUser.role !== 'leader') {
          return socket.emit('error_message', { message: 'Bạn không có quyền thu hồi tin nhắn này' });
        }

        msg.is_revoked = true;
        await msg.save();

        // Chỉ báo cho những người thực sự nhìn thấy tin nhắn đó
        const payload = { messageId };

        if (Number(msg.receiver_id) === FORUM_RECEIVER_ID) {
          io.emit('message_revoked', payload); // diễn đàn thì đúng là mọi người
        } else {
          io.to([userRoom(msg.sender_id), userRoom(msg.receiver_id)]).emit('message_revoked', payload);
        }
      } catch (err) {
        console.error('Lỗi thu hồi tin nhắn:', err);
      }
    });

    // ── Hủy kết nối ──────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      broadcastOnlineUsers();
    });
  });

  return io;
};

// Hàm gửi thông báo tức thời tới User cụ thể
export const sendRealtimeNotification = (userId: string | number, notification: unknown): boolean => {
  if (!io) return false;
  emitToUser(userId, 'notification', notification);
  return true;
};

// Gửi một sự kiện bất kỳ tới mọi kết nối của một user, dùng từ tầng HTTP.
// Cần cho việc báo "đối phương vừa đọc tin của bạn": thao tác đánh dấu đã đọc
// đi qua REST, nhưng dấu đã xem ở màn hình người gửi phải đổi ngay.
export const emitEventToUser = (userId: string | number, event: string, payload: unknown): boolean => {
  if (!io) return false;
  emitToUser(userId, event, payload);
  return true;
};

/**
 * Cắt mọi kết nối socket của một user. Gọi khi tài khoản bị xoá hoặc bị thu
 * hồi duyệt: lớp kiểm tra ở `authenticateSocket` chỉ chạy lúc kết nối, nên
 * không cắt thì phiên đang mở vẫn nhận tin nhắn cho tới khi tự ngắt.
 */
export const disconnectUserSockets = (userId: number) => {
  if (!io) return;
  io.in(userRoom(userId)).disconnectSockets(true);
};

// Lấy danh sách các User đang online
export const getOnlineUsers = getOnlineUserIds;
