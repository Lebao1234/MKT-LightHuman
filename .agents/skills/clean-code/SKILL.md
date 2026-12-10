---
name: clean-code
description: Pragmatic coding standards for LightHuman (TypeScript monorepo — React 19, Vite, Express 4, Prisma 6) — concise, direct, OOP-friendly, no over-engineering, no redundant comments, and strict security/rate-limit preservation.
metadata:
  version: "2.0"
  priority: CRITICAL
---

# Clean Code - Pragmatic AI Coding Standards

> **CRITICAL SKILL** - Be **concise, direct, and solution-focused**.

---

## Core Principles

| Principle | Rule |
|-----------|------|
| **SRP** | Single Responsibility - each function/class does ONE thing |
| **DRY** | Don't Repeat Yourself - extract duplicates, reuse |
| **KISS** | Keep It Simple - simplest solution that works |
| **YAGNI** | You Aren't Gonna Need It - don't build unused features |
| **Boy Scout** | Leave code cleaner than you found it |

---

## Naming Rules

| Element | Convention |
|---------|------------|
| **Variables** | Reveal intent: `userCount` not `n` |
| **Functions** | Verb + noun: `getUserById()` not `user()` |
| **Booleans** | Question form: `isActive`, `hasPermission`, `canEdit` |
| **Constants** | SCREAMING_SNAKE: `MAX_RETRY_COUNT` |

> **Rule:** If you need a comment to explain a name, rename it.

---

## Function Rules

| Rule | Description |
|------|-------------|
| **Small** | Max 20 lines, ideally 5-10 |
| **One Thing** | Does one thing, does it well |
| **One Level** | One level of abstraction per function |
| **Few Args** | Max 3 arguments, prefer 0-2 |
| **No Side Effects** | Don't mutate inputs unexpectedly |

---

## Code Structure

| Pattern | Apply |
|---------|-------|
| **Guard Clauses** | Early returns for edge cases |
| **Flat > Nested** | Avoid deep nesting (max 2 levels) |
| **Composition** | Small functions composed together |
| **Colocation** | Keep related code close |

---

## AI Coding Style

| Situation | Action |
|-----------|--------|
| User asks for feature | Write it directly |
| User reports bug | Fix it, don't explain |
| No clear requirement | Ask, don't assume |

---

## Anti-Patterns (DON'T)

| ❌ Pattern | ✅ Fix |
|-----------|-------|
| Comment every line | Delete obvious *what* comments; keep *why* comments in Vietnamese |
| Helper for one-liner | Inline the code |
| Factory for 2 objects | Direct instantiation |
| utils.ts with 1 function | Put code where used |
| "First we import..." | Just write code |
| Deep nesting | Guard clauses |
| Magic numbers | Named constants |
| God functions | Split by responsibility |

---

## 🔴 Project Guardrails (LightHuman — OOP, Language, Security & Rate Limit)

> Never sacrifice object-oriented structure, security checks, or rate limiting in the name of brevity:

- **Language & Comments (`CLAUDE.md`)**: Write all UI labels, validation/error messages, and meaningful *why* comments in **Vietnamese** (`tiếng Việt`). Never delete existing security/domain *why* comments (e.g., explaining `userStatusCache`, `HybridRateLimitStore`, `UPLOAD_PATHS`, `passwordChangedAt`, or Web Locks).
- **OOP & Strict TypeScript**: Backend uses `strict: true` (`backend/tsconfig.json`). Preserve clean OOP classes and interfaces (`HttpError` in `helpers/http.ts`, `HybridRateLimitStore implements Store` in `helpers/rateLimitStore.ts`, bounded caches in `helpers/memoryCache.ts`). Avoid `any` in new TypeScript code; read validated inputs via `validBody<T>(req)` / `validQuery<T>(req)`.
- **Security & Rate-Limit Invariants (DO NOT SIMPLIFY AWAY)**:
  - Keep `HybridRateLimitStore` (`userOrIpKey`, `/api/auth` limiters, and register any new `POST` multer upload route in `UPLOAD_PATHS` in `backend/src/index.ts`).
  - Keep `authenticateToken` + `approvedUser` on protected routes (including `authRoute.ts`), `requireSameOriginRequest` on cookie routes, and `invalidateUserStatus(userId)` on user status/role/permission/password changes.
  - Keep Zod `validate(...)` schemas, `authorizeRoles`, `requirePermission`, and ownership/assignee guards (`helpers/permissions.ts`), plus `prisma.$transaction` on multi-step writes.
  - Keep `frontend/src/services/api.ts` as the sole authenticated axios client (never store access tokens in `localStorage`).

