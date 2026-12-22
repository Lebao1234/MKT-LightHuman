# Root Cause Tracing

## Overview

Bugs often manifest deep in the call stack (`BigInt` serialization failing in `JSON.stringify`, `403`/`401` on refresh, `PrismaClientKnownRequestError` deep in a helper, wrong date boundary in `vnTime.ts`). Fixing only where the error surfaces treats a symptom.

**Core principle:** Trace backward through the call chain until you find the original trigger, then fix at the source.

## The Tracing Process

1. **Observe the Symptom:** Capture full error message, stack trace, HTTP code, and Prisma/Zod code.
2. **Find Immediate Cause:** Locate the exact line and inputs reaching it.
3. **Ask: What Called This?** Walk upstream through controller → middleware (`validate`, `auth`, `csrf`, `rateLimit`) → route → frontend hook / `services/api.ts`.
4. **Keep Tracing Up:** Check where the invalid/empty/`undefined` value, stale cache entry, or missing header originated.
5. **Fix at Original Source:** Fix the upstream producer and add layered guards (`references/defense-in-depth.md`).

## LightHuman-Specific Trace Checkpoints

- **Auth / 401 / 409 loops:** Trace `frontend/src/services/api.ts` (Web Locks + `X-Requested-With: XMLHttpRequest` + `withCredentials`) → `backend/src/middlewares/csrf.ts` → `AuthController` (`refresh`) → `middlewares/auth.ts` (`approvedUser`, `passwordChangedAt`, `userStatusCache`).
- **Delayed permission changes:** Trace whether `invalidateUserStatus(userId)` was called after updating `approved`, `role`, `permissions`, or password.
- **Unexpected 400 validation errors:** Check `middlewares/validate.ts` (`dropUndefined`, Zod schema in `backend/src/schemas/`).
- **`BigInt` crashes:** Check if raw `JSON.stringify` was called outside Express `res.json` (`json replacer` in `backend/src/index.ts`).

## Temporary Instrumentation

Log context before the failing operation (never print secrets or JWTs):

```typescript
console.error('DEBUG trace:', {
  route: req.originalUrl,
  userId: req.user?.id,
  keys: Object.keys(req.body ?? {}),
  stack: new Error().stack,
});
```

Remove all temporary debug instrumentation before finalizing Phase 4.

