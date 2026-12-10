---
name: web-performance-optimization
description: "Optimize website and web application performance including loading speed, Core Web Vitals (LCP, INP/FID, CLS), Vite/React bundle size, caching strategies, and Express/Prisma API latency"
---

# Web Performance Optimization

## Overview

Help developers optimize website and web application performance to improve user experience, Core Web Vitals, bundle efficiency, and API latency. This skill provides a systematic workflow to measure, analyze, and improve loading speed and runtime responsiveness without weakening security, authorization, or rate limiting.

## When to Use This Skill

- Use when a page or route is loading slowly
- Use when optimizing for Core Web Vitals (LCP, INP/FID, CLS)
- Use when reducing JavaScript bundle size or inspecting Vite/Rollup chunks
- Use when improving Time to Interactive (TTI) or API response latency (TTFB)
- Use when optimizing images, fonts, and static assets
- Use when configuring caching headers or TanStack Query cache behavior
- Use when debugging rendering, re-render, or database N+1 bottlenecks
- Use when preparing for performance audits

## How It Works

### Step 1: Measure Current Performance

Establish baseline metrics before changing code:
- Run Lighthouse / Chrome DevTools Performance audits
- Measure Core Web Vitals (LCP, INP/FID, CLS) and TTFB
- Inspect Vite production chunk sizes (`cd frontend && npm run build`)
- Analyze network waterfall (blocking scripts, waterfalls, redundant API calls)
- Profile slow queries or serialization overhead on the backend

### Step 2: Identify Issues

Analyze performance bottlenecks:
- Overloaded initial JavaScript chunks or accidental vendor bundling
- Unoptimized images or missing dimensions causing layout shifts (CLS)
- Render-blocking fonts, CSS, or third-party scripts
- Slow server response times, unbounded `findMany()` queries, or N+1 Prisma queries
- Missing static asset caching headers or overly aggressive client refetching
- Long main-thread tasks or unnecessary React re-renders

### Step 3: Prioritize Optimizations

Focus on high-impact improvements:
- Critical rendering path & initial chunk reduction
- Route-level code splitting (`React.lazy()`) and heavy-library dynamic imports
- Image, font, and CSS optimization
- Safe caching strategies (static CDN vs authenticated API boundaries)
- Query bounding, `select`/`include` projection, and memoization

### Step 4: Implement Optimizations

Apply improvements cleanly:
- Optimize assets (WebP/AVIF, explicit dimensions, non-blocking font loading)
- Split heavy libraries (`exceljs`, `emoji-picker-react`, `socket.io-client`) away from core entry chunks
- Tune TanStack Query `staleTime` / invalidations and avoid duplicate requests
- Add pagination/`take` limits and selective Prisma projections

### Step 5: Verify Improvements

Measure impact after changes:
- Re-run `cd frontend && npm run lint && npm run build` and compare chunk outputs
- Re-run Lighthouse audits with mobile CPU/network throttling
- Check DevTools Network waterfall and backend query latency
- Confirm auth, role guards, and rate limits still work as intended

## Optimization Patterns

### 1. Optimizing Core Web Vitals (LCP, INP/FID, CLS)

- **Targets:**
  - **LCP (Largest Contentful Paint):** < 2.5s
  - **INP (Interaction to Next Paint) / FID:** INP < 200ms (legacy FID < 100ms)
  - **CLS (Cumulative Layout Shift):** < 0.1
  - **TTFB (Time to First Byte):** < 600ms
- **Fix LCP:** Compress hero/brand images (< 200KB), prefer WebP/AVIF with `<picture>`, mark above-the-fold hero media with `loading="eager"` and `fetchpriority="high"`, and preload critical assets without render-blocking.
- **Fix INP / Main-Thread Blocking:** Keep initial JS minimal via route-based `React.lazy()` and dynamic `import()` for heavy tools (e.g., spreadsheets, rich pickers); avoid synchronous heavy work on click handlers; break long tasks.
- **Fix CLS:** Always set explicit `width`/`height` or CSS `aspect-ratio` on images/media, reserve async layout space with `.skeleton` placeholders, and boot critical theme classes before first paint to prevent style flashes.

