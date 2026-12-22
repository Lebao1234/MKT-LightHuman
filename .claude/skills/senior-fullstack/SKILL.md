---
name: senior-fullstack
description: Comprehensive fullstack development skill adapted for LightHuman (React 19, TypeScript, Vite, Tailwind CSS v4, Node.js, Express 4, Prisma 6 / PostgreSQL, Supabase Storage, Redis, Socket.io). Covers end-to-end feature delivery, OOP and clean layered architecture, security and rate-limit invariants, performance, and verification workflows. Use when building new features, designing APIs or UI flows, refactoring modules, or auditing fullstack code quality.
---

# Senior Fullstack

Complete engineering guide for designing, implementing, and hardening fullstack features in `e:\MKT-LightHuman` while preserving object-oriented abstractions, security boundaries, rate limiting, and production reliability.

## Tech Stack (LightHuman)

- **Language & Runtime**: TypeScript across both workspaces, Node `22.15.0` (`.nvmrc`), npm workspaces monorepo (`backend`, `frontend`).
- **Backend**: Express 4, Prisma 6 (PostgreSQL), Supabase Storage (`@supabase/supabase-js`), Socket.io 4 (`@socket.io/redis-adapter`), Redis (`redis`), Zod 4, Multer (memory storage, 10MB max), Helmet, CORS, `express-rate-limit`, `bcryptjs`, `jsonwebtoken`.
- **Frontend**: React 19, Vite 8, Tailwind CSS v4 (`@tailwindcss/postcss`), React Router DOM v7 (`React.lazy()`), TanStack Query v5, Zustand v5 (chỉ `lib/notify.ts`), Axios (single client in `frontend/src/services/api.ts`), `lucide-react`.
- **Language Convention**: All UI copy, error messages, validation messages, and code comments must be written in **Vietnamese** (`<html lang="vi">`).

## Core Capabilities & Architecture

### 1. Layered Backend Design & OOP Abstractions

Keep responsibilities cleanly separated across backend layers (`backend/src/`):

- **Routes (`routes/api.ts`, `routes/authRoute.ts`)**: Mount auth, permission, upload, and Zod `validate({ body, query, params })` middleware declaratively. Never push business rules into route definitions.
- **Validation (`schemas/`, `middlewares/validate.ts`)**: Define strict Zod 4 schemas with Vietnamese messages. Read validated payloads via `validBody<T>(req)` and `validQuery<T>(req)` (`req.valid`), never trusting raw `req.body`/`req.query`.
- **Controllers (`controllers/`)**: Wrap new async handlers in `asyncHandler` (`h` from `helpers/http.ts`), enforce resource-level permissions via `helpers/permissions.ts`, execute multi-step DB mutations inside `prisma.$transaction(...)`, and throw typed `HttpError` (`badRequest`, `forbidden`, `notFound`) so centralized error handling in `index.ts` maps Prisma/Multer/CORS/domain errors consistently.
- **OOP & Stateful Encapsulation (`helpers/`)**: Use cohesive classes with explicit state, interfaces, and clear lifecycle methods for cross-cutting infrastructure—matching `HttpError` (`helpers/http.ts`), `HybridRateLimitStore implements Store` (`helpers/rateLimitStore.ts`), and bounded cache helpers (`helpers/memoryCache.ts`, `helpers/userStatusCache.ts`). Keep helpers single-purpose and avoid duplicating business logic across controllers.

### 2. Security, Auth & Rate-Limit Invariants (Non-Negotiable)

> Rào chắn dự án (xác thực, phân quyền, rate-limit, tiếng Việt, lệnh kiểm chứng) nằm ở **`.claude/agents/lighthuman-coder.md`** — nguồn chuẩn duy nhất. Đọc mục 3 ở đó trước khi sửa route, controller, phân quyền hoặc auth.

## Reference Documentation

Read the detailed project guides in `references/` when designing or auditing work:

- `references/tech_stack_guide.md` — Stack patterns, Prisma/BigInt rules, OOP helper conventions, Tailwind v4 tokens, and anti-patterns to avoid.
- `references/architecture_patterns.md` — Request lifecycle, auth/rate-limit/RBAC flows, realtime Socket.io, Redis job locks, and upload pipelines.
- `references/development_workflows.md` — End-to-end feature workflow, environment setup, safe build/typecheck/lint verification, and troubleshooting.

## Development Workflow

### 1. Inspect Existing Contracts First

Before adding an endpoint, schema, or UI page:
- Check `backend/prisma/schema.prisma`, `backend/src/schemas/`, `backend/src/routes/api.ts`, and `frontend/src/types/` so types, enums, and Vietnamese error/UI strings align end-to-end.
- Check `CLAUDE.md` and actual source files (`README.md` is outdated).

### 2. Implement with Safety & Verification

- Backend: add Zod schema → mount route with permissions + `UPLOAD_PATHS` (if file upload) → implement controller with `asyncHandler` + `prisma.$transaction` when multi-write → emit realtime updates safely without raw `JSON.stringify` on `BigInt`.
- Frontend: define types (`src/types/`) → add TanStack Query hook (`src/hooks/`) using `services/api.ts` → build lazy-loaded component/page reusing `src/components/` primitives and `src/index.css` tokens.

### 3. Run Static & Build Checks

Verify every change with (API behaviour is covered by Playwright tests in `backend/tests/api/`):

```bash
# Workspace dev (backend :5000 + frontend :5173)
npm run dev

# Safe backend typecheck (avoid running backend `npm run build` blindly because it runs `prisma migrate deploy`)
cd backend && npx tsc --noEmit && npx prisma validate

# API tests on local Docker Postgres (one-time: npm run test:api:db)
cd backend && npm run test:api

# Frontend lint, typecheck, and production bundle
cd frontend && npm run lint && npm run build
```

## Best Practices Summary

- **Correctness & OOP**: Encapsulate stateful/reusable infrastructure in clean classes or focused helpers; keep controller handlers thin and deterministic.
- **Performance**: Bound list queries (`take`/`pagination`), avoid N+1 Prisma queries (`include`/`select`), use `userStatusCache` and `HybridRateLimitStore`, and keep `React.lazy()` code splitting intact.
- **Security**: Validate every input with Zod, parameterize via Prisma, enforce `authenticateToken` + `approvedUser` + object-level `helpers/permissions.ts`, preserve rate limiters and CSRF checks, and sanitize file names/sizes before Supabase uploads.
- **Maintainability**: Keep UI, validation messages, and code comments in clear Vietnamese; reuse existing shared helpers and components before creating new abstractions.

