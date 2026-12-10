# Bug Patterns Reference (LightHuman Stack)

Concrete failure patterns to inspect across `backend/` (TypeScript, Express, Prisma/PostgreSQL, Supabase Storage, Socket.io, Redis) and `frontend/` (React 19, TypeScript, TanStack Query, Zustand, Tailwind v4).

## 1. Security, Auth & Rate Limiting
- **Missing `approvedUser` on auth routes**: Adding a protected endpoint to `backend/src/routes/authRoute.ts` with only `authenticateToken` skips approval checks, `passwordChangedAt` JWT invalidation, and `req.user.role` / `permissions` hydration.
- **Stale `userStatusCache`**: Modifying `approved`, `role`, `permissions`, `password_changed_at`, or deleting a user without calling `invalidateUserStatus(userId)` leaves old privileges active for up to 60s.
- **Rate-limit bypass on uploads or auth**: Mounting `upload.single(...)` / `upload.array(...)` on a new `POST` route without adding its path to `UPLOAD_PATHS` in `backend/src/index.ts` lets callers hit `apiLimiter` (300/min) with 10MB RAM buffers instead of `uploadLimiter` (40/10m).
- **CSRF gap on cookie endpoints**: Reading `lh_rt` cookie without `requireSameOriginRequest` (`Origin` allowlist + `X-Requested-With: XMLHttpRequest`).
- **IDOR / Privilege escalation**: Trusting `owner_id`, `user_id`, or `role` from `req.body` instead of `req.user.id`, or checking `isManager` at the route level when post/campaign/channel/task rules live in `helpers/permissions.ts` (note: assignees can edit posts but cannot delete them; tasks: plain users see only tasks they own/are assigned/collaborate on, while `tasks.team` holders — admin, leader — may view/edit/delete team tasks, enforced in `TaskController.ts`).
- **Client token exposure**: Storing JWT access tokens in `localStorage` or creating a second `axios` / `fetch` instance outside `frontend/src/services/api.ts`.

## 2. TypeScript, Prisma & Storage Data
- **`BigInt` serialization crash**: Calling `JSON.stringify` directly on Prisma records containing `BigInt` (`views`, `reach`, `impressions`...) throws `TypeError: Do not know how to serialize a BigInt` outside Express `res.json` (which uses `app.set('json replacer', ...)`).
- **Non-atomic multi-step writes**: Creating/updating a `Post` plus `post_assignees` / `tags` / `metrics` outside `prisma.$transaction(...)` can leave partial records on failure.
- **Cross-store drift**: Failing to clean up or handle errors when coordinating PostgreSQL (`Prisma`, including `RefreshSession` and `Notification`) with Supabase Storage file uploads (`attachments` bucket).
- **Missing Zod validation**: Adding `POST`/`PUT`/`PATCH` or query-filtered `GET` routes without `validate({ body/query: ... })` from `backend/src/schemas/`.
- **Error leakage or swallowed errors**: Old controllers using manual `try/catch` vs `asyncHandler` (`h`) returning raw `err.message` (500) instead of `HttpError` / `forbidden` / `notFound` from `helpers/http.ts`.

## 3. Concurrency, Realtime & Jobs
- **Duplicate scheduled notifications**: Adding/modifying cron or interval work in `backend/src/jobs/` without `acquireJobLock` (multi-instance Redis lock) or `Asia/Ho_Chi_Minh` (`helpers/vnTime.ts`) date boundaries.
- **Missing `await` / fire-and-forget bugs**: Unawaited async DB writes or unhandled promise rejections inside Express callbacks or Socket.io handlers.
- **Leaked listeners / timers**: Registering `socket.on(...)` in React `useEffect` without returning an `off(...)` cleanup, or creating `setInterval` without clearing on graceful shutdown.

## 4. React 19, TanStack Query & UI
- **Stale query cache**: Mutating posts, tasks, KPIs, assets, or users without invalidating the corresponding TanStack Query keys in `frontend/src/hooks/`.
- **Broken Light/Dark contrast**: Hardcoding light-only or dark-only hex values instead of semantic CSS tokens from `frontend/src/index.css`, or breaking `LIGHT_ONLY_PATHS` (`/login`, `/register`).
- **Role/permission mismatch**: Changing `admin | leader | user` or `ALL_PERMISSIONS` on one side without updating `backend/prisma/schema.prisma`, `backend/src/helpers/permissions.ts`, and `frontend/src/constants/roles.ts`.

