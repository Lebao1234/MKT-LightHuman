---
trigger: always_on
description: Mandatory Spec-Driven Development (SDD) rule — define and verify a clear specification before coding any feature, API, schema, or non-trivial change in LightHuman.
---

# Spec-Driven Development (SDD) — Mandatory Pre-Coding Rule

> Transforming ad-hoc coding into a structured, iterative workflow where the specification is the core artifact.

## Core Philosophy

Spec-Driven Development (SDD) prioritizes precise, structured specifications over immediate coding. Its value lies in eliminating the **"ambiguity tax"** — costly cycles of hallucination, security drift, and rework caused by vague requirements. The specification is the primary source of truth from which code, checks, and documentation are derived, pairing AI execution speed with engineering rigor and human orchestration.

---

## Mandatory Workflow (Before Writing Code)

Before writing implementation code for any feature, endpoint, schema change, UI flow, or non-trivial refactor/fix in `e:\MKT-LightHuman`, follow these three steps:

### 1. Inspect & Clarify First (No Guessing)
- Read the existing code across affected boundaries first (`backend/prisma/schema.prisma`, `backend/src/schemas/`, `backend/src/routes/`, `backend/src/controllers/`, `backend/src/helpers/permissions.ts`, `frontend/src/types/`, `frontend/src/hooks/`, `frontend/src/pages/`, `CLAUDE.md`).
- Surface ambiguities (permissions, edge cases, API contract, UI behavior, Light/Dark theme rules) and ask the user to clarify whenever material intent is uncertain rather than assuming.

### 2. Define the Specification Before Coding
State a clear, machine-readable/structured **Spec** (as an implementation plan artifact for multi-file/complex work, or a concise structured spec block in chat for smaller scoped tasks) covering:

1. **Goal & Atomic Scope**: What changes, which layers/files are touched (`backend` / `frontend` / `prisma`), and what stays untouched.
2. **Contracts & Data Flow**:
   - Prisma schema/enums (if any) and `BigInt` handling (`json replacer` in `backend/src/index.ts`).
   - Zod 4 validation schemas (`backend/src/schemas/`) and Express route + controller behavior (`validBody`/`validQuery`, `asyncHandler`, `HttpError`).
   - Frontend types (`frontend/src/types/`), `frontend/src/services/api.ts` endpoints, and TanStack Query keys/invalidations (`frontend/src/hooks/`).
3. **OOP, Security & Rate-Limit Guardrails (Non-Negotiable)**:
   - Rate limits: preserve `HybridRateLimitStore`, `userOrIpKey`, `/api/auth` limiters, and register any new `POST` upload route in `UPLOAD_PATHS`.
   - Auth & CSRF: preserve `authenticateToken` + `approvedUser` (including protected `authRoute.ts` endpoints), `requireSameOriginRequest` on cookie routes, `invalidateUserStatus(userId)` on user status/role/permission/password mutations, and in-memory JWT handling in `services/api.ts` (never `localStorage`).
   - Authorization: sync `Role` (`admin | leader | user`) + `ALL_PERMISSIONS` across `schema.prisma`, `helpers/permissions.ts`, and `frontend/src/constants/roles.ts`; enforce object-level checks (`assertCanEdit*`, `assertCanDeletePost`, task locks) and `PrivateRoute`.
   - OOP & clean layering: encapsulate stateful abstractions/errors in cohesive classes (`HttpError`, `HybridRateLimitStore`) and keep handlers modular.
4. **UI & Language Spec**:
   - All UI labels, validation/error messages, empty states, and comments in **Vietnamese** (`<html lang="vi">`).
   - Reuse Tailwind v4 Light/Luxury Dark tokens (`frontend/src/index.css`), `Inter` font, `React.lazy()`, and shared components.
5. **Atomic Task Decomposition & Acceptance Criteria**:
   - Ordered checklist of small, verifiable implementation tasks.
   - Explicit verification commands and edge-case checks that prove completion.

### 3. Implement Strictly Against the Spec & Verify
- Execute each atomic task cleanly according to the spec and active `.agents/skills/*` (`clean-code`, `software-architecture`, `frontend-design`, `react-vite-best-practices`, `senior-fullstack`, `web-performance-optimization`, `systematic-debugging`, `code-reviewer`).
- If requirements or technical findings diverge from the spec during implementation, update the spec first instead of silently drifting.
- Verify safely after final edits (`cd backend && npx tsc --noEmit` — plus `npx prisma validate` if schema changed, avoiding unsafe `prisma migrate deploy` runs — and `cd frontend && npm run lint && npm run build`) before reporting completion.

