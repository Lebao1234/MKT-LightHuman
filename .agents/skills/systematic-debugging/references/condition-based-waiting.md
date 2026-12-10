# Condition-Based Waiting

## Overview

Arbitrary `setTimeout` / sleep delays create flaky behavior and race conditions in async workflows (Socket.io events, Redis readiness, cross-tab token refresh, background jobs, UI state transitions).

**Core principle:** Wait for the actual condition or state transition you care about, with an explicit timeout, rather than guessing a fixed delay.

## Core Pattern

```typescript
// ❌ BEFORE: Guessing timing with arbitrary sleep
await new Promise((r) => setTimeout(r, 200));
const ready = checkState();

// ✅ AFTER: Poll until condition holds (with bounded timeout)
async function waitFor<T>(
  condition: () => T | undefined | null | false,
  description: string,
  timeoutMs = 5000
): Promise<T> {
  const startTime = Date.now();
  while (true) {
    const result = condition();
    if (result) return result;
    if (Date.now() - startTime > timeoutMs) {
      throw new Error(`Hết thời gian chờ: ${description} (${timeoutMs}ms)`);
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}
```

## Common Mistakes

- **Polling too fast** (`setTimeout(..., 1)`): wastes CPU — 10–50ms intervals are usually sufficient.
- **No timeout**: infinite loops if the condition never occurs — always enforce `timeoutMs` and throw a descriptive error.
- **Stale closure**: always call the fresh getter inside the loop instead of reading a captured variable once outside.
- **Masking real race conditions**: if a timing issue occurs in cross-tab auth refresh or jobs, prefer proper synchronization (`navigator.locks`, `acquireJobLock`, `await` on promise queues) over sleeps.

