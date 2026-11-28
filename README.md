# LightHuman — Hệ thống Quản lý Truyền thông & Cộng tác Nội bộ

**LightHuman** là hệ thống nội bộ dành cho đội Truyền thông (Media), hỗ trợ quản lý kênh, chiến dịch, bài đăng, số liệu hiệu quả, công việc/lịch trình, ghi chú tương tác, kho tài nguyên và trò chuyện thời gian thực.

Dự án được tổ chức theo cấu trúc monorepo (`npm workspaces`) gồm `backend` và `frontend`, sử dụng Node.js `22.15.0` (xem `.nvmrc`).

---

## Tính năng chính

- **Quản lý Truyền thông (Media)**:
  - Quản lý **Kênh (Channel)**, **Chiến dịch (Campaign)** và **Bài đăng (Post)** kèm người thực hiện, thẻ (tags), tài liệu đính kèm và số liệu thống kê (views, reach…).
  - **Ghi chú & Timeline (Exchange)**: Trao đổi theo dòng thời gian trên từng hạng mục, hỗ trợ `@mention` để nhắc tên và gửi thông báo tức thì.
  - **Kho tài nguyên (Asset)**: Lưu trữ và quản lý tệp tin đính kèm qua Supabase Storage.
- **Công việc & Lịch (Task)**:
  - Quản lý công việc cá nhân và lịch trình theo múi giờ `Asia/Ho_Chi_Minh`.
  - Job nền tự động nhắc việc trước giờ bắt đầu.
- **Trò chuyện Nội bộ (Real-time Chat)**:
  - Nhắn tin thời gian thực qua Socket.io, cập nhật trạng thái hoạt động (Online/Offline) và số lượng tin chưa đọc.
  - Đẩy thông báo (Push Notification) tức thì khi có tin nhắn mới hoặc được `@mention`.
- **Xác thực & Phân quyền (RBAC)**:
  - Access token JWT (15 phút, lưu trong bộ nhớ trình duyệt) kết hợp Refresh token qua `httpOnly` cookie (`lh_rt`, xoay vòng mỗi lần làm mới, lưu băm trong MongoDB) và bảo vệ CSRF.
  - 3 vai trò (`admin`, `leader`, `user`):
    - `admin`: Quản trị tài khoản (duyệt/tạo/xoá người dùng, đổi vai trò) và toàn quyền nội dung.
    - `leader`: Toàn quyền nội dung của team (không quản trị tài khoản).
    - `user`: Chỉnh sửa nội dung do mình sở hữu hoặc được giao.
    - Dữ liệu công việc (`Task`) được giới hạn riêng cho người sở hữu/người được giao.

---

## Công nghệ sử dụng (Tech Stack)

Dự án áp dụng kiến trúc **Polyglot Persistence** để tối ưu cho từng loại dữ liệu:

### Backend (`backend/`)
- **Runtime & Framework**: Node.js, Express 4, TypeScript
- **Real-time**: Socket.io (hỗ trợ `@socket.io/redis-adapter` khi chạy nhiều instance)
- **CSDL & Lưu trữ**:
  - **PostgreSQL (Supabase + Prisma)**: Dữ liệu nghiệp vụ có quan hệ (`User`, `Channel`, `Campaign`, `Post`, `Exchange`, `NoteMention`, `Task`, `Asset`).
  - **MongoDB (Mongoose)**: Dữ liệu luồng và phiên (`Notification`, `GlobalMessage`, `ChatReadState`, `RefreshSession`).
  - **Supabase Storage**: Lưu trữ tệp tải lên (tối đa 10MB/tệp).
  - **Redis** *(tuỳ chọn)*: Đồng bộ Socket.io, khoá job nhắc việc và chia sẻ rate-limit khi scale nhiều instance.
- **Validation & Bảo mật**: Zod 4, JWT, Bcryptjs, Helmet, Express Rate Limit, CORS allowlist & CSRF middleware.

### Frontend (`frontend/`)
- **Framework**: React 19, Vite, TypeScript
- **Giao diện**: Tailwind CSS 4, Lucide React
- **Quản lý trạng thái & Dữ liệu**: TanStack Query, Zustand (chat), Axios (tự động refresh token khi gặp `401`), React Router DOM
- **Real-time & Tiện ích**: Socket.io-client, React-mentions, Emoji Picker, ExcelJS

---

