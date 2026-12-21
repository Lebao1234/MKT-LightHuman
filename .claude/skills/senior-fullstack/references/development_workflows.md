# Development Workflows (LightHuman)

## 1. Environment Setup
1. Copy `backend/.env.example` → `backend/.env` and `frontend/.env.example` → `frontend/.env`.
2. Ensure required backend variables are set:
   - `JWT_SECRET` (minimum 32 characters — startup exits with code `1` otherwise)
   - `DATABASE_URL` (pooled port `6543` for runtime) and `DIRECT_URL` (direct port `5432` for Prisma migrations)
   - `FRONTEND_URL` (comma-separated allowed origins for CORS/CSRF)
   - `COOKIE_SAMESITE` (`lax` same-site, `none` cross-site HTTPS)
   - `SUPABASE_URL` & `SUPABASE_SECRET_KEY` (for `attachments` storage)
   - `REDIS_URL` (optional; enables shared rate-limit counters, Socket.io Redis adapter, and distributed job locks)
3. Ensure frontend variables are set: `VITE_API_URL` (ending in `/api`) and `VITE_SOCKET_URL` (without `/api`).
4. Run `npm run dev` from repo root to start backend (`:5000`) and frontend (`:5173`) concurrently.

## 2. Feature Implementation Checklist

### Backend Feature
1. **Schema**: If changing DB tables/enums, update `backend/prisma/schema.prisma` and run `npm run prisma:generate` (and `npm run prisma:migrate` locally). If adding a role or `PermissionKey`, sync `helpers/permissions.ts` and `frontend/src/constants/roles.ts`.
2. **Validation**: Add or update Zod schema in `backend/src/schemas/` with clear Vietnamese validation messages.
3. **Route & Guards**: Register in `backend/src/routes/api.ts` (inherits `authenticateToken`, `approvedUser`, `apiLimiter`). Add `authorizeRoles` / `requirePermission`, `validate(...)`, and if handling file uploads via `upload`, add the route path to `UPLOAD_PATHS` in `backend/src/index.ts`.
4. **Controller**: Wrap handler with `asyncHandler` (`h`), extract validated payload with `validBody` / `validQuery`, enforce resource permissions via `helpers/permissions.ts`, wrap multi-table writes in `prisma.$transaction`, and throw `HttpError` (`badRequest`, `forbidden`, `notFound`).
5. **Side Effects**: Call `invalidateUserStatus(id)` on user state/role/password changes; emit socket notifications cleanly without `BigInt` raw serialization issues.

### Frontend Feature
1. **Types & API**: Add interfaces in `frontend/src/types/` and API functions using the single client in `frontend/src/services/api.ts`.
2. **Hooks**: Wrap queries/mutations with TanStack Query in `frontend/src/hooks/`, invalidating affected query keys on mutation success.
3. **UI & Routing**: Reuse shared components (`components/common/`, `Button/`, `Layout/`), follow `frontend/src/index.css` Light/Luxury Dark tokens and Vietnamese copy, lazy-load new pages with `React.lazy()` in `App.tsx`, and wrap with `PrivateRoute`.

## 3. Safe Verification Commands
The project does not have an automated test runner (`npm test`). Verify every change using:

```bash
# 1. Backend TypeScript & Prisma schema validation (SAFE — does not apply DB migrations)
cd backend
npx prisma validate
npx tsc --noEmit

# 2. Frontend ESLint, TypeScript, and Vite build
cd frontend
npm run lint
npm run build
```

> **Caution**: `backend`'s `npm run build` executes `prisma generate && prisma migrate deploy && tsc`. Do not run it blindly when `DIRECT_URL` points to a production/shared database unless you explicitly intend to deploy migrations.

## 4. Troubleshooting Quick Reference
- **Server exits immediately on boot**: Check `JWT_SECRET` length (`>= 32` chars) and PostgreSQL connectivity (`DATABASE_URL`).
- **401 loop or 409 on refresh**: Verify `FRONTEND_URL` matches the browser origin, `COOKIE_SAMESITE` fits HTTP/HTTPS topology, and requests go through `frontend/src/services/api.ts` (sending `withCredentials: true` and `X-Requested-With: XMLHttpRequest`).
- **Permission changes appear delayed up to 60s**: Verify the mutation calls `invalidateUserStatus(userId)` (`helpers/userStatusCache.ts`).
- **500 `Do not know how to serialize a BigInt`**: Avoid raw `JSON.stringify` on Prisma rows with `BigInt` columns; let Express `res.json` use its `json replacer` or convert explicitly.
- **429 Too Many Requests on uploads or API**: Check `UPLOAD_PATHS` and `HybridRateLimitStore` prefixes in `backend/src/index.ts`.

