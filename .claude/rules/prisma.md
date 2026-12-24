---
paths:
  - 'prisma/**'
  - 'prisma.config.ts'
  - 'lib/db.ts'
  - 'scripts/**'
---

# Prisma 7, seeds and scripts

Prisma 7 differs significantly from earlier versions:

- **No `url` in `schema.prisma`** — database URL lives in `prisma.config.ts`, read via `dotenv/config` from `.env`.
- **Client entry point is `client.ts`**, not `index.ts`. Always import as `@/lib/generated/prisma/client`.
- **Generated client is gitignored** — run `pnpm db:generate` after `pnpm install` or after any schema change.
- **Seed config** lives in `prisma.config.ts` under `migrations.seed`, not in `package.json`.
- **Driver adapter required** — uses `@prisma/adapter-pg` (pure Node.js, no native binary engines needed).
- **`db:migrate --name <x>`** — pass `--name` flag to skip the interactive name prompt.

## One-off scripts

The catalogue is `docs/scripts.md`; add a line there with a new script. A script
reports first and writes only with `--apply`, because it is how a change reaches
production, which is never seeded again.

## Seeds and data transfer

```bash
# Four seeds, each answering a different question. The full reasoning, and what
# each one guarantees, is in the header of prisma/seed.ts.
pnpm db:seed          # PRODUCTION, safe, idempotent: the catalogue (відділи, the
                      #   2026 template and its indicators, додаток 5's спеціальності)
                      #   plus the real 8 факультети / 31 кафедра. Creates NO accounts.
pnpm db:seed:staff    # safe: the real НПП from staff-roster.json, upserted on email.
                      #   No passwords — invitations go out from /admin/invites.
pnpm db:seed:core     # PRODUCTION, safe, idempotent: the catalogue, then the whole
                      #   real university from prod-core.json — структура, people,
                      #   both templates, every activity and total. This is the ONLY
                      #   way production gets the real numbers: the server has neither
                      #   staff-roster.json nor edu-reference/, so nothing there can
                      #   rebuild them. Carries no passwords and never overwrites one.
pnpm data:export      # the other half: writes prod-core.json (~14 MB, gitignored)
                      #   from THIS database. Run on a maintainer's machine, scp it up.
# The Характеристика's 2022–2024 backfill travels the same way and for the same
# reason — `import-kharakterystyka-2022-2024.ts` reads edu-reference/, which the
# server does not have. NOT a seed: it touches one table, matches people by
# email, replaces only IMPORT rows and never a MANUAL one.
pnpm data:export-kharakterystyka   # here: writes kharakterystyka.json (gitignored)
pnpm db:import-kharakterystyka     # there: reports; --apply to write
pnpm db:seed:test     # DESTRUCTIVE: wipes people, structure and templates, then builds
                      #   a small complete university you can click every button in.
                      #   Refuses a populated database unless you pass --force.
# The bare command is the safe one on purpose — `prisma db seed` also runs as
# part of `pnpm db:reset`, which people type without thinking.

pnpm db:create-admin  # interactive: the first ADMIN account (db:seed makes none)
pnpm db:reset         # prisma migrate reset --force (wipe + reapply, dev only)
```
