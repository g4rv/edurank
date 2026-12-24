---
paths:
  - 'proxy*.ts'
  - 'app/**/{page,layout,route}.{ts,tsx}'
---

# Routes and the auth guard

This is Next.js 16 with React 19 — APIs and conventions differ from older versions. Before writing any routing, data-fetching, or caching code, check `node_modules/next/dist/docs/` for current behavior. Do not rely on pre-2025 Next.js knowledge.

`proxy.ts` (Next 16's rename of `middleware.ts`) is an **optimistic gate only**: it checks that a session cookie exists and nothing more. It deliberately does not call `auth()`, because it runs on every route including prefetched ones and `lib/auth.ts` re-reads the Staff row on each call — that cost a query per prefetched link. Next's own auth guide says the proxy "should not be your only line of defense".

**The real check is per page and per action.** Every page starts with `if (!session) redirect('/login')` and every server action re-checks role and permissions. Keep doing both:

- **New public (unauthenticated) route** → whitelist it in `proxy.ts`, otherwise visitors are bounced to `/login`.
- **New authenticated page** → start it with the `auth()` + `if (!session)` guard. The proxy will not do it for you.
- **New `/api` route** → the proxy matcher excludes `/api` entirely, so it must authenticate itself (see `app/api/export/ratings/route.ts`).
- `/login` is intentionally not gated on the cookie — a stale cookie would ping-pong against the dashboard's own redirect. `app/(auth)/login/page.tsx` checks the verified session instead.