---

## 🔴 Before Editing ANY File (THINK FIRST!)

**Before changing a file, ask yourself:**

| Question | Why |
|----------|-----|
| **What imports this file?** | They might break |
| **What does this file import?** | Interface changes |
| **What contracts depend on this?** | Shared schemas/types/permissions might drift |
| **Is this a shared component?** | Multiple places affected |

**Quick Check (example in LightHuman):**
```text
File to edit: backend/src/helpers/permissions.ts
└── Who imports/mirrors this? → backend/src/routes/api.ts, controllers/*, backend/prisma/schema.prisma, frontend/src/constants/roles.ts
└── Do they need changes too? → Sync Role / ALL_PERMISSIONS and function signatures
```

> 🔴 **Rule:** Edit the file + all dependent files in the SAME task.
> 🔴 **Never leave broken imports or missing updates.**

---

## Summary

| Do | Don't |
|----|-------|
| Write code directly | Write tutorials |
| Let code self-document | Add obvious *what* comments |
| Fix bugs immediately | Explain the fix first |
| Inline trivial wrappers | Create unnecessary files |
| Name things clearly | Use cryptic abbreviations |
| Keep functions small & flat | Write 100+ line God functions |
| Preserve OOP, auth & rate-limit guards | Strip security or validation for brevity |

> **Remember: The user wants clean, working, secure code — not a programming lesson.**

---

## 🔴 Self-Check Before Completing (MANDATORY)

**Before saying "task complete", verify:**

| Check | Question |
|-------|----------|
| ✅ **Goal met?** | Did I do exactly what user asked? |
| ✅ **Files edited?** | Did I modify all necessary files and dependents? |
| ✅ **Security & Rate Limit intact?** | Auth, permissions, Zod validation, `UPLOAD_PATHS`, `HybridRateLimitStore` preserved? |
| ✅ **No errors?** | `tsc`, ESLint, and Vite build pass? |
| ✅ **Nothing forgotten?** | Any edge cases or Vietnamese copy missed? |

> 🔴 **Rule:** If ANY check fails, fix it before completing.

---

## Project Verification Commands (LightHuman)

> Replace legacy `~/.claude/skills/.../*.py` scripts (not present in this workspace) with the repository's real checks:

| Scope | Check | Command |
|-------|-------|---------|
| **Backend** | TypeScript strict check (`strict: true`) | `cd backend && npx tsc --noEmit` |
| **Database** | Prisma schema syntax & relations | `cd backend && npx prisma validate` |
| **Frontend** | ESLint check | `cd frontend && npm run lint` |
| **Frontend** | Typecheck + Vite production bundle | `cd frontend && npm run build` |

> **Caution:** Do **not** run `backend`'s `npm run build` blindly against a live `.env` because it executes `prisma migrate deploy` against `DIRECT_URL`.

---

### 🔴 Verification Output Handling (READ → SUMMARIZE → FIX)

**When running verification checks after an edit or audit, you MUST:**

1. **Run the relevant command(s)** and capture ALL output (`tsc`, `eslint`, `prisma validate`, `vite build`).
2. **Parse the output** — identify exact `File:Line` errors, warnings, and passing checks.
3. **If auditing/reporting (or when fixing requires scope expansion)**, summarize clearly to the user:

```markdown
## Verification Results: [command]

### ❌ Errors Found (X items)
- [File:Line] Error description 1

### ⚠️ Warnings (Y items)
- [File:Line] Warning description

### ✅ Passed
- Check summary
```

4. **Confirm or fix** according to the task scope, then **re-run the failing check** until clean before claiming completion.

> 🔴 **VIOLATION:** Running a check and ignoring failures or claiming pass without re-running after the final edit = FAILED task.

