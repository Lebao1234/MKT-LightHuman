import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from './AuthContext';
import api, { getAccessToken, refreshSession } from '../services/api';
import { withErrorMessage } from '../lib/errors';

export type NotificationRefType = 'post' | 'campaign' | 'task';

// Định dạng thông báo nhận được (ID số từ PostgreSQL)
export interface AppNotification {
  id: number | string;
  title: string;
  content: string;
  noteContent?: string;      // preview nội dung ghi chú
  authorName?: string;       // tên người tag
  type: string;
  /** Đối tượng thông báo trỏ tới (bài đăng / chiến dịch / công việc) */
  refType?: NotificationRefType;
  refId?: number;
  refTitle?: string;
  isRead: boolean;
  createdAt: string;
}

interface SocketContextType {
  socket: Socket | null;
  onlineUsers: string[];
  notifications: AppNotification[];
  unreadCount: number;
  refreshNotifications: () => Promise<void>;
  markAsRead: (id: number | string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  toastNotification: AppNotification | null;
  clearToast: () => void;
}

const SocketContext = createContext<SocketContextType | undefined>(undefined);

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [toastNotification, setToastNotification] = useState<AppNotification | null>(null);

  const socketUrl = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapNotification = (n: any): AppNotification => ({
    id: n._id || n.id,
    title: n.title || 'Thông báo',
    content: n.content,
    noteContent: n.note_content || undefined,
    authorName: n.author_name || undefined,
    type: n.type,
    refType: n.ref_type || undefined,
    refId: typeof n.ref_id === 'number' ? n.ref_id : undefined,
    refTitle: n.ref_title || undefined,
    isRead: n.is_read !== undefined ? n.is_read : n.isRead,
    createdAt: n.created_at || n.createdAt,
  });

  // Ba hàm dưới đây NÉM LỖI ra ngoài thay vì nuốt bằng console.error.
  // Trước đây thất bại là im lặng hoàn toàn: người dùng bấm "Đã đọc", không có
  // gì xảy ra, và không có cách nào biết là do mạng hay do bản thân thao tác.
  // Nơi gọi tự quyết định hiển thị lỗi thế nào cho hợp ngữ cảnh của mình.
  const refreshNotifications = useCallback(async () => {
    await withErrorMessage(async () => {
      const response = await api.get('/notifications');
      setNotifications(response.data.map(mapNotification));
    }, 'Không thể tải danh sách thông báo.');
  }, []);

  const markAsRead = useCallback(async (id: number | string) => {
    await withErrorMessage(async () => {
      await api.put(`/notifications/${id}/read`);
      setNotifications(prev =>
        prev.map(notif => (notif.id === id ? { ...notif, isRead: true } : notif))
      );
    }, 'Không thể đánh dấu thông báo đã đọc.');
  }, []);

  const markAllAsRead = useCallback(async () => {
    await withErrorMessage(async () => {
      await api.put('/notifications/read-all');
      setNotifications(prev => prev.map(notif => ({ ...notif, isRead: true })));
    }, 'Không thể đánh dấu tất cả thông báo đã đọc.');
  }, []);

  const clearToast = useCallback(() => setToastNotification(null), []);

  // Chỉ phụ thuộc vào id chứ không vào cả object `user`: updateUser() (đổi tên,
  // đổi ảnh đại diện) tạo ra một object mới, và nếu effect này phụ thuộc vào đó
  // thì mỗi lần sửa hồ sơ là một lần ngắt rồi mở lại socket — kéo theo server
  // phát `online_users` cho toàn bộ client.
  const userId = user?.id;

  useEffect(() => {
    if (!userId) {
      if (socket) {
        socket.disconnect();
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSocket(null);
      }
      setNotifications([]);
      setOnlineUsers([]);
      return;
    }

    // Kết nối Socket.io kèm JWT — server tự suy ra danh tính từ token,
    // client không còn tự khai báo userId nữa.
    // `auth` là hàm: mỗi lần bắt tay (kể cả tự kết nối lại) lấy access token
    // mới nhất trong bộ nhớ, nên token 15 phút đổi không làm rớt socket.
    const newSocket = io(socketUrl, {
      auth: (cb) => cb({ token: getAccessToken() }),
      transports: ['websocket', 'polling']
    });

    setSocket(newSocket);

    // Token hết hạn lúc bắt tay: làm mới phiên rồi kết nối lại; phiên chết hẳn
    // (hoặc tài khoản bị khoá / đổi mật khẩu) thì mới đăng xuất.
    let retriedAuth = false;
    newSocket.on('connect', () => { retriedAuth = false; });
    newSocket.on('connect_error', (err: Error) => {
      console.error('Không thể kết nối Socket.io:', err.message);
      if (!/token|xác thực|mật khẩu|chờ duyệt|không còn tồn tại/i.test(err.message)) return;
      newSocket.disconnect();
      if (retriedAuth) return logout();
      retriedAuth = true;
      refreshSession().then((session) => (session ? newSocket.connect() : logout()));
    });

    // Lấy thông báo cũ từ Database Postgres.
    // Lần nạp nền này không có chỗ nào để báo lỗi cho người dùng, nên chỉ ghi log;
    // nút "Làm mới" ở trang Thông báo mới là chỗ hiển thị lỗi tử tế.
    refreshNotifications().catch(err =>
      console.error('Không thể nạp thông báo ban đầu:', err)
    );

    // Lắng nghe sự kiện Online/Offline từ Server
    newSocket.on('connect', () => {
      console.log('Đã kết nối Socket.io với Server');
      newSocket.emit('register');
      // Lấy danh sách online ngay khi kết nối
      newSocket.emit('get_online_users');
    });

    // Nhận danh sách user đang online từ server
    newSocket.on('online_users', (userIds: string[]) => {
      setOnlineUsers(userIds);
    });

    // Nhận thông báo Realtime (Mention, Hệ thống, v.v.)
    newSocket.on('notification', (rawNotif: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const newNotif = mapNotification(rawNotif);
      setNotifications(prev => [newNotif, ...prev]);
      setToastNotification(newNotif);
      // Auto-clear toast sau 6 giây
      setTimeout(() => {
        setToastNotification(current => current?.id === newNotif.id ? null : current);
      }, 6000);
    });

    return () => {
      newSocket.disconnect();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const unreadCount = useMemo(
    () => notifications.filter(n => !n.isRead).length,
    [notifications]
  );

  // Provider này bọc TOÀN BỘ cây route. Không có useMemo thì object `value`
  // là một tham chiếu mới sau mỗi lần render, nên mọi component gọi useSocket()
  // — NotificationBell nằm trên header của mọi trang, GlobalToast, bốn thành
  // phần của trang Chat — đều render lại. Server phát `online_users` cho tất cả
  // client mỗi lần bất kỳ ai kết nối hay ngắt kết nối, nên chỉ cần một người
  // tải lại trang là toàn bộ trình duyệt còn lại vẽ lại cả cây component.
  const contextValue = useMemo(
    () => ({
      socket,
      onlineUsers,
      notifications,
      unreadCount,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
      toastNotification,
      clearToast
    }),
    [
      socket,
      onlineUsers,
      notifications,
      unreadCount,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
      toastNotification,
      clearToast
    ]
  );

  return (
    <SocketContext.Provider value={contextValue}>
      {children}
    </SocketContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket phải được dùng trong SocketProvider');
  }
  return context;
};