```html
<!-- Non-blocking font & modern image pattern -->
<picture>
  <source srcset="/hero.avif" type="image/avif" />
  <source srcset="/hero.webp" type="image/webp" />
  <img
    src="/hero.jpg"
    alt="Ảnh minh họa"
    width="1200"
    height="600"
    loading="eager"
    fetchpriority="high"
  />
</picture>
```

### 2. Reducing JavaScript Bundle Size (Vite / Rollup & React)

- **Keep the initial entry lean:** Only statically import the immediate landing/auth screens (`Login`, `Register`) and core React runtime (`react`, `react-dom`, `react-router`, `react-router-dom`, `scheduler`).
- **Match `manualChunks` by exact package name, not substring:** Substring checks like `id.includes('react')` accidentally drag packages such as `emoji-picker-react`, `react-mentions`, `lucide-react`, or `@tanstack/react-query` into the critical chunk.
- **Dynamic imports for heavy one-off dependencies:** Libraries like `exceljs` (~930KB), `file-saver`, `emoji-picker-react`, or `socket.io-client` should stay out of the main vendor chunk and load only when the feature/route mounts or is triggered.
- **Selective imports & native APIs:** Prefer tree-shakeable ESM imports or native JS (`Set`, `Intl.DateTimeFormat`, `Intl.NumberFormat`) instead of heavy utility bundles (`moment`, full `lodash`).

```ts
// Example: Dynamic import on demand (export button, heavy modal, etc.)
const handleExportExcel = async () => {
  const ExcelJS = await import('exceljs');
  // ... generate workbook only when user clicks export
};
```

### 3. Image & Asset Optimization

- Convert heavy PNG/JPEG assets to WebP/AVIF where supported, with progressive/compressed fallbacks.
- Use responsive `srcset` + `sizes` and native `loading="lazy"` for below-the-fold images.
- Specify `width` and `height` (or CSS `aspect-ratio`) to eliminate layout shift.
- Set immutable `Cache-Control` headers (`public, max-age=31536000, immutable`) on content-hashed static build assets (`/assets/*`) and static images.

## Project Context & Guardrails (LightHuman)

When optimizing performance in `e:\MKT-LightHuman`, align with the existing architecture and preserve every security/rate-limit invariant:

- **Vite Bundle & Splitting (`frontend/vite.config.ts`, `frontend/src/App.tsx`)**:
  - Preserve the package-name `manualChunks` logic: keep core React in `vendor-react`, keep `exceljs`, `emoji-picker-react`, `file-saver`, `socket.io-client`, and `engine.io-client` out of `vendor` so Rollup splits them dynamically.
  - Keep `Login` and `Register` statically imported and all other pages lazy-loaded via `React.lazy()` inside `<Suspense fallback={<RouteFallback />}>` + `PrivateRoute`.
- **Theme Boot & Fonts (`frontend/index.html`, `frontend/src/index.css`, `frontend/src/lib/themeConfig.ts`)**:
  - Keep `Inter` (`400/500/600/700`) loaded non-blockingly (`preload` + `media="print" onload="this.media='all'"`) and keep `themeBootScript()` (`<!--theme-boot-->`) injecting `.dark`/`.light` before first paint to prevent FOUC and CLS.
  - Reuse `.skeleton` in `frontend/src/index.css` to reserve space during async loads.
- **Caching Boundaries (`frontend/vercel.json`, `frontend/src/lib/react-query.ts`, `frontend/src/services/api.ts`)**:
  - `vercel.json` sets `public, max-age=31536000, immutable` for `/assets/(.*)` and static images. **Never** add public/shared HTTP caching headers to authenticated `/api/*` responses (risk of cross-user data leakage).
  - Client server-state caching is configured in `queryClient` (`staleTime: 5 minutes`, `refetchOnWindowFocus: false`, `retry: 1`). Tune per-hook `staleTime` or `invalidateQueries` rather than bypassing `frontend/src/services/api.ts` (which manages in-memory JWT + httpOnly refresh + Web Locks).
