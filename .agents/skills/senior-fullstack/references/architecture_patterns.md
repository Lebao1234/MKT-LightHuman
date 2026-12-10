# Architecture Patterns (LightHuman)

## 1. Request Lifecycle & Security Layers

```text
Client (frontend/src/services/api.ts)
  │  Authorization: Bearer <in-memory JWT>
  │  X-Requested-With: XMLHttpRequest
  ▼
Express Middleware (backend/src/index.ts)
  ├── helmet + compression + cors(corsOriginHandler)
  ├── trust proxy = 1
  ├── uploadLimiter (POST matching UPLOAD_PATHS, 40 / 10m via HybridRateLimitStore)
  ├── authRoute (/api/auth): loginIpLimiter, loginAccountLimiter, registerLimiter, authLimiter
  └── apiRoute (/api): apiLimiter (300 / 1m by verified u:<id> or IP)
        ├── router.use(authenticateToken, approvedUser)
        ├── route-level authorizeRoles / requirePermission / upload
        ├── validate({ body, query, params }) -> req.valid
        └── controller (asyncHandler -> permissions check -> Prisma/Supabase -> response)
              │
              ▼ (thrown HttpError / PrismaClientKnownRequestError / MulterError)
        Central Error Middleware -> { error: string } (Vietnamese)
```

## 2. Authentication & Session Rotation
- **Access Token**: 15-minute JWT containing `{ id }` only (`helpers/session.ts`), stored in a module-scoped variable inside `frontend/src/services/api.ts`.
- **Refresh Token**: `lh_rt` `httpOnly` cookie scoped to `/api/auth`, hashed and persisted in PostgreSQL (`RefreshSession`), rotated on each `/api/auth/refresh`.
- **CSRF Defense (`middlewares/csrf.ts`)**: `requireSameOriginRequest` checks `Origin` against CORS allowlist and requires `X-Requested-With: XMLHttpRequest` on cookie endpoints.
- **Cross-Tab Refresh (`frontend/src/services/api.ts`)**: Uses an in-flight promise deduplicator per tab + browser Web Locks (`navigator.locks`) across tabs, retrying once on HTTP `409` if another tab just rotated the cookie.
- **Session Revocation**: `approvedUser` verifies `req.user.issuedAt >= changedAtSeconds - 1` against `passwordChangedAt` (via `userStatusCache`, invalidated immediately by `invalidateUserStatus`).

## 3. Authorization & Multi-Tenant Team Rules
- **Roles**: `admin` (full system + user management), `leader` (full team content, no `admin.*` permissions), `user` (own/assigned content + granular `permissions[]`).
- **Feature Permissions (`ALL_PERMISSIONS` in `helpers/permissions.ts`)**:
  - `media.view`, `media.manage`, `media.kpi`
  - `tasks.view`, `tasks.team`
  - `resources.view`, `resources.manage`
  - `admin.users`, `admin.roles`
- **Resource-Level Assertions**:
  - Posts/Campaigns/Channels check `assertCanEditPost`, `assertCanDeletePost`, `assertCanEditCampaign`, `assertCanEditChannel` inside controllers (`post_assignees` can edit posts but cannot delete them; orphaned `owner_id = null` records require manager/`media.manage`).
  - Personal Tasks lock strictly to owner/assignee even for admins unless explicitly scoped under team task rules.

## 4. Realtime, Timezone & Background Jobs
- **Socket.io (`sockets/socketManager.ts`)**: Optional `@socket.io/redis-adapter` when `REDIS_URL` is configured; pushes `Notification` events and live chat updates.
- **Scheduled Jobs (`jobs/taskReminder.ts`)**: Runs on a 60s interval, acquires a distributed Redis lock (`acquireJobLock`) so scaled instances do not send duplicate reminders, and computes business dates in `Asia/Ho_Chi_Minh` (`helpers/vnTime.ts`).
- **Graceful Shutdown**: Stops intervals, closes HTTP/Socket server, disconnects Prisma and Redis within a 10s timeout.

