---
name: software-architecture
description: Guide for quality-focused software architecture and OOP/Clean Architecture/DDD design in LightHuman. Use when designing new modules, refactoring large controllers/pages, isolating domain logic, or auditing separation of concerns.
---

# Software Architecture Development Skill

This skill provides guidance for quality-focused software development and architecture in `e:\MKT-LightHuman`. It is based on Clean Architecture, Domain-Driven Design (DDD), and object-oriented principles.

## Code Style Rules

### General Principles

- **Early return pattern**: Always use early returns when possible over nested conditions for better readability
- Avoid code duplication through creation of reusable functions, classes, and modules
- Decompose long (more than 80 lines of code) components and functions into multiple smaller components and functions. If they cannot be used anywhere else, keep them in the same file. If a file grows beyond ~200 lines of mixed responsibilities, split it into cohesive, domain-named modules
- Prefer arrow functions for stateless handlers/callbacks and clean TypeScript classes (`class`) for stateful abstractions, errors, and strategy/store implementations

### Best Practices

#### Library-First Approach

- **ALWAYS search existing project dependencies and proven libraries before writing custom code**
  - Reuse libraries already installed in `backend/package.json` and `frontend/package.json` (`prisma`, `zod`, `express-rate-limit`, `helmet`, `jsonwebtoken`, `bcryptjs`, `multer`, `@supabase/supabase-js`, `socket.io`, `redis`, `@tanstack/react-query`, `zustand`, `axios`, `lucide-react`, `exceljs`)
  - Avoid introducing redundant libraries when an existing one already covers the requirement
- **When custom code IS justified:**
  - Specific business logic unique to the LightHuman domain (e.g., `helpers/permissions.ts`, `helpers/vnTime.ts`, `helpers/notifyMentions.ts`)
  - Performance-critical paths with special requirements (e.g., `helpers/userStatusCache.ts`, `helpers/memoryCache.ts`)
  - When external dependencies would be overkill (e.g., `HybridRateLimitStore` Lua script instead of `rate-limit-redis`)
  - Security-sensitive code requiring full control (`helpers/session.ts`, `middlewares/auth.ts`, `middlewares/csrf.ts`, `frontend/src/services/api.ts`)
  - When existing solutions don't meet requirements after thorough evaluation

#### Architecture and Design

- **Clean Architecture, OOP & DDD Principles:**
  - Follow domain-driven design and LightHuman's ubiquitous language (Kênh/Channel, Chiến dịch/Campaign, Bài đăng/Post, Số liệu/Metric, KPI, Công việc/Task, Tài nguyên/Asset) — with user-facing copy, errors, and *why* comments in **Vietnamese**
  - Separate domain rules and authorization policies from HTTP transport (`req`/`res`) and React UI (`JSX`)
  - Use OOP classes/interfaces where state, lifecycle, or polymorphism exists (`HttpError`, `HybridRateLimitStore implements Store`, domain calculators/validators)
  - Define use cases clearly and keep boundaries explicit across `routes → validate → controller → domain/permissions → Prisma/Storage`
- **Naming Conventions:**
  - **AVOID** creating generic dumping-ground files: `utils.ts`, `misc.ts`, `common.ts`, `shared.ts`
  - **USE** domain-specific names: `permissions.ts`, `session.ts`, `rateLimitStore.ts`, `userStatusCache.ts`, `vnTime.ts`, `PostKanban.tsx`, `EngagementAreaChart.tsx`
  - Note: `backend/src/helpers/` and `frontend/src/components/common/` are existing directories in this repo — place only focused, domain-named files inside them rather than generic catch-all files
  - Each module should have a single, clear purpose
- **Separation of Concerns:**
  - Do NOT mix complex business rules, permission math, or raw API fetching inside React JSX components — move data orchestration to `frontend/src/hooks/` (TanStack Query), client state to `frontend/src/store/` (Zustand), and HTTP auth/refresh strictly to `frontend/src/services/api.ts`
  - Keep new/refactored backend controllers thin: input schemas belong in `backend/src/schemas/` (`validate`), permission rules in `backend/src/helpers/permissions.ts`, and reusable multi-step domain/DB workflows in focused domain/service helpers using `prisma.$transaction` rather than bloating HTTP handlers
  - Maintain clear boundaries between modules (`Media`, `Tasks`, `Resources`, `Auth`, `Admin`)

#### Anti-Patterns to Avoid

- **NIH (Not Invented Here) Syndrome:**
  - Don't replace LightHuman's established JWT + httpOnly refresh + Web Locks auth pipeline (`helpers/session.ts`, `frontend/src/services/api.ts`) or `HybridRateLimitStore` with ad-hoc custom tokens/caches
  - Don't write custom state management instead of TanStack Query / Zustand
  - Don't hand-roll request validation instead of Zod 4 schemas in `backend/src/schemas/`
- **Poor Architectural Choices:**
  - Mixing domain/permission logic with React UI components
  - Embedding complex multi-table queries or business calculations inline inside large Express route/controller handlers
  - Weakening security boundaries (`authenticateToken`, `approvedUser`, `requireSameOriginRequest`, `invalidateUserStatus`, `UPLOAD_PATHS` + `uploadLimiter`, object-level `helpers/permissions.ts`, `PrivateRoute`)
- **Generic Naming Anti-Patterns:**
  - `utils.ts` with 50 unrelated functions
  - `helpers/misc.ts` as a dumping ground
  - `common/shared.ts` with unclear purpose
- Remember: Every line of custom code is a liability that needs maintenance and verification

#### Code Quality

- Proper error handling with `asyncHandler` (`h`), typed `HttpError` (`badRequest`, `forbidden`, `notFound`), and centralized Prisma/Multer/CORS error mapping in `backend/src/index.ts` (avoid silent catches or raw internal errors)
- Break down complex logic into smaller, reusable functions or focused classes
- Avoid deep nesting (max 3 levels; prefer 1-2 with guard clauses)
- Keep functions focused and under ~50 lines when possible
- Keep files focused and decompose monolithic files cleanly without breaking dependent imports across `backend/` and `frontend/`

## Project Guardrails & Verification (LightHuman)

- **Security & Rate-Limit Preservation**: Architectural refactors must never remove or bypass `HybridRateLimitStore`, `userOrIpKey`, `/api/auth` limiters, `UPLOAD_PATHS` (`uploadLimiter`), `authenticateToken` + `approvedUser`, `requireSameOriginRequest`, `invalidateUserStatus`, `BigInt` `json replacer`, or `frontend/src/services/api.ts`.
- **Contract Sync**: Keep `Role` (`admin | leader | user`) and `ALL_PERMISSIONS` synced across `backend/prisma/schema.prisma`, `backend/src/helpers/permissions.ts`, and `frontend/src/constants/roles.ts`.
- **Safe Verification**:
  - `cd backend && npx tsc --noEmit` (do **not** run `backend` `npm run build` against live `.env` unless intending `prisma migrate deploy`)
  - `cd frontend && npm run lint && npm run build`