- **Backend Performance Without Weakening Security (`backend/src/`)**:
  - Preserve `compression()`, `express.json({ limit: '1mb' })`, `app.set('json replacer', ...)` for `BigInt`, and `userStatusCache` (60s in-memory cache; always keep `invalidateUserStatus` calls intact!).
  - Never disable or bypass `HybridRateLimitStore`, `apiLimiter`, auth limiters, or `uploadLimiter` (`UPLOAD_PATHS` protects server RAM from 10MB multer buffers).
  - Fix slow endpoints by bounding queries (`take`/pagination like `DEFAULT_ASSET_PAGE_SIZE = 200`, `MAX_ASSET_PAGE_SIZE = 500` in `AssetController.ts`), projecting only needed fields via Prisma `select`/`include`, and avoiding N+1 loops.
- **Language**: Any user-facing loading states, empty states, or meaningful *why* comments added during optimization must remain in **Vietnamese**.

## Best Practices

### ✅ Do This
- **Measure First** — Establish baseline metrics and chunk sizes before optimizing
- **Keep Core Chunks Lean** — Route-split pages and lazy-load heavy libraries
- **Bound Every Query** — Always paginate or cap Prisma `findMany` queries
- **Cache Safely** — Immutable cache for hashed static assets; private/in-memory or TanStack Query cache for authenticated data
- **Test on Throttled Networks & Mobile** — Verify with Chrome DevTools 3G/4G + 4x CPU slowdown

### ❌ Don't Do This
- **Don't Optimize Blindly** — Profile before refactoring
- **Don't Bypass Security for Speed** — Never remove `approvedUser`, `validate`, `HybridRateLimitStore`, `UPLOAD_PATHS`, or `PrivateRoute`
- **Don't Public-Cache Authenticated Data** — Never set `Cache-Control: public` on user-specific API payloads
- **Don't Bundle Heavy Optional Deps in `vendor`** — Keep `exceljs` and rich widgets dynamically split
- **Don't Forget Image Dimensions** — Prevent CLS with explicit sizes or `aspect-ratio`

## Performance Checklist

### Frontend & Assets
- [ ] Initial entry chunk stays lean (`vendor-react` + entry only)
- [ ] Heavy dependencies (`exceljs`, `emoji-picker-react`, charts, etc.) dynamically imported
- [ ] Non-auth routes use `React.lazy()` + `PrivateRoute`
- [ ] Images compressed, modern formats used where appropriate, dimensions specified
- [ ] Non-blocking font loading (`Inter`) and pre-paint theme boot intact
- [ ] Static assets served with immutable cache headers (`vercel.json`)

### API, Queries & Runtime
- [ ] TanStack Query `staleTime` and `invalidateQueries` prevent redundant fetches
- [ ] Prisma `findMany` queries use `take`/pagination and selective `select`/`include` (no N+1)
- [ ] `userStatusCache` and `HybridRateLimitStore` preserved (`invalidateUserStatus` called on mutations)
- [ ] `compression()` active and `BigInt` serialized cleanly via `json replacer`

### Core Web Vitals
- [ ] LCP < 2.5s
- [ ] INP < 200ms (FID < 100ms)
- [ ] CLS < 0.1
- [ ] TTFB < 600ms

## Verification Commands (LightHuman)

```bash
# Inspect frontend production bundle & chunk sizes (Vite / Rollup)
cd frontend && npm run lint && npm run build

# Verify backend TypeScript cleanly
cd backend && npx tsc --noEmit

# Preview built frontend locally for Lighthouse / DevTools audits
cd frontend && npm run preview
```

## Related Skills

- `@react-best-practices` — React rendering, waterfall elimination, and re-render optimization
- `@performance-optimizer` — Vercel rendering, caching, image, and bundle optimization
- `@frontend-design` — Intentional UI structure, typography, and LightHuman CSS tokens
- `@senior-fullstack` — End-to-end architecture, Prisma queries, and security invariants
- `@code-reviewer` — Auditing diffs for performance regressions and correctness bugs

## Additional Resources

- [Web.dev Performance](https://web.dev/performance/)
- [Core Web Vitals](https://web.dev/vitals/)
- [Vite Build & Code Splitting](https://vite.dev/guide/features.html)
- [TanStack Query Caching](https://tanstack.com/query/latest/docs/framework/react/guides/caching)
- [MDN Performance Guide](https://developer.mozilla.org/en-US/docs/Web/Performance)

