# Defense-in-Depth Validation

## Overview

When fixing a bug caused by invalid data, missing authorization, or stale state, adding a check in only one place can be bypassed by another route, caller, or client state.

**Core principle:** Validate at every layer data passes through so the bug becomes structurally impossible.

## The Four Layers in LightHuman

### Layer 1: Boundary / Middleware Validation
- **Frontend UI & Types:** Enforce TypeScript contracts (`src/types/`) and form bounds before sending requests via `frontend/src/services/api.ts`.
- **Express Middleware:** Enforce `HybridRateLimitStore`, `UPLOAD_PATHS` (`uploadLimiter`), `requireSameOriginRequest`, `authenticateToken` + `approvedUser`, and Zod `validate({ body, query, params })`.

### Layer 2: Domain / Controller & Permission Guards
- Read sanitized payloads with `validBody<T>(req)` / `validQuery<T>(req)`.
- Enforce `authorizeRoles`, `requirePermission`, and ownership/assignee assertions (`assertCanEditPost`, `assertCanDeletePost`, `assertCanEditCampaign`, `assertCanEditChannel`) using `req.user.id`, never client-supplied IDs.
- Validate referenced IDs (`assertRefsExist`) and wrap multi-table writes in `prisma.$transaction`.

### Layer 3: Environment & Infrastructure Guards
- Startup secret verification (`JWT_SECRET` >= 32 chars -> `process.exit(1)`).
- Redis distributed lock (`acquireJobLock`) with safe single-instance fallback and `Asia/Ho_Chi_Minh` time boundaries (`helpers/vnTime.ts`).
- Safe error mapping (`HttpError`, `prismaErrorResponse`, `uploadErrorResponse`) returning clear Vietnamese messages without leaking internal stack traces.

### Layer 4: Cache Invalidation & Forensics
- Explicitly invalidate caches (`invalidateUserStatus`) when user state mutates, and invalidate TanStack Query keys on frontend mutations.
- Log unexpected server errors cleanly without secrets or raw access tokens.

