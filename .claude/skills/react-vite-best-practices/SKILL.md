---
name: react-vite-best-practices
description: React 19 + Vite + React Router v7 + TanStack Query + Express architecture principles for LightHuman (adapted from Next.js App Router principles to this CSR SPA + REST/Socket monorepo). Covers component boundaries, data fetching, routing, mutations, caching, bundle splitting, and security/rate-limit preservation.
---

# React + Vite Best Practices (LightHuman)

> Rào chắn dự án (xác thực, phân quyền, rate-limit, tiếng Việt, lệnh kiểm chứng) nằm ở **`.claude/agents/lighthuman-coder.md`** — nguồn chuẩn duy nhất.

> Architectural principles for LightHuman's **React 19 + Vite 8 + React Router DOM v7 + TanStack Query v5 + Express 4** monorepo (adapted from Next.js App Router concepts — do **not** introduce `'use client'`, `'use server'`, `next/*`, or `app/page.tsx` conventions in this codebase).

---

## 1. Component Boundaries: Data Containers vs Presentational UI

### Decision Tree

```text
What does this component need?
│
├── Interactive local state, DOM refs, forms, event handlers
│   └── Feature / Interactive UI component (`src/components/**`, `src/pages/**`)
│
├── Server data fetching, route params, permission checks
│   └── Page container + TanStack Query hook (`src/pages/**` + `src/hooks/**`)
│
└── Pure layout / display (badges, cards, charts, rows)
    └── Stateless presentational component receiving typed props (`src/components/common/**`, `MediaUi.tsx`)
```

### By Default

| Layer | Responsibility |
|-------|----------------|
| **Pages (`src/pages/**`)** | Route params, page-level layout, permission awareness, composing feature sections |
| **Hooks (`src/hooks/**`)** | TanStack Query fetching, cache invalidation, optimistic updates, shared UI behaviors |
| **Components (`src/components/**`)** | Reusable stateless/controlled UI primitives using LightHuman CSS tokens |

---

## 2. Data Fetching & Client State Patterns

### Single Authenticated Client (`frontend/src/services/api.ts`)

- **Always** call backend APIs through the shared `api` axios instance in `frontend/src/services/api.ts`:
  - Access token (15 min JWT) is held **strictly in memory** (never `localStorage`).
  - Refresh token uses `httpOnly` cookie (`lh_rt`) with automatic 401 refresh + Web Locks cross-tab locking + `X-Requested-With: XMLHttpRequest` CSRF protection.
- Never instantiate a separate `axios` or `fetch` client for authenticated endpoints.

### Data Flow & Caching Strategy

| Data Type | Pattern |
|-----------|---------|
| **Server data (posts, tasks, KPIs, assets, users)** | TanStack Query hooks (`src/hooks/useMedia.ts`, `useTasks.ts`, `useResourceAssets.ts`, `useUsers.ts`, `useProfile.ts`) |
| **Client & realtime state** | Contexts (Zustand chỉ trong `lib/notify.ts`) (`AuthContext`, `SocketContext`, `SidebarContext`, `ThemeProvider`) |
| **Mutations (create/update/delete)** | Mutation hook calling `api` → `queryClient.invalidateQueries(...)` → Vietnamese feedback via `useFeedback` / `GlobalToast` |

Default `queryClient` (`frontend/src/lib/react-query.ts`): `staleTime: 5 minutes`, `refetchOnWindowFocus: false`, `retry: 1`. Override `staleTime` per query only when fresher polling/refetching is required.

---

## 3. Routing, Auth Guards & Boundaries (`frontend/src/App.tsx`)

### File & Component Conventions

| Role | LightHuman Equivalent |
|------|-----------------------|
| Route UI | Lazy-loaded page in `src/pages/**` (`React.lazy(...)`) |
| Shared shell | `AppLayout` (`src/components/Layout/AppLayout.tsx`) + `Sidebar` |
| Loading state | `<Suspense fallback={<RouteFallback />}>` + `.skeleton` placeholders |
| Error boundary | `<ErrorBoundary>` (`src/components/ErrorBoundary.tsx`) |
| Denied / unauthorized | `<NoAccessPage />` rendered by `<PrivateRoute>` (keeps URL & explains reason in Vietnamese) |
| First-paint auth pages | Static imports for `Login` and `Register` only |

### Route Organization Rules

- Wrap every protected route in `<PrivateRoute allowedRoles={...} requiredPermissions={...}>` keeping roles (`admin | leader | user`) and `PermissionKey` synchronized with `backend/src/helpers/permissions.ts` and `backend/prisma/schema.prisma`.
- When sharing a page component across routes with different filters (e.g., `/media/posts` and `/media/videos` sharing `<PostsPage />`), pass a distinct `key` prop so React remounts cleanly.
- Provider order in `App.tsx`: `ThemeProvider → AuthProvider → SocketProvider → SidebarProvider`.

---

## 4. Backend Endpoints & Mutations (Express 4 + Zod 4)

Instead of Next.js Route Handlers or Server Actions, mutations hit versioned REST endpoints in `backend/src/routes/api.ts` and `backend/src/routes/authRoute.ts`:

- **Validation**: Validate every `body`/`query`/`params` with Zod 4 schemas (`backend/src/schemas/`) via `validate(...)` and read sanitized values with `validBody<T>(req)` / `validQuery<T>(req)`.
- **Security & Rate-Limit Invariants**:
  - Keep `authenticateToken` + `approvedUser` on every protected route (including protected `/api/auth` routes), `requireSameOriginRequest` on cookie routes (`/auth/refresh`, `/auth/logout`), and `invalidateUserStatus(userId)` on user status/role/permission/password changes.
  - Keep `HybridRateLimitStore` (`userOrIpKey`, `/api/auth` limiters) and register any new `POST` multer upload route in `UPLOAD_PATHS` in `backend/src/index.ts` so `uploadLimiter` protects server memory.
  - Enforce object-level ownership/assignee permissions via `helpers/permissions.ts` (`assertCanEditPost`, `assertCanDeletePost`, `assertCanEditCampaign`, `assertCanEditChannel`, task owner/assignee lock) and wrap multi-table mutations in `prisma.$transaction`.
  - Keep `BigInt` JSON replacer in `index.ts` and return clear Vietnamese error messages via `HttpError` (`badRequest`, `forbidden`, `notFound`).

---

## 5. Performance & Bundle Principles (`frontend/vite.config.ts`)

- **Code Splitting**: Keep `React.lazy()` on all non-auth routes and let Rollup split heavy optional packages (`exceljs`, `file-saver`, `socket.io-client`, `engine.io-client`) dynamically on demand.
- **Keep `vendor-react` Minimal**: Only core React packages (`react`, `react-dom`, `react-router`, `react-router-dom`, `scheduler`) belong in `vendor-react`; match `manualChunks` by exact package name, never substring (`id.includes('react')`).
- **UI Polish**: Reserve async layout height with `.skeleton`, set explicit image dimensions/`aspect-ratio`, respect `usePrefersReducedMotion`, and keep `themeBootScript()` (`<!--theme-boot-->`) intact so Light/Luxury Dark classes apply before first paint.

---

## 6. Metadata, Fonts & Vietnamese Language (`frontend/index.html`)

- Keep `<html lang="vi">` and Vietnamese `<title>` / `<meta name="description">`.
- Keep **Inter** (`400`, `500`, `600`, `700`) loaded non-blockingly (`preload` + `media="print" onload="this.media='all'"`) for full Vietnamese diacritic support.
- All UI labels, empty states, validation messages, toasts, and code comments must be in **Vietnamese**.

---

## 7. Caching Boundaries (`frontend/vercel.json`)

| Layer | Rule |
|-------|------|
| Static build assets (`/assets/*`, images) | `public, max-age=31536000, immutable` in `frontend/vercel.json` |
| Authenticated API responses (`/api/*`) | **Never** public-cache on CDN/shared proxies |
| Client server-state cache | Managed via TanStack Query `staleTime` and `queryClient.invalidateQueries` |

---

## 8. Anti-Patterns

| ❌ Don't | ✅ Do |
|----------|-------|
| Write `'use client'`, `'use server'`, `next/*`, or Next App Router files | Use React 19 + Vite + React Router v7 + Express patterns |
| Static-import every page in `App.tsx` | Keep `Login`/`Register` static; use `React.lazy()` for all feature pages |
| Create extra `axios`/`fetch` clients or store JWT in `localStorage` | Use `frontend/src/services/api.ts` exclusively |
| Put heavy libs (`exceljs`, `file-saver`) in `vendor` | Let Rollup dynamic-split them only where imported |
| Hardcode light/dark colors or bypass `PrivateRoute` | Use CSS tokens from `index.css` and enforce `PrivateRoute` + backend guards |
| Skip loading/error states or leave raw English errors | Use `RouteFallback`, `ErrorBoundary`, `.skeleton`, and Vietnamese messages |

---

## 9. Project Structure (LightHuman)

```text
frontend/src/
├── App.tsx                # Provider stack, lazy routes, PrivateRoute guards
├── index.css              # Tailwind v4 @theme & Light/Luxury Dark tokens
├── constants/roles.ts     # Roles & PermissionKey synced with backend
├── context/               # AuthContext, SocketContext, SidebarContext
├── hooks/                 # TanStack Query hooks & shared UI hooks
├── lib/                   # react-query.ts, themeConfig.ts, notify.ts (Zustand)
├── pages/                 # Lazy-loaded route pages (Admin, Auth, Dashboard, Media, Resources, Settings, Tasks, User)
├── services/api.ts        # Single axios client + refresh/Web Locks
└── components/            # ThemeProvider, ErrorBoundary, RouteFallback, Layout/, Media/, common/, Button/, reports/

backend/src/
├── index.ts               # Express app, Helmet/CORS, HybridRateLimitStore, BigInt replacer, error handler
├── routes/                # authRoute.ts, api.ts (router-level auth + Zod validate)
├── schemas/               # Zod 4 validation schemas (Vietnamese messages)
├── controllers/           # Thin controllers + permissions checks + Prisma
├── helpers/               # http.ts, permissions.ts, session.ts, rateLimitStore.ts, userStatusCache.ts, vnTime.ts
├── middlewares/           # auth.ts, csrf.ts, upload.ts, validate.ts
├── jobs/                  # taskReminder.ts (Redis job lock + VN time)
└── sockets/               # socketManager.ts
```

---

## Verification

```bash
cd frontend && npm run lint && npm run build
cd backend && npx tsc --noEmit
cd backend && npm run test:api   # khi đổi hợp đồng API
```

