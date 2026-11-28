import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { verifyAccessOrSupabaseToken, type AccessClaims } from '../helpers/session';
import { corsOriginHandler } from '../config/cors';
import { createRedisPair } from '../config/redis';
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

const userRoom = (userId: number | string) => `user:${userId}`;

let io: Server;

// ── Danh sách online ─────────────────────────────────────────────────────────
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
const authenticateSocket = async (socket: Socket, next: (err?: Error) => void) => {
  const rawToken =
    (socket.handshake.auth?.token as string | undefined) ||
    (socket.handshake.headers.authorization || '').replace(/^Bearer\s+/i, '');

  if (!rawToken) {
    return next(new Error('Từ chối kết nối: Chưa cung cấp token.'));
  }

  let claims: AccessClaims;
  try {
    claims = await verifyAccessOrSupabaseToken(rawToken);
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

    const issuedAt = claims.iat;
    if (status.passwordChangedAt && issuedAt !== undefined) {
      const changedAtSeconds = Math.floor(status.passwordChangedAt.getTime() / 1000);
      if (issuedAt < changedAtSeconds - 1) {
        return next(new Error('Mật khẩu đã được thay đổi. Vui lòng đăng nhập lại.'));
      }
    }

    socket.authUser = { id: userId, name: status.name, role: status.role };
    socket.data.userId = userId;
    return next();
  } catch (err) {
    console.error('Lỗi kiểm tra tài khoản khi kết nối socket:', err);
    return next(new Error('Lỗi hệ thống khi xác thực.'));
  }
};

export const initSocket = async (server: HttpServer) => {
  io = new Server(server, {
    cors: {
      origin: corsOriginHandler,
      methods: ['GET', 'POST'],
      credentials: true
    }
  });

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

    socket.on('get_online_users', () => {
      getOnlineUserIds()
        .then((ids) => socket.emit('online_users', ids))
        .catch((err) => console.error('Không lấy được danh sách online:', err));
    });

    socket.on('register', () => broadcastOnlineUsers());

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

export const emitEventToUser = (userId: string | number, event: string, payload: unknown): boolean => {
  if (!io) return false;
  emitToUser(userId, event, payload);
  return true;
};

export const disconnectUserSockets = (userId: number) => {
  if (!io) return;
  io.in(userRoom(userId)).disconnectSockets(true);
};

export const getOnlineUsers = getOnlineUserIds;
