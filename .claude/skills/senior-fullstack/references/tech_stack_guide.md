# Tech Stack Guide (LightHuman)

## 1. Backend Stack (`backend/`)
- **Express 4 + TypeScript**: Entry point `backend/src/index.ts` wires `helmet`, `compression`, `cors` (`config/cors.ts`), `express.json({ limit: '1mb' })`, a global `json replacer` for `BigInt`, rate limiters, `authRoute`, `apiRoute`, and centralized error middleware.
- **PostgreSQL + Prisma 6 (`backend/prisma/schema.prisma`)**:
  - Relational models (`User`, `Channel`, `Campaign`, `Post`, `PostChannel`, `PostAssignee`, `PostMetric`, `Tag`, `PostTag`, `PostDocument`, `Exchange`, `Task`, `TaskCollaborator`, `Asset`, `AssetUsage`, `Customer`, `CustomerContact`, `CustomerDocument`, `TeamReportShare`, `CampaignPlanShare`, `ChannelMetric`, `Kpi`, `AdminTool`, `SupportRequest`) plus session/notification models (`RefreshSession`, `Notification`).
  - **BigInt rule**: Metric counters (`views`, `reach`, `impressions`, etc.) are `BigInt`. Express `res.json` converts them safely via `app.set('json replacer', ...)`. Never call raw `JSON.stringify(row)` outside `res.json` without converting `BigInt`.
- **OOP & Helper Classes (`backend/src/helpers/`)**:
  - `HttpError` (`helpers/http.ts`) + `badRequest`/`forbidden`/`notFound` + `asyncHandler` (`h`) for consistent error propagation.
  - `HybridRateLimitStore` (`helpers/rateLimitStore.ts`) implementing `express-rate-limit`'s `Store` interface with atomic Redis Lua execution and `MemoryStore` fallback.
  - `memoryCache.ts` & `userStatusCache.ts` for bounded in-memory caching with explicit invalidation (`invalidateUserStatus`).
- **Validation (`backend/src/schemas/` + `middlewares/validate.ts`)**:
  - Use Zod 4 schemas with Vietnamese validation messages and `.strict()` / explicit keys where appropriate.
  - Read sanitized values with `validBody<T>(req)` and `validQuery<T>(req)`. `dropUndefined` strips top-level `undefined` keys so `key in data` checks distinguish omitted fields from explicit `null`/empty updates.
- **Storage (`config/supabase.ts`, `middlewares/upload.ts`)**:
  - Multer keeps uploads in RAM (10MB max) before streaming to Supabase Storage (`attachments` bucket). Always clean filenames with `cleanFileNameForStorage` (`helpers/fileUtils.ts`).

## 2. Frontend Stack (`frontend/`)
- **React 19 + Vite 8 + TypeScript**: Lazy-loaded route chunks in `src/App.tsx`, provider hierarchy `Theme → Auth → Socket → Sidebar`.
- **Tailwind CSS v4 (`src/index.css`, `src/lib/themeConfig.ts`)**:
  - Luxury Black & Gold + Ivory Light/Dark CSS variables (`@theme` and `.dark`/`.theme-luxury-dark`), Inter font (`400/500/600/700`), `.tnum` tabular numerals.
  - Light-only paths (`LIGHT_ONLY_PATHS = ['/login', '/register']`) handled by both `ThemeProvider` and `themeBootScript()`.
- **Data & Realtime**:
  - **TanStack Query v5 (`src/hooks/`)**: Server state fetching, pagination, optimistic/invalidated mutations.
  - **Zustand v5**: chỉ dùng trong `src/lib/notify.ts` (toast/thông báo). Không có `src/store/`.
  - **Axios (`src/services/api.ts`)**: Single shared client holding access token strictly in memory and handling 401 refresh rotation + Web Locks.
  - **Socket.io-client**: Chỉ nhận thông báo realtime (chat và trạng thái online đã gỡ); always clean up socket listeners on React unmount.

## 3. Anti-Patterns to Avoid
- Creating a second axios/fetch instance for authenticated requests or saving JWTs in `localStorage`.
- Adding `upload` multer routes without adding the path to `UPLOAD_PATHS` in `backend/src/index.ts`.
- Mounting user-specific routes on `authRoute.ts` without both `authenticateToken` and `approvedUser`.
- Modifying user approval/role/permissions/password without calling `invalidateUserStatus`.
- Running unbounded `prisma.*.findMany()` without `take`/pagination (especially on assets, posts, or metrics).
- Duplicating role checks in frontend/backend with mismatched enum keys instead of syncing `schema.prisma`, `helpers/permissions.ts`, and `frontend/src/constants/roles.ts`.