## Yêu cầu hệ thống

- **Node.js**: `v22.15.0` (khuyên dùng `nvm` để khớp với file `.nvmrc`).
- **PostgreSQL** (ví dụ: Supabase) và **MongoDB** (ví dụ: MongoDB Atlas).
- **Supabase Storage** (cho tính năng tải lên tệp tin).
- **Redis** *(chỉ cần thiết khi chạy nhiều instance backend song song)*.

---

## Hướng dẫn cài đặt & Cấu hình

### 1. Cài đặt dependencies

Tại thư mục gốc của dự án:

```bash
npm install
```

### 2. Cấu hình biến môi trường

Sao chép các file mẫu thành `.env`:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

**Các biến môi trường quan trọng ở `backend/.env`:**
- `PORT`: Cổng chạy backend (mặc định `5000`).
- `FRONTEND_URL`: Danh sách origin được phép gọi API (phân tách bởi dấu phẩy, ví dụ `http://localhost:5173`).
- `DATABASE_URL`: Chuỗi kết nối PostgreSQL Transaction Pooler (cổng `6543`) dùng khi runtime.
- `DIRECT_URL`: Chuỗi kết nối PostgreSQL Session Pooler (cổng `5432`) dùng cho Prisma migrate.
- `MONGO_URI`: **Bắt buộc** — lưu refresh token session, thông báo và lịch sử chat.
- `SUPABASE_URL` & `SUPABASE_KEY`: Thông tin Supabase Storage.
- `JWT_SECRET`: **Tối thiểu 32 ký tự** (backend sẽ thoát nếu ngắn hơn 32 ký tự).
- `COOKIE_SAMESITE`: Đặt `lax` khi frontend và API cùng site; đặt `none` khi khác domain.
- `REDIS_URL` *(tuỳ chọn)*: Bỏ trống nếu chỉ chạy 1 instance backend.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`: Thông tin tạo tài khoản admin đầu tiên khi chạy seed.

**Các biến môi trường ở `frontend/.env`:**
- `VITE_API_URL`: URL của REST API (có hậu tố `/api`, ví dụ `http://localhost:5000/api`).
- `VITE_SOCKET_URL`: Origin của server Socket.io (không có `/api`, ví dụ `http://localhost:5000`).

### 3. Khởi tạo cơ sở dữ liệu & Tài khoản Admin đầu tiên

```bash
cd backend
npm run prisma:generate   # Sinh Prisma Client
npm run prisma:migrate    # Tạo/áp dụng migration vào PostgreSQL ở local
npm run seed              # Tạo tài khoản admin từ ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME
```

---

## Các lệnh thường dùng

### Chế độ Development

Chạy từ **thư mục gốc** để khởi động đồng thời cả backend (`http://localhost:5000`) và frontend (`http://localhost:5173`):

```bash
npm run dev
```

Hoặc chạy riêng từng phần từ thư mục gốc:
- `npm run dev:backend` — chỉ chạy backend (`ts-node-dev`)
- `npm run dev:frontend` — chỉ chạy frontend (`vite`)

### Kiểm tra & Build Production

Từ thư mục gốc:
- `npm run build` — build `backend` rồi `frontend`
- `npm run backup` — chạy script sao lưu (`backend/scripts/backup.ts`)

Từ thư mục `frontend/`:
- `npm run lint` — kiểm tra ESLint
- `npm run build` — kiểm tra TypeScript và đóng gói (`tsc -b && vite build`)

Từ thư mục `backend/`:
- `npm run build` — chạy `prisma generate && prisma migrate deploy && tsc`
- `npm start` — chạy bản build tại `dist/index.js`

> **Lưu ý:** Lệnh `npm run build` trong `backend/` sẽ thực thi `prisma migrate deploy` lên cơ sở dữ liệu được trỏ bởi `DIRECT_URL`. Không chạy lệnh này với biến môi trường production nếu chưa sẵn sàng áp dụng migration.

---

## Triển khai (Deployment)

- **Frontend**: Cấu hình sẵn cho Vercel tại `frontend/vercel.json` (SPA rewrite và cache assets).
- **Backend**: Build bằng `npm run build -w backend` và khởi chạy bằng `npm start -w backend`. Đảm bảo cấu hình đúng `FRONTEND_URL`, `COOKIE_SAMESITE` và `REDIS_URL` (nếu chạy nhiều instance).
