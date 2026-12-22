@AGENTS.md

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

EduRank — a self-hosted university staff management platform replacing Google Sheets + a Google Apps Script pipeline (6-minute execution limit). Built by a junior front-end dev for internal use at a university science department.

## University structure

```
University
└── Faculty (факультет)          — organizational grouping only, no system role
    └── Department (кафедра)     — organizational grouping only, no system role
        └── Staff (НПП) live here

Division (відділ)                — separate cross-cutting structure, university-wide
    Examples: ННВ (навчально-науковий відділ), ННЦЗЯО (Навчально-науковий центр забезпечення якості освіти)
```

- Staff has **at least one кафедра and at most two** — enforced in
  `validations/staff.ts`. Three shapes are legal: a primary one; a primary plus
  one additional (сумісництво) via the `StaffDepartment` join table; or **only
  the additional one** (owner, 2026-08-26). What is refused is an НПП attached
  to nothing, which would be absent from every list, grid and `Кнпп` with no
  screen to show the mistake.
- **A null `departmentId` IS the сумісник marker.** Somebody with no primary
  reads as a сумісник on every кафедра they are on, and that is the intent — the
  0,10–0,25 bounds, the badge, sorted last, no place in that кафедра's `Кнпп`.
  There is no extra column: every check compares the row's own `departmentId`
  against the кафедра being viewed.
- **A сумісник is paid a ставка by BOTH кафедри** (2026-08-24, reversing Q12). They
  appear in both кафедри's lists and both distribution grids, badged «Сумісник» and
  sorted last, with their **whole** university rating and a 0,25 default ceiling on
  the additional one. Spread `onDepartment` from `lib/queries/roster.ts` into every
  «who is on this кафедра» query — `departmentId` alone no longer answers it.
- Staff is split into two types via `isNpp: boolean`:
  - `true` — НПП (науково-педагогічний працівник): academic staff, must belong to at least one кафедра (primary or additional), have profiles with ratings/achievements
  - `false` — non-НПП: administrative staff (e.g. division employees), department is optional
- Both types live in the same `Staff` table; the UI shows a unified list with a filter tab (НПП / Адміністративний / Всі).
- Divisions operate university-wide — not scoped to faculty or department.

**A person is archived, not deleted** (`Staff.archivedAt`). Deleting
cascades their activities and rating entries, closed years included, and those
numbers are final university records. Two ordinary cases decided this: someone
who leaves and returns years later must find their history intact, and someone on
декретна відпустка must drop out of the current rating while every past result
stays. `archiveStaff` / `restoreStaff` are how a person leaves and returns, and
the `STAFF DELETE` entity permission governs them.

**One exception: `deleteStaff`, ADMIN only, and only from the archive** (owner,
2026-10-08). Two layers: archiving is the bin, deleting empties it — an active
person is refused and the button is not drawn. For a record that should never
have existed — a duplicate above all, where the archived twin still holds the
email. It is not behind the entity permission: an editor's `STAFF DELETE` means
«archive». Refused for one's own record; the last-admin question never arises,
because archiving already refuses the last active admin. A person who authored a
`ScienceWork` or uploaded a science file cannot be deleted (required FKs, no
cascade) and stays in the archive.
Leaving a `ScienceRecordFile`'s R2 object behind on delete is known and not
cleaned up.

**An email is one spelling.** Typed in any case, folded to lower case by the
schemas (`validations/staff.ts`, login, forgot-password) before it reaches the
server; `Staff.email` is `@unique` but Postgres compares case-sensitively, so
`createStaff` / `updateStaff` also refuse a duplicate with `emailTaken`
(`lib/queries/email-taken.ts`, archived rows included). `updateStaff` leaves a
stored address untouched when the new one differs only in case, so a phone-number
save never rewrites it. Rows saved before 2026-10-08 may still hold capitals —
`emailMatches` still looks up case-insensitively for them. There is **no
`lower(email)` unique index yet**: it needs every existing case-duplicate gone
first, so it is a follow-up migration.

**Diplomas are a list, stored as `Diploma` rows** (owner, 2026-10-10; a JSON
column `Staff.degrees` until 2026-10-15, moved by migration `20261015120000`).
Any number per person, in their own order (`position`), edited with «Додати
освіту». The form, the audit and the field grant still call the list `degrees`:
every save lifts it out of the Staff payload AFTER the permission filter
(`takeDiplomas`, like the certificates) and replaces the person's rows inside
the transaction (`writeDiplomas`, `lib/staff/diplomas.ts`) — a `degrees` key
left in a Staff update names a column that no longer exists. Read them with
`diplomas` selected and `degreesOf(row)`. The six `candidate*` / `doctor*` columns are its
**mirrors**, written on every save (`mirrorsForUpdate` → `deriveDegreeColumns`):
the best doctor-level and the best candidate-level record, a record marked as
matching the кафедра first, otherwise the most recent. The rating, the lists and
the filters keep reading the columns, so no rating point moves; п.5's
`degreeDefenceDate` is the newest defence of ANY diploma. Nobody writes the six
columns directly — the field grant is `degrees`.

**Basic education is entries of that list** (owner, 2026-10-14): one kind,
«Базова освіта» (`basic_education` — бакалавр / магістр / спеціаліст are NOT told
apart), any number of entries. Its two old columns `basicEducationMatch` /
`basicEducationSpecialty` are mirrors too (`deriveBasicEducationColumns`): rating
1.9 pays EVERY entry that matches the кафедра, one row each (owner, 2026-11-09;
the mirrors stay a flag plus one specialty). The date on such an entry is the
diploma's issue date, never a defence — `newestDefence` skips it, so it cannot
open п.5's window. A person who had the old fields got one entry by migration
`20261014140000` (no date); the two old field grants became `degrees`.

**A diploma carries its papers** (owner, 2026-10-15): `issuedBy` («Ким
виданий»), `series`, `number`, and by kind: a **basic education** has
`basicLevel` (бакалавр / спеціаліст / магістр, `BASIC_LEVELS`) and its one date
is the issue date; a **candidate / doctor** has `topic` («Тема наукової
роботи») and an `issueDate` BESIDE the defence date — both kept, because п.5
turns on the defence (owner, 2026-10-15). The server drops a key the kind cannot
have. Information only: 1.9, 1.3 and п.5 read the same columns as before, and a
level is NOT a degree key (`degreeLevel('master')` is null). Series and number
are visible like the rest of «Освіта» (owner, 2026-10-15).

**Diplomas are written IN PLACE, by id** (owner, 2026-10-27). `writeDiplomas`
used to delete a person's rows and create them again on every save; it now
updates the rows the form names (its `diplomaId`, never `id` — that is
`useFieldArray`'s own key), creates the new ones and deletes only those the
person removed. An id that is not one of THIS person's rows is treated as new,
so nobody writes into another's diploma. A form with no ids (opened before
them) is written exactly as before. **The schema keeps `diplomaId` through its
transform**: the browser parses with it and the action parses the RESULT
again — renaming it there dropped the id on the server and lost a scan on the
next phone-number save (caught in the browser). Checked on a copy of
production: 645 rows through both paths, 0 changed.

**Every diploma carries a scan — any image, mandatory** (owner, 2026-11-23; it
was optional, JPG only, and for a кандидат / доктор only, from 2026-10-27). A basic
education too. Five `file*` columns on `Diploma`, key `diplomas/<staffId>/<uuid>.jpg|png`,
uploaded before the save like the certificates' (`app/(dashboard)/diplomas/file-actions.ts`,
the `degrees` grant decides who may), checked from the stored bytes by
`prepareDiplomaScans`. **What is stored is JPEG or PNG**, the two image types the
shared file checks can verify from their bytes; the picker takes ANY image and turns
one that is not JPEG or PNG (WebP, GIF, BMP, AVIF…) into a JPEG in the browser
(`convertToJpeg`; HEIC only where the browser can read it, otherwise it says so). A
PDF is not an image and is refused there and by the picker. Opening it
is the certificates' rule (`authoriseQualifications(…, 'read')`). Every read selects
diplomas through `DIPLOMA_ROWS`, which leaves out the key and the hash. Audited as
`diplomaScans`.

- **Grandfathered, like the papers below.** The server refuses a NEW or CHANGED
  diploma with no scan (`hasIncompleteDiploma`, `hasScanAfterSave`); an old one
  with none saves untouched, so nobody's phone-number save is blocked, and its card
  shows a bold red «! Додайте скан диплома» (a note, never a block). A scan a diploma
  HAS can never be removed without another in its place. What the form sent as
  `scanName` is never trusted — the stored row is read.
- **A person being created has no folder yet**, so `createStaff` asks no scan
  (`diplomaRefusal(null, …)` passes `requireScan: false`) and the create form does
  not draw the field; the first edit of that diploma then needs one.
- **The plain НПП cannot add one** while the profile is frozen (2026-11-02): only
  ADMIN or a division granted `degrees` uploads, so the scans are HR's to collect.

**Every field of a diploma is mandatory except the серія and «відповідає
кафедрі»** (owner, 2026-10-15), and a degree's diploma is never issued before its
defence. One rule, `diplomaGaps` (`lib/staff/academic.ts`), serves the popup
and the save. The SERVER refuses only a NEW or CHANGED entry
(`hasIncompleteDiploma`, via `diplomaRefusal` in all three saves): an entry
saved before the papers existed comes back untouched with every profile save,
and refusing it would block a phone number. Touching such an entry at all —
even the tick — makes it changed, and then it must be complete. Its card shows
«Заповніть усі поля диплома» until then.

**A diploma's date is mandatory and never in the future** (owner, 2026-10-14). The
popup refuses an entry with no date, and its picker and `validations/staff.ts`
stop at today (Kyiv). An old dateless entry is grandfathered like the papers
above — the server refuses it only once it is changed.

**The profile is frozen for the plain НПП** (owner, 2026-11-02, the university's
request): a `USER` edits their phone and the research links (NOT the h-index, which is not drawn
beside each) and nothing else — no academic info, no «Освіта», no диплом or
certificate scans, no «Підвищення кваліфікації/Стажування» writes (reads stay).
**Editors and ADMIN are unchanged.** A switch on `/admin/freeze` («Профіль
НПП», owner 2026-11-11; a constant and a redeploy before) — see «Заморозка»
below. The server decides (`ownEditableFields(freeze)` in `updateOwnProfile`
and `updateStaff`, `authoriseQualifications` and `authoriseEducationWrite`,
each reading `freezeFor(session.user)`); the form only greys, from a `freeze`
prop the page resolves.
`createStaff` is not an edit and is untouched.

**An administrative (non-НПП) account edits its phone and nothing else** on
`/profile/edit` (owner, 2026-10-10; the photo comes later). The research
profiles and the academic fields are dropped on the server too
(`RESEARCH_PROFILE_FIELDS`, `ACADEMIC_EDITABLE_FIELDS`).

Consequences to keep in mind:

- An archived account **cannot sign in** (`authorize` in `lib/auth.ts`), and
  archiving bumps `tokenVersion` so an open session ends immediately.
- Every query that lists people or scores the **current** year must exclude them:
  spread `ON_ROSTER` from `lib/queries/roster.ts` into the `where`. A **closed**
  year is the exception — its ranking is frozen history and keeps whoever was in
  it (`listRatings` checks the template status for exactly this).
- Their profile-derived rows are dropped from the open year on archive and
  refilled on restore, so nobody retypes a returning person.

## Roles

- `ADMIN` — hardcoded full read/write, including confidential fields (e.g. ставка / work rate). No permission rows needed.
- `EDITOR` — division employee. Which pages they open AND what they can **do** are both determined by their division's configured permissions (see below; pages since 2026-11-25 — «Page switches»). Not all editors have the same capabilities.
- `USER` — is a staff member (НПП). Can only view and edit their own profile, and submit achievements via forms.
- **Заступник завідувача з наукової роботи** (`Department.scienceDeputyId`, not a `Role`):
  fills Рейтинг кафедри beside the head (2026-10-21) and READS their кафедра's people
  (owner, 2026-11-16) — «Моя кафедра» without ставки or head tools, and each person's
  profile (no ставка), rating and Характеристика via `canViewAcademicRecord`. Never
  qualifications (`overseesStaff` stays head + декан), never anything decided.
- **A rating inspector** (`Staff.ratingInspectSections`, not a `Role`): reads every
  НПП's entries and scores in the granted rating sections, every year, on
  «Перегляд рейтингу» — and nothing else. See «Перегляд рейтингу» below.

## Permission model (two layers, both per division, both configured by ADMIN)

**Layer 1 — Field permissions (`DivisionFieldPermission` table)**
Which fields on a `Staff` record each division's editors can edit. Example: ННВ can edit `academicRank` and `pedagogicalExperience`; another division might be granted only `orcidId`. (`employmentRate` is confidential and grantable to nobody — see `CONFIDENTIAL_STAFF_FIELDS`.)

One grant is not a `Staff` column: **`partTimeDepartmentIds`** (сумісництво,
grantable since 2026-08-26) lives in the `StaffDepartment` join table, so
`updateStaff` checks it beside the field loop rather than inside it — including
in the «no editable fields» guard, which counts scalar columns and would
otherwise refuse a division granted only this one. Pages ask
`editorHasFieldGrant` so the control is offered only where the save would keep
it. It is structure, not money: `/stakes/[id]` still refuses anyone who is not
ADMIN, a head or a декан.

**Layer 2 — Entity permissions (`DivisionEntityPermission` table)**
Which CRUD operations on top-level entities each division can perform. Example: ННВ can create/delete Staff, Departments, Faculties. Another division may have none of these.

Rules:

- Divisions themselves can **only** be created/deleted by `ADMIN` — never by editors (divisions control permissions; editors touching them would be privilege escalation).
- Confidential fields (e.g. ставка): only `ADMIN` can read them. `EDITOR` never sees them. `USER` sees only their own.
- All permission enforcement is **server-side** — never only in UI components.
- **All of a division's rights are edited in one place** (owner, 2026-10-12): `/divisions/[id]` — name, the switches, entity actions and field access — with one Save (`updateDivisionSettings`), ADMIN only, audited as one entry. The former «Поля доступу» / «Дії доступу» screens and `/divisions/[id]/edit` are gone.

**Page switches (owner, 2026-11-25).** Every EDITOR used to open Штат,
Кафедри, Факультети, Рейтинг НПП and Графіки by role alone — the aspirantura
division's member got the whole rating table that way. Now each is a column on
`Division` (`canViewStaff`, `canViewDepartments`, `canViewFaculties`,
`canViewRating`, `canViewCharts`, all `false` until ticked on `/divisions/[id]`).
**If a division may edit, it may look:** a right used from a page opens it
whatever its switch says — any STAFF action, a field grant, an account switch,
«Перегляд підвищення кваліфікації» or «Перевірка науки» open Штат; moderation
opens Рейтинг НПП; DEPARTMENT / FACULTY actions open their pages. That is
computed (`lib/divisions/page-access.ts`), never stored, and the settings page
draws such a switch ticked and locked with the reason.

- **One question, `pageAccessFor(session.user)`** (`lib/divisions/page-access-state.ts`,
  cached per request): ADMIN all, USER none, EDITOR by division. Each page
  calls `requirePageAccess(user, key)` (to the viewer's start page, never a 404);
  the exports behind Рейтинг НПП and Графіки answer 403.
- **A person's record splits:** the Профіль needs Штат (`canViewStaffProfile`),
  the Рейтинг and Характеристика need Рейтинг НПП (`canViewAcademicRecord`).
  Heads, deans and science deputies keep both through `readsThroughPosition`,
  whatever their role. Tabs follow (`recordTabsFor`).
- **«Дані відділу» is not a switch** — it already shows only to a division that
  enters some indicator (`canEnterDivisionData`).
- **Start page:** `/` and the login send an editor to the first page they open
  (`startPageFor`), else their profile; a USER still lands on /profile.
- **Names are links only where the viewer may open them** (`personHref`,
  `CellLink`/`RowLinkCell` with `href={null}`).
- Before deploying: `pnpm db:division-page-access-report` on prod lists who
  keeps and loses what.

**Account switches (owner, 2026-10-12).** Three booleans on `Division`, set by
ADMIN on the division settings page, audited like the others, all `false` until
ticked: `canInviteStaff` («Надсилання запрошень»), `canSetPasswords` (set a
password **and reset one** — one switch covers both) and `canEndSessions`
(`forceLogout`). Like `canModerateRating` and `canOverseeScience` they are
columns, not entity rows.

- **An editor reaches only `USER` records.** `accountGrantsFor` in
  `lib/permissions.ts` returns the switches for a caller and a target; it is the
  only door. Without the `USER`-only rule «set pass» would be an account takeover
  of an admin or another editor. An editor therefore never acts on themselves.
- **An editor sets a password by hand only for a never-activated person**
  (owner, 2026-10-12; `passwordHash` is null). For an activated person — who may be
  a завідувач, a декан or hold other power — they use «Скинути пароль», which mails
  the person a link. ADMIN may set one for anyone.
- **No credential action on an archived person, ADMIN included** (owner,
  2026-10-12): invite, reset, password by hand, end sessions and unlock are
  refused — an archived account cannot sign in, so a letter is useless and a
  set password would survive a restore. Restore the person first. The buttons
  are not drawn, and `/forgot-password` sends nothing but answers as usual.
  `changeRole` is not a credential action and is unchanged.
- **Stay ADMIN-only:** `unlockLogin`, `changeRole`, bulk invite
  (`/admin/invites`, the invite checkbox on `createStaff`). Archive is still
  `STAFF DELETE`, not a switch.
- **Activation is visible to editors, heads and деканs** («Не активований»
  pill, the badge on `/staff`, `/my-department`, `/my-faculty`). Seeing it is not
  doing anything: heads and деканs get no buttons. Role and ставка stay
  ADMIN-only.

## Stack

**Current:**

- Next.js 16.2.10 (App Router, React 19)
- TypeScript (strict mode)
- Tailwind CSS v4 — configured via CSS `@theme` directive, no `tailwind.config.js`
- ESLint with `eslint-config-next`

**Auth:** Email + password, no OAuth. NextAuth v5 credentials provider with **JWT sessions — no database adapter**. The `jwt` callback in `lib/auth.ts` re-reads the Staff row on every call so role changes and the `tokenVersion` kill-switch (`forceLogout`) take effect immediately.

**Letters are limited** (owner, 2026-10-12): per person, one per 60 s and three
per 6 h, counted from the `MailSend` table by `lib/mail/allowance.ts`. This covers
every emailed link — invite and reset, including `/forgot-password`. ADMIN is
exempt. A row is written only **after the mail server accepted** the message, so
a failed send costs nothing. `/forgot-password` skips a limited request silently
(no enumeration) and its page text states the rule.

**Scale:** ~300 staff, tens of editors, a couple of admins.

**Design direction:** «Аврора» — glass and a colour wash over the university's own
`#4472C4`, Manrope, card-based. **The rules live in `docs/aurora.md` — read it
before touching any UI, and change it there rather than deciding per screen.**
shadcn/ui remains the component base. All UI text in Ukrainian.

The strict monochrome rule below is being superseded by that document as Аврора
rolls out: chrome is still neutral, but `--brand` now marks the primary action,
the active tab and nav item, links and one accent figure.

**Also installed:**

- Prisma 7 — ORM + migrations (`prisma/schema.prisma` is source of truth)
- PostgreSQL 16 — via Docker; Docker Compose runs postgres + adminer + backup
- NextAuth v5 beta + bcryptjs — auth, wired up
- Zod — schema validation; React Hook Form + @hookform/resolvers — form state
- radix-ui + shadcn, lucide-react (icons), sonner (toasts), motion (animations),
  next-themes, react-day-picker + date-fns
- nodemailer — invite / password-reset mail (`lib/mail/`)
- exceljs + jszip — the rating export at `/api/export/ratings`
- recharts + `components/ui/chart.tsx` (shadcn) — the charts on `/dashboard`
- @react-pdf/renderer — the PDF charts at `/api/export/rating-chart`; needs the TTF in
  `public/fonts/` (Geist's woff2 is unreadable to it and has no Cyrillic). No headless
  browser: Puppeteer would add ~300MB of Chromium to the image for two bar charts.
- Vitest — tests

**On-screen charts share the circulated reports' palette.** The university's Word PDFs
(`edu-reference/*.pdf`, reproduced by `lib/rating/pdf-chart.tsx`) use `#4472C4` for the
single series on «Рейтинг кафедр», and `#C00000` (total) beside `#0070C0` (розділ) on a
department's staff chart. The app adopts the same family as CSS tokens — `--chart-accent`
(blue `#4472C4`) for a chart series and `--chart-total` (red `#C00000`) for the «Загальний
бал» bar paired with a розділ — so screen and print read as one thing. Red for a total is
not a warning here; it is their house style. Both tokens are stepped lighter in dark mode
so they hold on the `oklch(0.205)` card.

**Colour marks a series, not decoration.** A chart uses one accent for a single series and
lets length do the comparing; it reaches for a second hue only where there are genuinely
two series — the paired кафедра view (total vs розділ), matching the printed sheet. The
score distribution is an `AreaChart` (a continuum, not a ranking): a gradient fill with a
dot per band and a dashed foreground median line. The `--chart-1…5` gray ramp remains for
any future monochrome chart, stepped separately for light and dark because the dark card
sits at `oklch(0.205)` and a flipped light ramp would sink into it.

**Chrome and data stay monochrome; small status indicators may carry a hue.** Layout, the
sidebar, tables, and text are gray. A small badge or icon that reports **state** is the one
place hue is allowed off the chart palette, because it encodes one condition, not a category:

- **`--success`** — ok / verified / valid (activation done, «Перевірено», a valid DOI/ISBN)
- **`--warning`** — pending / needs attention (not activated, «не вказано», «Сумісник»)
- **`--error`** — destructive / error (delete, discard)

**Always the token, never a Tailwind palette class.** There were 160 hardcoded
`green-*` / `amber-*` / `red-*` classes before these tokens existed, in a dozen
shades that did not agree. Each status is a PAIR — `--x` for the text and
`--x-surface` for the tint it sits on — and red text on a red tint takes
`text-error-strong`, because `--error` measures 3.98 there, under AA. The whole
palette is rendered with live values at `/admin/style-guide`; the rules are
§3 of `docs/aurora.md`.

Examples live in `staff-table`, `account-card`, `moderation-list`, `audit-log`,
`admin/rating`, and the `doi-input` / `isbn-input` checkmarks. The «Сумісник»
pill is amber for the same reason (owner, 2026-08-24): that row's ставка comes
out of two pools, it does not count toward this кафедра's `Кнпп`, and it raises
the кафедра's own pool minimum — a head scanning the grid has to notice it. This is deliberately narrow:
anything larger than a pill/icon, and colouring a **table row** by value, still breaks the
rule. The active nav and all chrome stay pure gray.

## Commands

```bash
pnpm dev              # dev server
pnpm build            # production build
pnpm start            # production server
pnpm lint             # ESLint
pnpm type-check       # tsc --noEmit
pnpm test             # Vitest (1298 tests, colocated next to what they cover)

pnpm db:migrate       # prisma migrate dev (pass --name <x> to skip prompt)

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
pnpm db:fix-rounding  # one-off repair: re-round RatingEntry totals to 2 decimals
pnpm db:gate-to-check-sum  # one-off: convert retired GATE indicator rows to CHECK_SUM
# The three below all report by default and write only with --apply. Each one
# reaches EVERY template, which `pnpm db:seed` cannot — it upserts 2026 alone,
# and production is never seeded again.
pnpm db:patent-kind   # one-off: give 3.25 its «Вид патенту» select and route
                      #   п.2 by it; lists patents that still name no kind
pnpm db:cat-a-quartile  # one-off: rating 3.8's «Q3-4 / відсутній» becomes two
                      #   options, same points, in every open year; moves the 34
                      #   saved entries by ННВ's journal list (ids in the script).
                      #   An entry not on the list stops --apply. Report first; --apply.
pnpm db:scientific-school-circle  # one-off: rating 3.17 «Керівництво науковою школою» gains
                      #   «гурток / проблемна група» (100; the школа keeps the row's own
                      #   points) and an optional «Номер наказу», in every open year
                      #   (owner, 2026-11-25). Saved entries get the «школа» answer, no
                      #   score moves. Both options feed Характеристика п.14. Report first; --apply.
pnpm db:rating-1-7-2-6  # one-off (owner, 2026-11-26), every open year: rating 1.7 (both rows)
                      #   gains «здійснення акредитації освітньої програми за спрощеною
                      #   процедурою» — гарант 300, член групи 200; rating 2.6 (both rows) is
                      #   entered by the Навчальний відділ instead of ННЦЗЯО. No entry or score
                      #   moves. Report first; --apply.
pnpm db:import-programmes  # the university's освітні програми (owner, 2026-12-18) from
                      #   lib/educational-programmes/programmes-2026-2027.json into
                      #   EducationalProgramme; upserts on (рівень, назва), never deletes.
                      #   --file for another year's list. Report first; --apply.
pnpm db:rating-2-6-group  # one-off (owner, 2026-12-18), every open year, AFTER migrate deploy
                      #   and db:import-programmes: 2.6's points split among a group
                      #   (`splitsAmongGroup`), out of the bulk dialog, and «Спеціальність» →
                      #   «Рівень вищої освіти» + «Освітня програма» (from the list on
                      #   «Оновлення»). Refuses a form an admin reshaped. No entry or score
                      #   moves. Report first; --apply.
pnpm db:rating-2-4-programmes  # one-off (owner, 2026-12-22), every open year, AFTER
                      #   db:import-programmes: 2.4's three rows ask «Рівень вищої освіти» +
                      #   «Освітня програма» (from the list, typed on «Розробка»). Points are NOT
                      #   split. Refuses a form an admin reshaped. No entry or score moves.
                      #   Report first; --apply.
pnpm db:rating-inspector  # who may READ which rating sections on «Перегляд рейтингу»
                      #   (owner, 2026-12-21). Bare: lists the grants. --email <x> --sections 3
                      #   (or 3,4; or --clear) reports; --apply writes and audits.
pnpm db:rating-3-7-own-sheets  # one-off (owner, 2026-11-29), every open year: rating 3.7 asks «Обсяг усього
                      #   видання» + «Мій обсяг» instead of the co-authors; the 8 chapters the owner
                      #   accepted get their whole book's size (ids in the plan file); every other entry
                      #   gets its old share as «Мій обсяг». No score or п.3 answer moves —
                      #   checked, a mismatch stops it. Report first; --apply.
pnpm db:rating-3-12-role  # one-off (owner, 2026-11-30), every open year: 3.12 gains «Моя роль» (керівник /
                      #   здобувач, a note under it) and п.6 counts the supervisor only; old entries get
                      #   their role (own surname as «ПІБ здобувача» = здобувач). No score moves.
                      #   Report first; --apply.
pnpm db:rating-3-20-file  # one-off (owner, 2026-11-30), AFTER migrate deploy (RatingFile): every open
                      #   year's 3.20 asks a link and a PDF, BOTH optional. Also fixes a form its first
                      #   version changed (link hidden, PDF required).
                      #   No entry or score moves. Report first; --apply.
pnpm db:division-page-access-report  # read-only: per division, its editors and which of the
                      #   five pages they keep or lose under the page switches (owner,
                      #   2026-11-25). Run on prod BEFORE deploying that change.
pnpm db:doi-publication-isbn  # one-off: rating 3.11 takes DOI OR ISBN (one
                      #   of the two required) in every open year; the title
                      #   and the hint say so. No entry or
                      #   score moves. Report first; --apply.
pnpm db:doi-publication-issn  # one-off, AFTER db:doi-publication-isbn: 3.11 takes DOI, ISBN
                      #   OR ISSN (one of the three, owner 2026-11-23) in every open year;
                      #   adds the ISSN box, title and hint. No entry or score moves.
                      #   Report first; --apply. (`empty` + `alsoEmpty` in FieldCondition.)
pnpm db:import-disciplines  # the departments' NAME_TOPICS.json into AssignedDiscipline (owner, 2026-11-19).
                      #   Replaces a person's rows from the file; report first, --apply, --year.
pnpm db:discipline-pick  # marks 5.1 «per assigned discipline» in every year's form. Needs the NEW code
                      #   running (the old strict schema rejects the marker). Report first; --apply.
pnpm db:discipline-list-edit  # one person's LIST: --email, --replace "<name>", --with "<name>" (repeat),
                      #   or --remove "<name>" to drop one name.
                      #   Entries untouched. Report first; --apply. ADMIN now does the same on
                      #   «Дисципліни 5.1» («Налаштувати»), no shell needed (2026-11-30).
pnpm db:discipline-fix-names  # one-off, after db:import-disciplines: renames a 5.1 entry typed with a slip
                      #   («органзація», a Latin «i») to the discipline's assigned name, so the per-
                      #   discipline rule sees it. Open year, ≥ 0.9 similar (--min), one entry ↔ one
                      #   name, no close rival, never when one name is the other plus words
                      #   («д.ф.», «(вибіркова)», a group code); only the `discipline` text, audited. Report first; --apply.
pnpm db:department-rating-derivation  # one-off, after migrate deploy: links
                      #   Рейтинг кафедри lines to the personal indicators they are
                      #   counted from. Create-only, every year whose line is still
                      #   the 2026 one. Report first; --apply.
                      #   Re-run after 2026-12-01: adds 6.3 (every monograph) and 7.3
                      #   (every article of line 7) as PARTIAL hints — no personal form
                      #   asks «indexed» or «open access».
pnpm db:science-catalogue  # how PRODUCTION gets Додаток III: creates the
                      #   2026/2027 рік and any missing вид роботи, CREATE-ONLY —
                      #   never updates or deletes a row an admin edited. Not the
                      #   seed: db:seed would overwrite the rating indicators.
pnpm db:book-sheets  # one-off: rating 3.7 / 2.2 typed in друкованих аркушах, not
                      #   pages. Converts the field, sets 1,5 minimum on монографія,
                      #   and converts + RE-SCORES the open year's entries (pages ÷ 24
                      #   to 0,1). Closed years untouched. Report first; --apply.
pnpm db:lecturer-gate  # one-off, after migrate deploy: 5.1 «Я лектор» — the new form, no
                      #   points, mandatory for the year to count; its saved entries kept
                      #   and re-scored to 0; every open-year total recomputed. Re-running
                      #   it is how the form's wording reaches a database. Report first
                      #   (runs and rolls back); --apply.
pnpm db:intl-publication  # one-off: the new 3.10, and 3.10–3.25 → 3.11–3.26 in every open
                      #   year. No entry or score moves. Report first; --apply.
pnpm db:doi-publication  # one-off: the new 3.11 (publications with a DOI, not «А»/«Б»),
                      #   and 3.11–3.26 → 3.12–3.27 in every open year. Run AFTER
                      #   db:intl-publication. No entry or score moves. Report first; --apply.
pnpm db:science-sheets-decimals  # one-off: «Кількість друкованих аркушів» takes ONE decimal
                      #   (1,7, never 1,73) in every planning year, and its minimum
                      #   from the catalogue (монографія 0,5, the others 1). Report
                      #   first; --apply writes. Saved works with two decimals are
                      #   only listed.
pnpm db:science-title-multiline  # one-off: «Назва роботи» is a textarea in every
                      #   вид роботи of every planning year (owner, 2026-11-13). Report
                      #   first; --apply. The catalogue constant has it for new years.
pnpm db:science-shared-file  # one-off, after migrate deploy: the two conference types may
                      #   share ONE stored file (sharedFile, owner 2026-11-13). Report first; --apply.
pnpm db:science-conference-yearly  # one-off: «Участь у конференціях» ONCE →
                      #   YEARLY (D25). The наказ caps it at 5 per рік, and a
                      #   ONCE key carries no year — so the same annual
                      #   конференція could never be attended twice.
pnpm db:kharakterystyka-cleanup  # one-off: drop imported «evidence» that
                      #   evidences nothing («Так»/«Ні», a bare role) and strip
                      #   the «Оберіть …:» prompts. --bare also drops the
                      #   subjectless fragments. See docs/kharakterystyka.md.
pnpm db:kharakterystyka-drop-moodle  # one-off: rating 5.1 feeds NO Характеристика
                      #   position (owner, 2026-10-19 — linking it to п.4 was a
                      #   mistake). Unlinks 5.1 in every year, the closed 2025 too,
                      #   and hides the imported 2022–2024 «5.1» lines so a
                      #   re-import cannot bring them back. Names who drops out
                      #   of Кнпп. Report first; --apply.
pnpm db:bib-placeholder  # one-off: put the ДСТУ example into every
                      #   «Бібліографічний опис» box; refreshes stale wording
pnpm db:import-students  # one-off: load lib/students/accepted-<year>.json into
                      #   AdmittedStudent. --apply to write, --year for another
                      #   campaign. Adds only, never removes. NOT a seed — this
                      #   is how PRODUCTION gets the реєстр, because the JSON is
                      #   in git and edu-reference/ is not.
pnpm db:clean-student-names  # one-off: take the birth dates out of ПІБ in
                      #   AdmittedStudent. The first import carried the ЄДЕБО
                      #   «Вступник» column («ПІБ 16.05.1985») into 781 rows;
                      #   the parser strips it now, this catches up what went in
                      #   before. Refuses to touch a row a StudentClaim names.
pnpm tsx prisma/check-academic-mirrors.ts  # after the 2026-10-06 academic-info
                      #   migrations: the old academicRank / scientificDegree /
                      #   degreeDefenceDate / adminPosition columns must equal what
                      #   the new fields derive. Expect «розбіжностей: 0».
pnpm db:headship-admin-position  # one-off, on that deploy: rating 1.6 now pays
                      #   a завідувач / декан for being named on the кафедра /
                      #   факультет. Reports who moves (~36 on prod); --apply writes.
                      #   Order: back up → migrate deploy → mirror check → this.
pnpm db:check-staff-list  # edu-reference/staff.xlsx and «Заступники з науки.doc»
                      #   against DATABASE_URL — run it LOCALLY on a restored prod backup first
                      #   (the list holds every ставка). Prints a summary, writes staff-check.xlsx
                      #   (gitignored). Several categories are not errors — read
                      #   lib/staff-check/compare.ts first. Needs antiword. --apply writes TWO
                      #   things only (owner, 2026-10-28, HR's list trusted for them): the стаж,
                      #   and the галузь of a degree stored as bare «Кандидат/Доктор наук». The
                      #   стаж pays rating points — re-synced, before/after printed (prod 28.10:
                      #   239 people, +112). Never ставки (next script), посади, звання
                      #   or accounts.
pnpm db:staff-list-rates  # the ставки from the same staff.xlsx into the ACTIVE year's
                      #   розподіл (owner, 2026-10-29: «for everyone»). A штатний +
                      #   сумісник pair on one кафедра is ONE ставка, the sum. Overwrites
                      #   the heads' numbers; raises a Макс to meet the new number, never
                      #   lowers one; skips archived, off-ladder, under-Мін, no-Кст. Also
                      #   lists every SAVED science plan under the new norm (ННВ reopens
                      #   it — the rating closes until it is saved again). Prod copy
                      #   28.10: 112 ставки on 27 кафедри, 4 plans to top up. --apply.
pnpm db:basic-education-every-match  # one-off: rating 1.9 pays EVERY basic education that fits the
                      #   кафедра, one row each (owner, 2026-11-09). Lists who moves (42, +2800
                      #   on prod copy 06.11); --apply writes through the profile sync.
pnpm db:admin-position-every-post  # one-off: rating 1.6 pays EVERY post, one row
                      #   per post (owner, 2026-10-28). Lists who moves (28, +1090 on
                      #   prod 27.10); --apply writes through the profile sync.
pnpm db:import-aspirants  # the аспіранти list into Aspirant + their керівники
                      #   (matched to НПП by surname ±1 letter AND initials; the
                      #   rest reported, never guessed). Report first; --apply
                      #   writes; --apply --pick ALSO switches п.12 to the select
                      #   (off until a complete list is in). Re-run with every
                      #   new list — upserts, never doubles.
pnpm profiles:check   # read-only: ORCID of every active НПП against the university's
                      #   requirements → profile-check-report.json (gitignored). --limit N,
                      #   --concurrency N. The admin page /admin/profile-check does the same.
pnpm db:generate      # prisma generate (run after any schema change)
pnpm db:studio        # Prisma Studio at localhost:5555

pnpm staff:build      # rebuild staff-roster.json from edu-reference/ (gitignored output)
pnpm aspirants:build ["<docx>"]  # lib/aspirants/aspirants.json from the
                      #   аспірантура's list (no birth dates); commit it, then
                      #   db:import-aspirants on the server
pnpm students:build   # rebuild lib/students/accepted-2026.json from the ЄДЕБО export
                      #   AND the transcribed contract накази (students_specialties.xlsx)

docker compose up -d  # start all services
```

## Prisma 7 notes

Prisma 7 differs significantly from earlier versions:

- **No `url` in `schema.prisma`** — database URL lives in `prisma.config.ts`, read via `dotenv/config` from `.env`.
- **Client entry point is `client.ts`**, not `index.ts`. Always import as `@/lib/generated/prisma/client`.
- **Generated client is gitignored** — run `pnpm db:generate` after `pnpm install` or after any schema change.
- **Seed config** lives in `prisma.config.ts` under `migrations.seed`, not in `package.json`.
- **Driver adapter required** — uses `@prisma/adapter-pg` (pure Node.js, no native binary engines needed).
- **`db:migrate --name <x>`** — pass `--name` flag to skip the interactive name prompt.

## Folder structure

```
app/
  (auth)/                         ← public routes; whitelist new ones in proxy.ts
    login/                        ← page.tsx checks the session server-side, form in login-form.tsx
    forgot-password/              ← self-service reset request
    activate/[token]/             ← set password from an emailed link
    layout.tsx
  (dashboard)/                    ← all authenticated routes, shared dashboard shell
    dashboard/                    ← ADMIN + EDITOR: «Огляд» — charts + faculty/department tree
    admin/                        ← ADMIN-only pages
      rating/                     ← rating years: activate / clone / close / reopen
        [year]/                   ← per-section indicator editor
      stakes/                     ← redirects to /stakes (merged 2026-08-12)
        norms/                    ← додаток 5's норматив table + the year's contract coefficient
      science-plan/                ← ADMIN: planning years — create/clone/open/close
        [id]/                     ← the Додаток III catalogue editor for one year
      invites/                    ← bulk «надіслати запрошення» over people with no password
      rating-debug/               ← service page: renders every evidence form (no nav link)
      design/                     ← service page: design concepts (no nav link)
      audit-log/
    staff/                        ← ADMIN + EDITOR (НПП + non-НПП unified list); create
                                    is a dialog on the list, not a route — see faculties/
      [id]/
        edit/
        rating/                   ← the staff member's rating tab
        kharakterystyka/          ← their Характеристика (п.38 licence positions)
        science/                  ← their наукова робота, read-only — ADMIN + «Перевірка науки»
    faculties/                    ← [id]/, [id]/edit/; create is a dialog on the list
                                    (`CreateFacultyDialog`), not a `new/` route — same
                                    move as staff's, 2026-09-21, followed here 2026-09-29
    departments/                  ← same shape; [id]/stakes/ redirects to /stakes/[id]
    divisions/                    ← same shape; create/delete is ADMIN-only. [id]/ is the
                                    division's SETTINGS page (name, switches, entity and
                                    field rights, one Save) — no [id]/edit/, no
                                    admin/permissions/; the old URLs redirect
    profile/                      ← own profile (personal data only)
    achievements/                 ← USER: «Мій рейтинг» + submission forms
      [section]/                  ← add an activity from section 1–5
      students/                   ← «Мої залучені здобувачі» — own StudentClaim list
      kharakterystyka/            ← own Характеристика
    science-plan/                 ← НПП: their own план наукової роботи (Додаток III)
    moderation/                   ← ННВ + ADMIN: discard self-reports, verify publications
    division-data/                ← EDITOR: their division's direct-entry grid
    rating/                       ← ADMIN + EDITOR: university-wide rollup
    science-plans/                ← ADMIN + «Перевірка науки» division: every кафедра's plans
    stakes/                       ← ADMIN/проректор: Кст + бонусний фонд across all кафедри
      [id]/                       ← the завідувач's grid for ONE кафедра (додаток 2)
    my-department/                ← завідувач/декан: their кафедра
      students/                   ← ADMIN rules on StudentClaims; a head/декан reads
    actions.ts                    ← sign-out
    layout.tsx                    ← dashboard shell (sidebar), redirects anonymous to /login
  api/                            ← NOT covered by proxy.ts — every route authenticates itself
    auth/[...nextauth]/           ← NextAuth handler
    export/ratings/               ← zip of per-staff Excel forms (or one, with ?staffId=)
    export/kharakterystyka/       ← same shape, for the Характеристика
    export/rating-chart/          ← ranked bar charts as PDF (@react-pdf/renderer)
  globals.css
  layout.tsx                      ← root layout
  page.tsx                        ← redirects by role

components/
  ui/                             ← shadcn base components (Button, Input, etc.)
  [feature]/                      ← admin/, staff/, rating/, stake/, kharakterystyka/,
                                    dashboard/, faculty/, department/, division/, profile/

lib/
  db.ts                           ← Prisma client singleton
  auth.ts                         ← NextAuth config (jwt callback re-reads Staff for role/tokenVersion)
  auth/                           ← password rules + the login throttle (LoginThrottle)
  audit.ts                        ← diffChanges
  labels.ts                       ← FIELD_LABELS and enum label maps
  permissions.ts                  ← role/field/entity guards shared by actions
  activation.ts                   ← invite + reset tokens (separate lifetimes)
  log.ts                          ← logError / logWarning — see «Errors: never swallow one»
  utils.ts                        ← cn() and other shared utilities (shadcn convention)
  mail/                           ← mailer, templates, validity phrasing
  queries/                        ← read-only DB functions, one file per entity
    scope.ts                      ← who oversees whom: scopeOf (read) vs headOf (decide)
    roster.ts                     ← ON_ROSTER — spread into every «current» query
  rating/                         ← scoring, recompute, db-specs, profile-derived, export
  stake/                          ← ставки: units, formula, settle, claims, norms, status-bonus
  kharakterystyka/                ← the п.38 licence document and its Excel export
  specialities/                   ← speciality codes and their кафедри
  students/                       ← the admitted-student register (server-only, ~240 KB JSON)

validations/                      ← Zod schemas, one file per entity

types/                            ← next-auth.d.ts (session shape)

prisma/
  schema.prisma
  seed.ts                         ← three modes; read its header before changing a seed

proxy.ts                          ← optimistic cookie gate only (see «Next.js 16 notes»)
```

Tests live next to the file they cover (`*.test.ts`), so `lib/` and `actions.ts` folders
contain test files alongside the source. There is no `hooks/` directory yet — add one if a
custom hook ever appears.

## Phase 2 — Achievement & Rating system (built)

Full design and milestone history: `docs/phase-2-plan.md`. The 2026 indicator catalogue:
`docs/rating-2026-catalogue.md`. Read those before changing rating behaviour.

How an indicator's value gets in is decided by `ActivityType.inputSource`:

| Source             | Who enters it                          | Where                           |
| ------------------ | -------------------------------------- | ------------------------------- |
| `NPP_SUBMISSION`   | the НПП, for themselves                | `/achievements/[section]`       |
| `DIVISION_MANAGED` | editors of `verifyingDivision`         | `/division-data`                |
| `PROFILE_DERIVED`  | nobody — synced from the Staff profile | `lib/rating/profile-derived.ts` |

Rules that are easy to get wrong:

- **There is no approval queue.** Submissions are `APPROVED` on save and count immediately; `PENDING` is never written. Oversight is _post_-moderation: ННВ editors and ADMIN discard a wrong entry with a reason (`/moderation`). So «Зараховано» means "counts", not "someone checked it".
- **ADMIN may take a discard back** (owner, 2026-11-02): «Повернути» in the `/moderation`
  drawer of a discarded entry (`restoreActivity` / `checkRestoreActivity`,
  `app/(dashboard)/moderation/actions.ts`). ADMIN only — moderators discard but never restore —
  and only in an OPEN year. The entry keeps its frozen `score`, the reason is cleared, the total
  is recomputed and the audit log gets an entry. **Refused when the person already holds the same
  DOI under that indicator in another entry** (`lib/rating/reused-doi.ts`, shared with
  `createActivity`): the dialog checks as it opens and offers only «Скасувати»; to get the old
  entry back, discard the newer one first. Why it exists: the НПП cannot simply re-enter the work
  when the Характеристика freeze or the one-DOI rule blocks it.
- **«Перевірено» is a separate flag** (`Activity.verifiedAt`), manual, publications only, and it does **not** affect the score.
- **Scores are frozen at save.** `Activity.score` is computed once; editing a coefficient later does not rewrite existing rows.
- **A deactivated indicator scores nothing.** Only `APPROVED` rows of an `isActive` type count — see `COUNTED` in `lib/rating/recompute.ts`. Toggling `isActive` recomputes everyone holding it.
- **`year` is always derived** from the type's template, never taken from client input.
- **5.1 scores nothing and is mandatory, judged at the CLOSE** (owner,
  2026-10-19, replacing 2026-10-16's «nothing else opens until 5.1 is
  filled»). Its form opens with «Я лектор»; nothing else is drawn until it is
  on, and then the вид роботи, дисципліна, посилання and at least one матеріал
  are required (`requiredWhen: { field, checked }` — see `FieldCondition`).
  While the year is open nothing waits for it: every section can be filled and
  every total adds up. Розділ 5 shows `RatingGateNote` while it is empty, and
  «Мій рейтинг» and the Excel form warn beside the total. `closeYear` is the ONE
  place the rule applies: whoever has no entry of every
  `ActivityType.gatesRating` indicator gets 0 — the snapshot (`blocked`) AND the
  stored totals /rating reads, division-entered points included
  (`lib/rating/rating-gate.ts`). `reopenYear` recomputes exactly those people.
  Its own rows read «✓ Виконано» / «Не заповнено», never a number
  (`GateMark`), in every list, the sidebar, moderation and the Excel form.
- **A person the departments gave disciplines to answers 5.1 once for EACH of them**
  (owner, 2026-11-19; `AssignedDiscipline`, loaded from the departments' `NAME_TOPICS.json`
  by `pnpm db:import-disciplines`; `db:discipline-pick` marks the form with
  `fromDisciplines`). The discipline box becomes a select over THEIR list
  (`withAssignedDisciplines`), «Я лектор» is a per-entry answer, and `closeYear` zeroes
  whoever has a discipline with no entry (`lib/rating/rating-gate.ts`). Nobody on no list
  keeps the old one-entry rule. **Several entries per discipline are allowed** (owner,
  2026-11-24: one shortened name stands for every group); only an exact repeat — same
  discipline, same answer, same link — is refused (`isRepeatEntry`). The list is the
  departments' work and is often wrong (typos, Latin letters, abbreviations, electives), so
  three tools exist: `db:discipline-fix-names` renames a mistyped ENTRY to its assigned
  name; `db:discipline-list-edit` replaces one assigned name in ONE person's LIST; and
  on «Дисципліни 5.1» ADMIN / ННВ press **«Зарахувати запис»** (`countEntryForDiscipline`,
  `lib/disciplines/count-entry.ts`) to give one of a person's own unmatched entries the
  missing discipline's name — only the `discipline` text changes, audited with the old
  name, no undo button. **Or without any entry** (owner, 2026-11-24, «admin can just confirm»):
  **«Зарахувати без запису»** (`acceptDiscipline`, **ADMIN only** — owner, 2026-11-24; ННВ keeps
  «Зарахувати запис») marks the assigned discipline itself
  accepted — `AssignedDiscipline.acceptedAt` / `acceptedById` — and the rule reads it as
  answered (`AssignedName.accepted`); nothing is written to the person's entries, the
  checklist says «зараховано без запису», and **«Скасувати зарахування»**
  (`revokeAcceptance`) takes it back. Both are audited. `db:import-disciplines` replaces a
  person's rows from the file, so re-importing undoes a list edit AND an acceptance. The
  science plan still comes first — that gate is unchanged.
- **ADMIN edits a person's 5.1 list and marks a «не лектор» from the UI** (owner,
  2026-11-30: «so to not redeploy every time»). On «Дисципліни 5.1», «Налаштувати» on a
  row and «Додати» (a name search, for somebody not on the page) open one dialog
  (`DisciplineSetupDialog`) with one Save (`saveDisciplineSetup`, ADMIN only, open year,
  audited): the list — rename IN PLACE (an acceptance stays with its row), remove, add;
  `planListEdit`, `lib/disciplines/list-edit.ts` — and the switch «Не лектор у {year}».
  **«Не лектор» is a per-year row, `NonLecturer`** (staffId + year UNIQUE): nothing of
  5.1 is required of them that year — `blockedStaff` skips them at the close and
  `loadRatingGate` gives no warning, exactly like a newcomer (`exemptFromGate` in
  `lib/rating/rating-gate.ts`). Their list and entries are kept; the next year starts
  clean. The page lists them under «Не лектори (без 5.1)» even with no list, and leaves
  them out of «Не вистачає записів». Not to be confused with an ENTRY saved with «Я
  лектор» off (the «Є «не лектор»» tab). Re-running `db:import-disciplines` replaces
  an edited list from the file; the mark is untouched.
  **Their 5.1 reads «✓ Виконано»** (owner, 2026-12-01): `loadFilledGate` is open for them
  (the sidebar, Розділ 5's header), and the rating table and the Excel form take a
  `nonLecturer` flag (`nonLecturerIds`); their «owed disciplines» checklist is hidden. A
  newcomer still reads what is really filled.
- **A box can be required only in some state of the form** — `requiredWhen` on
  any kind: `{ field, in }` (a select's answer), `{ field, checked }` (a switch;
  the box is also hidden and dropped while it is off) or `{ field, empty }`
  (another box left empty — 3.10's «DOI or ISSN»). `schemaForFields` enforces
  it; on a checkbox it means «at least one of the group». `hide: true` on `in` /
  `empty` also hides the box while unmet and drops its value — 3.10's article
  link is not drawn once a DOI is given (owner, 2026-10-19).
- **A book is typed in друкованих аркушах, not pages** (owner, 2026-10-16). The
  page-based indicators (3.7 монографія, 2.2 видання) ask «Друкованих аркушів»
  (`sheets`, one decimal) and «Кількість співавторів». The person's share is
  `personalSheets` — sheets ÷ co-authors, rounded to 0,1 — and it is what is
  scored and what Характеристика п.3 judges. A монографія's share must reach
  `scoring.minShare` (1,5); 2.2 has no floor. A row saved before carries
  `pages` and is read as pages ÷ 24 until `pnpm db:book-sheets` converts it.
- **3.7 asks the whole book AND the person's own part** (owner, 2026-11-29): «Обсяг
  усього видання» (`sheets`) and «Мій обсяг» (`ownSheets`, never more than the whole),
  no co-authors box — a chapter in a collective monograph typed as the whole book
  failed п.3's «≥ 5 sheets». The rule's `scoring.ownShare` says so (a switch on
  `/admin/rating/[year]`); `personalSheets` reads `ownSheets` when an entry has one,
  else divides by the co-authors (closed years, typed п.3 rows). 2.2 keeps the old
  two boxes. Existing databases: `pnpm db:rating-3-7-own-sheets`, which also moves
  every open-year 3.7 entry into the two boxes (own = the old share) — otherwise an
  old entry printed the book alone, its co-authors count gone with the box.
- **3.20 takes a link AND a PDF, both optional** (owner, 2026-11-30; it was «PDF
  required, link hidden» for a few hours the same day) — the PDF is the first rating
  field that uploads, kind `file` (PDF only, 10 MB). Stored in the evidence as
  `{ fileId, fileName }`; the bytes are a `RatingFile` (sha256 UNIQUE, many-to-many
  with `Activity`, key `rating/<year>/<uuid>.pdf`). **One document is stored once**:
  `presignRatingUpload` answers «reuse» for a hash already stored and the save connects
  the entry to it; an upload that raced past is folded in (`lib/rating/rating-files.ts`).
  Refused only: one person putting the same document on two entries of one indicator
  row (`ratingFileProblem`). Upload on Save via `saveWithUploads`, checked from the
  stored bytes (`verifyUploadedObject`). **Opened by the owner, ADMIN and a moderating
  division only** (`mayOpenRatingFile`, `ratingFileUrl`); others see the name. A file
  goes with the LAST entry that holds it (`dropOrphanRatingFiles` — НПП delete, a
  Характеристика line removal, the close-year purge), its R2 object after the commit.
  The url kind's `legacy` flag (not drawn, dropped on save, still printed) stays in the
  code but no catalogue form uses it now. Existing databases: `pnpm
db:rating-3-20-file`, after the migration.
- **3.12 asks who is entering it** (owner, 2026-11-30): «Моя роль» — науковий
  керівник (консультант) or здобувач (their own defence), with a note under the box
  (`hint` on a select, drawn as the field's description). Both score the same (by the
  degree); only the SUPERVISOR feeds Характеристика п.6 (`licencePositions` with
  `when: { field: 'role', in: ['supervisor'] }`). Existing databases: `pnpm
db:rating-3-12-role` — the role of old entries by the owner's rule: whoever entered
  their OWN surname as «ПІБ здобувача» is the defender (3 of 26 on a prod copy).
- **One DOI once per person per POINT, in every year** (owner, 2026-10-27).
  `createActivity` refuses a DOI the person already holds in the same indicator
  — matched by `code` across years, case and prefix ignored. Another point may
  reuse it, co-authors each enter it, and a discarded or deleted entry frees
  it. Production had three second articles saved with the first one's DOI
  pasted in. The rating form also warns when the description or link names a
  different DOI, and offers «Підставити» when the box is empty (`doiHint`) —
  a hint, never a refusal.
- **A `ratingYear` date is judged against the TEMPLATE's year**, never today's
  (3.11's «Дата публікації»): a 2026 rating still open in January 2027 takes
  2026 publications. Pass `ratingYear` to `schemaForFields`; without it the
  calendar year stands in.
- **1.6 pays every post, one row each** (owner, 2026-10-28). «Each different
  post pays its points to the sum» — two posts the положення prints under one
  option included (лабораторія + центр = 30 + 30). The sync writes one SYSTEM
  row per held post, its `post` in the evidence so rows stay paired with their
  post; a headship counts as a post. `effectiveAdminPosition` (the highest)
  is no longer what the rating pays.
- **Closed years are read-only** and render from `RatingEntry.snapshot`. Appeals go through ADMIN `reopenYear` → fix → close again.
- **A division indicator can split its points among a group** (owner, 2026-12-18; rating
  2.6, priced «балів / група розробників»). `ActivityType.splitsAmongGroup`, a switch on
  `/admin/rating/[year]`. The editor enters the work on ONE НПП's cell on «Дані відділу»
  and names «Інші учасники групи»; `saveGroupActivity` gives everyone the same record
  worth `round2(N ÷ M) × multiplier` (`lib/rating/group-split.ts`), linked by
  `Activity.groupId`. Editing any member's entry edits the whole group; taking a member
  off deletes their entry; `clearDivisionActivity` of one re-splits the rest; a group of
  one has `groupId` null. All or nothing, a failing member named. A member ADDED who
  already holds the identical record is refused (it would pay twice). The one-person
  save and the bulk dialog refuse such an indicator. /moderation never discards a
  division entry, so it never touches a group. Known: `deleteStaff` cascades a member's
  entry without re-splitting. 2.4 has the same wording and is NOT switched on (owner:
  waits for its people's decision).
- **2.6's and 2.4's «Освітня програма»** (owner, 2026-12-18; 2.4 on 2026-12-22): «Рівень вищої освіти» then the
  programme — typed on «Розробка» (a new curriculum may be for a new ОП), picked on
  «Оновлення» and 2.4's self-analysis from `EducationalProgramme` (`pnpm db:import-programmes`). The text field
  carries `fromProgrammes`; `withProgrammes` (`lib/educational-programmes/fields.ts`)
  expands it at runtime into a select with `filterBy: 'level'` and options carrying
  their `parent` level — every place that DRAWS or VALIDATES the form calls it (today
  the /division-data page and its actions). The answer stays the programme's NAME, so
  old typed entries print as before and must be picked again when edited. The table is
  the first piece of a coming «Освітні програми» page; until then the list changes
  through the import script.
- **ADMIN can multiply ONE entry's points** (owner, 2026-12-01: «instead of duplicating
  the same article details … we would just set a multiplier» — 3.19's журнал issues).
  `Activity.multiplier`, a whole number 1–20, default 1; **`score` stores the multiplied
  points**, so every total, ranking, chart, Excel and snapshot follows unchanged, and
  the base is `score ÷ multiplier` (`lib/rating/multiplier.ts`). Set with the «×N» under
  the points on `/staff/[id]/rating` (`setActivityMultiplier` in
  `app/(dashboard)/moderation/actions.ts`, ADMIN only, open year, APPROVED, audited). **Only
  ADMIN sees it** — the НПП and everybody else see the points alone, and only that page
  receives the multipliers. Not on a PROFILE_DERIVED row (the sync rewrites it) nor on
  5.1. A division editing the entry on «Дані відділу» keeps it (`upsertDivisionActivity`,
  `batchUpsertDivisionActivity`). «Не більше N» still counts records, and Характеристика
  and Рейтинг кафедри count works, so a ×3 entry is still one there.
- **A section, or Рейтинг кафедри, can close BEFORE the year** (owner, 2026-12-01:
  «section 3 closes sooner»). On `/admin/rating`, under the years, «Закрити частину N
  року раніше» lists the active open year's sections and Рейтинг кафедри, each with
  «Закрити» / «Відкрити» (`setSectionLock`, `setDepartmentRatingLock`, ADMIN only,
  audited). Stored as `RatingSection.lockedAt` and `RatingTemplate.departmentRatingLockedAt`.
  A closed section: **only ADMIN** adds, deletes or discards an entry of it — the НПП
  (`createActivity` / `deleteActivity`), the divisions (all three «Дані відділу» writes)
  and the moderators (`removeActivity`) are refused by `sectionLockProblem`
  (`lib/rating/section-lock.ts`); the section page shows a note, no form, no delete. A
  closed Рейтинг кафедри: only ADMIN saves (`departmentRatingLockProblem`), the page is
  read-only for the head. No whitelist. Closing the year closes everything anyway;
  reopening it leaves these as they were. Known: «Дані відділу» and /moderation still
  draw their buttons — the server refuses with the sentence.

### Indicators live in the database, not in code

Each `ActivityType` row carries its own form definition (`evidenceFields`) and scoring rule (`scoring`), both JSON, plus `itemNumber` and `maxPerYear`. Adding or changing an indicator is an ADMIN action in `/admin/rating/[year]` — **no code change**. Consequences:

- **Never key rating behaviour on `code`.** Read the row: `parseTypeSpecs(row)` gives typed field specs, the scoring spec and the generated Zod schema. `computeScore(type, evidence)` takes the type, not a code. Per-indicator behaviour is a **column**, and there are three: `isActive`, `requiresVerification` («Перевірено» on /moderation) and `entityFirstEntry` (the bulk group dialog on /division-data). All three were code lists once, and each one silently excluded any indicator an admin built themselves.
- **Divisions are identified by `registryKey`, never by `name`.** The name is editable on /divisions; matching on it left a re-added catalogue indicator with no verifying division and blanked the export's «Дані внесені» column.
- **Select options carry their own `points`.** There is no central points map at runtime.
- **A year owns its structure.** `cloneTemplate` copies the JSON, so reshaping 2027 cannot touch 2026 — which is what makes reopening an old year for a correction safe.
- `ACTIVITY_TYPES_2026` + `EVIDENCE_FIELDS` are now **seed input only**: `dbSpecs(def)` converts a catalogue def into the row columns. `catalogueType(code)` gives tests the same view the app builds from a row.
- **What still needs code:** a new field kind (`lib/rating/evidence-fields.ts` + renderer + Zod generator), a new scoring kind (`lib/rating/scoring.ts`), and `PROFILE_DERIVED` indicators (they map to a Staff column). `specProblems()` is the contract between a field set and its rule — it guards both the builder and the seed.
- **Changing a scoring kind is a data migration, not just a code change.** `scoring` and `evidenceFields` are JSON columns, so editing the catalogue in `lib/rating/` leaves every existing row untouched and the running app keeps the old behaviour. `pnpm db:seed` upserts the current template; a **cloned** template is not reseeded and needs a one-off script (see `prisma/gate-to-check-sum.ts`). `computeValue` throws on a kind it does not know, so a missed row fails loudly instead of scoring `NaN`.

## Розподіл ставок (built)

Full specification: `docs/stake-distribution.md`. Read it before changing anything here.

Two people, two screens. ADMIN/проректор allocates pools across all 31 кафедри on
`/stakes`; the завідувач spreads one pool among their own people on `/stakes/[id]`,
which is додаток 2 on screen. **A декан sees neither** (owner, 2026-09-24 — they
used to read every grid of their faculty): both pages gate on `headOf`, and
«Мій факультет» (`/my-faculty`) shows no fund. It DOES show the saved ставки
(owner, 2026-10-02, reversing 2026-09-24): a total per кафедра on «Кафедри» and
the Ставка column on each кафедра's page — read-only, the head's own split.

Three facts shape every model, and all three are easy to lose:

1. **Every ставка is an INTEGER HUNDREDTHS.** Never a float, in the database or in
   any sum. The old system used floats and produced negative «нерозподілено» — a
   кафедра that had overspent according to a subtraction and had not according to
   the people in it. See `lib/stake/units.ts`.
2. **`Кст` bounds the first term only.** The pool is spread by rating; recruitment
   bonuses are a second phase, months later, handed out by hand. `bonusPoolHundredths`
   is a separate column and **the formula must never read it**.
3. **There is no approval step** (decided 2026-08-10, retracting Q1). ADMIN sets the
   pool, the завідувач spreads it, and that is final. Do not add a SUBMITTED/APPROVED
   status or an approver id.

Rules that are easy to get wrong:

- **Headship is not a `Role`.** It is derived from `Department.headId` and
  `Faculty.deanId`, because one person is routinely a head, an НПП and a division
  editor at once. `scopeOf` answers «may I look», `headOf` answers «may I decide» —
  the difference is a декан. A завідувач is never also a декан (`headDeanConflict`).
- **The formula follows the university's own working sheet**, not the положення's
  printed formula, which overspends when computed literally. Two passes, both
  normalised, so the кафедра lands on its pool by construction. See
  `lib/stake/formula.ts`.
- **Four rules meet on one number** — the person's Мін/Макс, «тільки збільшити», what
  is left of both funds, and the 0,05 ladder. They interact, so they live and are
  tested together in `lib/stake/settle.ts`. Note that «тільки збільшити» is currently
  enforced on the client only; the server checks bounds and the ladder.
- **Overspending is allowed and shown, never refused.** The university's own sheet
  does the same. Refusing it deadlocked the grid, because ladder rounding can put the
  formula's own proposal above `Кст`.
- **A year is never taken from client input.** Every ставка mutation compares the
  submitted year against `activeYear()` and refuses a mismatch (`closedYearProblem`).
- **A student claim is the app's first and only approval queue**, deliberately: a
  rating entry affects its own author, but a claim takes a bonus from a colleague who
  may have recruited the same person. Duplicates are shown as evidence — there is no
  automatic winner and no «assign to».
- **Only ADMIN confirms or rejects a claim** (2026-08-25, retracting «admin/head can
  approve» of 2026-08-17). A confirmed claim pays a bonus out of a fund the завідувач
  then spends, so the head is not the one confirming it. A head still READS
  `/my-department/students` — the duplicate list is context for their own ставка
  grid — and `canDecide` there is `isAdmin` alone. **A декан does not see this page**
  (owner, 2026-09-24): it gates on `headOf`. Since 2026-10-02 a декан does see
  the saved ставки on «Мій факультет», read-only.
- **`StakeStatusBonus` is information, never money.** The grid shows what somebody's
  positions and recruited students add up to; the head still types the ставка.
- **A person's Мін/Макс is per кафедра, not per person.** `StaffStakeLimits` carries
  a `departmentId`, and the additional кафедра never inherits the primary one's
  bounds — the lookup is scoped and the fallback is `PART_TIME_LIMITS` (0,10–0,25),
  not `DEFAULT_LIMITS`.
- **A ставка is kept when somebody's «Основне» is flipped** (owner, 2026-10-08,
  reversing 2026-08-26). Turning the switch off, or swapping which кафедра is the
  main one, used to delete the head's ставка and Мін/Макс silently. Now only a
  кафедра the person has LEFT stops paying them; on one whose kind changed the
  stale explicit bounds go and exactly enough of a new Макс is written to cover
  the kept rate (never lower, never more than it needs). It is audited as
  `raisedLimits`.
- **ADMIN may type any ставка, with no upper limit — the Макс moves up to meet
  it** (owner, 2026-10-08). `seedAllocations` no longer refuses one above the
  ceiling: it throws `LimitRaiseNeeded`, the whole save rolls back, and the form
  asks «Підвищити максимум ставки?». Only a re-send with `confirmRaise` raises
  anything — the server decides, the popup is not the guard. The floor is still
  refused and nothing ever lowers a Макс.
- **`Staff.employmentRate` is the SUM across every кафедра that pays somebody.**
  `saveDistribution` writes it, adding what the other кафедри already allocated this
  year. Writing only this кафедра's share meant the second head to save overwrote
  the first. `headcount` counts сумісники so `Кст ≥ 0,1 × N` covers them; `Кнпп`
  never does.

## Характеристика (built)

Full specification: `docs/kharakterystyka.md`. The п.38 licence document: twenty
positions a person either satisfies or does not, derived from their activities over a
five-year window. `Кнпп` — how many people on a кафедра meet enough of them — is
**never stored**; it is computed in `lib/queries/get-department-knpp.ts`, because
freezing it would go stale the moment somebody submits an achievement.

**Заморозка — four switches on `/admin/freeze`, no redeploy** (owner,
2026-11-11; three constants until then). ADMIN only. One `FreezeSettings` row
(`id = 'default'`, created by its migration, never deleted): «Характеристика»
(`kharakterystykaFrozen`), «Показники рейтингу, що входять до характеристики»
(`linkedRatingFrozen`), «Профіль НПП» (`profileFrozen`) and «Заморозити все»
(`allFrozen`) — the master is an OVERRIDE, a thing is frozen when its own
switch OR the master is on, so turning the master off brings back what the
three said. Plus a whitelist, `FreezeExemption`: one list for all four
switches, a person on it is frozen by nothing. ADMIN is never frozen and is
refused from the list. Both are audited (`FreezeSettings`, `FreezeExemption`).

- **Rules in `lib/freeze/rules.ts`, no database**: `effectiveFreeze(settings,
{ role, exempt })` → a `Freeze` `{ kharakterystyka, linkedRating, profile }`
  for ONE viewer. `profile` is for `USER` only. **Reads in
  `lib/freeze/state.ts`**: `loadFreezeSettings()` (React-cached per request),
  `isFreezeExempt(staffId)`, and `freezeFor(session.user)` — the one question
  a page or action asks, then hands the answer down. Every helper takes that
  `Freeze`, never a role: `linkedRatingProblem(freeze, licencePositions)`,
  `ownEditableFields(freeze)`, `self-entry`'s `Who.freeze`. A client form gets
  it as a prop. The ADMIN's note on a person's record (`adminFreezeNote(role,
settings, exempt)`) reads the SETTINGS and says «у списку винятків» for a
  whitelisted person.
- **What each switch closes.** The document: a non-admin cannot type, delete
  or remove a line of a Характеристика. Linked rating: a non-admin cannot add,
  delete or discard a rating entry of an indicator with `licencePositions`
  (НПП `createActivity`/`deleteActivity`, `/division-data`, `/moderation`),
  because the document is computed live from those rows; other indicators stay
  open. Profile: see «The profile is frozen for the plain НПП» above.
- **Known gap (KISS, chosen over a stored copy):** the profile-derived
  positions follow the live profile.
- Tests mock `@/lib/freeze/state` (nothing frozen); the frozen mechanics are
  tested with a `Freeze` passed in, so both states run every time.

**An НПП touches their Характеристика only through the rating and п.15 / п.20**
(owner, 2026-11-17): they type and remove lines on those two positions alone
(`SELF_TYPEABLE_POSITIONS`, `removePositionProblem` in
`lib/kharakterystyka/self-entry.ts`); lines typed elsewhere before stay and
count, and only ADMIN removes them. The freeze switch still closes all of it.

**Any line can be removed — final — by ADMIN** (2026-10-06; the НПП only on
п.15 / п.20 since 2026-11-17). An open year's rating line is deleted from the rating too; a
closed year's is only hidden (`KharakterystykaRemovedLine`); an imported one is
hidden (`removedAt`) so a re-import cannot bring it back. The table is
«Removing a line» in `docs/kharakterystyka.md`.

Which indicators satisfy which position is `ActivityType.licencePositions`, a JSON
column and not a list in code — for the same reason `requiresVerification` and
`entityFirstEntry` are columns: a code list silently excludes every indicator an
admin builds themselves, and the вчена рада votes new ones in yearly.

## Перегляд рейтингу (built, owner 2026-12-21)

`/rating-inspection`: every НПП's entries and scores in one rating section, every
year, **read-only**. Asked for by the проректор з наукової роботи (Носаченко В. М.),
who inspects Розділ 3 and must change nothing. Spec:
`docs/superpowers/specs/2026-12-21-rating-section-inspection-design.md`.

- **A personal grant, not a role and not a division switch** (owner: «keep it simple,
  V2 redoes permissions»): `Staff.ratingInspectSections Int[]`, empty = nothing,
  set by ADMIN with «Перегляд рейтингу» beside the role on `/staff/[id]` (owner,
  2026-12-22; `setRatingInspectSections`, audited; not on an ADMIN or an archived
  person) — `pnpm db:rating-inspector` does the same and lists every grant. ADMIN sees every
  section without it. The one question is `inspectionSectionsFor(session.user)`
  (`lib/rating/inspection-access.ts`), read from the database on every load —
  the page and the nav link ask it. A grant opens THIS page alone: `/rating`,
  `/moderation`, `/staff` and the person's record stay closed to a USER with it.
- **Nothing on it writes**: no action, no form, no button but navigation. A stored
  file is named, never opened (`mayOpenRatingFile` is unchanged); ADMIN's
  multiplier is not shown, only the points.
- **Master and detail**: the people with their section score on the left, the
  chosen person's lines on the right, field by field (`evidenceItems`), grouped
  by indicator, discarded ones struck through with the reason; before anyone is
  chosen, the section's indicators with counts. The whole view is the URL
  (`lib/rating/inspection-href.ts`); ← / → walk the list.
- **An open year reads the activities; a closed year its snapshots** — the
  snapshot's line ids are not the activities' (2025), so a closed line shows its
  saved summary, not its fields. The list is `listRatings`, so a closed year keeps
  whoever was in it and an open one follows `/rating`: on the roster, no external
  part-timer, no newcomer. Somebody the close zeroed for a missing 5.1 shows 0 with a
  note saying why, and their lines keep their points.
- Pure rules in `lib/rating/inspection.ts` (tested), reads in
  `lib/queries/get-section-inspection.ts`.

## Рейтинг кафедри (built)

A кафедра's OWN report (`/department-rating`), filled by the завідувач or the
заступник з наукової роботи — separate tables (`DepartmentIndicator`,
`DepartmentReport`), not the staff's personal rating. Spec:
`docs/superpowers/specs/2026-10-20-department-rating-design.md`.

**A line is added to a running year with `pnpm db:department-rating-catalogue`** (report
first, `--apply`): it creates the missing lines of the ACTIVE year from
`catalogue-2026.ts` and nothing else — except the stored position (`order`) of the
lines that follow a new one, which it brings to the catalogue's. Reports keep their
values (keyed by line id). 7.4 «у фахових виданнях категорії «Б»», 2 points a
record, was added this way (owner, 2026-11-24). It is counted from the personal 3.9 («Б»
publications, `publication_cat_b`) like 7.1/7.2 are from 3.8: the same category under
shorter wording, so FULL.

**Some lines are counted from the staff's personal entries** (owner,
2026-11-16; spec `2026-11-16-department-rating-derived-values-design.md`).
`DepartmentIndicator.derivation` (JSON, null = typed by hand) names the
personal indicators by `code`, a select option to filter on, the identifying
fields and the text field. `getDepartmentDerived` computes it on every read —
**never stored**, like `Кнпп`:

- **Whose:** primary `departmentId` = this кафедра, `ON_ROSTER`, `RATED`. Not
  `onDepartment` — the sheet counts «ЛИШЕ ШТАТНИХ», so no сумісник.
- **Works, not entries — one work shown once with everybody who entered it**
  (`lib/department-rating/group-works.ts`): the same ISBN / DOI / link / number,
  or the same text once case, quotes and punctuation are ignored, joins
  co-authors' entries; texts `sameWorkByText` calls alike are joined too but
  marked «перевірте», every spelling listed. Text never joins two entries whose
  ISBN / DOI / number differ. (Owner, 2026-11-16, after the browser test: every
  НПП enters the кафедра's own topic, and line 5 offered 13 for 3 topics.) **An apostrophe
  is part of the word** (owner, 2026-11-24): `wordsOf` drops it before splitting, because
  «здоров’язбережувальної» typed as «здоровя'збережувальної» left two words unmatched in
  a 19-word title (0.89, under `COPY_SHARE` 0.9) and one topic counted twice. **Only a
  DOI, ISBN or number identifies a work; a plain link does not, and nothing — key or
  text — joins two entries whose DOIs differ** (owner, 2026-11-26, science's rule of
  11-13): one person pasted a journal issue's page for two articles, and four articles
  of 7.4 showed as two under other titles (29 works → 34 on a prod copy). Three
  refinements from the check on a prod copy, all in `doiKey` / `keyOf`: a DOI with an
  address glued on («…(60)https://…») gives no key, so the text decides; one DOI typed
  with a hyphen or a space more or less is one key; and a **Web of Science record link**
  (`WOS:<15 digits>`) is a key of its own (`wos`, «однаковий запис Web of Science») —
  one article titled in two languages was split without it. A co-author who pasted
  ANOTHER article's DOI stays a line of their own; that is the data, not the rule.
- **The hint is one tinted box under the line** (owner, 2026-11-17: loose
  buttons read as vague), `components/department-rating/derived-hint.tsx`.
  **FULL** lines say «Автозаповнення з рейтингу НПП: N» with «Використати N» —
  «Замінити на N» when the box holds another number, «✓ Збігається» when it
  matches; **PARTIAL** ones say «знайдено N, можливо, більше — перевірте й
  впишіть самі», no button; nothing found is one quiet line, no box. Every
  box has «Переглянути роботи (N)». The box keeps what the head types; nothing is written by
  itself. Open year only. Existing databases: `pnpm db:department-rating-derivation`
  (report first, `--apply`), after `migrate deploy`.

## Планування наукової роботи (built)

Full specification: `docs/superpowers/specs/2026-09-15-science-plan-design.md`.
Наказ №152's Додаток III: an НПП plans **≥500 годин of наукова робота per
ставку per навчальний рік** (pro-rata below a full ставка), split across 18
printed items, each catalogued as a `ScienceWorkType`. **план** (the target
and the rows a person intends) and **факт** — a `ScienceRecord`, what one
person draws from a `ScienceWork`'s pool, with evidence and post-check
moderation — are both built. Only the official export form (D19, no sample
supplied) and the Crossref DOI check (optional, later) are not.

**This is not the rating.** The rating scores achievements in **балах** with
its own coefficients, to rank people. Додаток III prices the same real-world
work in **годинах**, to fill a workload quota — two measuring systems over one
world, D3's fully separate tables, sharing only the scoring engine and
evidence-field machinery lifted out of `lib/rating/`.

Easy to get wrong:

- **Hours are INTEGER HUNDREDTHS OF AN HOUR, never a float** — the same rule
  `lib/stake/units.ts` enforces for ставки, applied to `plannedHundredths`,
  `hoursHundredths` and `totalHundredths` alike. `toHundredths` freezes the
  value at save; editing the наказ later never rewrites a row already saved.
- **The ставка behind a plan's target is the PER-КАФЕДРА one from
  `StakeAllocation`, never `Staff.employmentRate`.** A сумісник on two кафедри
  has two plans, each targeted by its own share. `SciencePlan.rateHundredths`
  refreshes from the кафедра's розподіл while the template is OPEN; `null`
  means **no target shown at all**, not a guessed one (D8). A plan **locks**
  on submission (`lockedAt`) — факт can only be recorded against a locked plan.
- **One `ScienceWork` per identity, `dedupKey` UNIQUE.** `identityFields`
  (doi, link, title, in priority order) build the key — `link` is the RECORD's
  own «Посилання на роботу» (`lib/science/identity.ts`), so a type never asks
  for the same address twice — **but only a link that IS a DOI identifies a
  work** (owner, 2026-11-13): two authors in one збірник share its page, and
  keying on it refused the second one's own article. An ordinary address falls
  through to the title — and a work sharing the SAME link with a description
  that reads as a copy is refused too: `findSimilarWorkKey`
  (`lib/science/similar-work.ts`), words of the SHORTER text found in the
  longer ≥ 90 %, differing printed page ranges or any number each text has and
  the other lacks («Частина 1/2», a year) = two articles
  (`lib/science/similar-title.ts`). It reads the stored `link`, so works saved
  under the old `url:` key are found without re-keying them. Asked on create AND
  on an edit that moves the description or the link (`updateWorkEvidence`,
  refusing with «Робота з такими даними вже існує»). A type whose identity is
  `link` ALONE still keys by the address, as the last resort; `YEARLY` carries the навчальний рік (`ONCE` does not) and `SHARED` no
  person-prefix, so the SAME article can never be entered twice
  university-wide. A second person who tries it is told who has it and to
  agree the hours with them (`ExistingWorkPanel`) — **nobody joins a work by
  themselves** (owner, 2026-09-30, replacing D17's «Приєднатися»).
- **The pool is divided by the AUTHOR, not by whoever types fastest**
  (owner, 2026-09-30). `ScienceWork.totalHundredths` is the whole pool a
  `SHARED` type divides. Whoever enters the work names its co-authors from the
  НПП list and the hours each gets; **the author's own share is what is left
  and is never typed**. `lib/science/coauthor-store.ts` writes it: a co-author
  with a SAVED plan gets a `ScienceRecord`, one without gets a
  `ScienceCoauthorShare` (a reservation that counts against the pool the same
  way) which `lockPlan` turns into a record the moment they save the plan.
  Only the author (or ADMIN) changes the list afterwards, with
  `updateCoauthors` — a co-author cannot move their own share, nor delete
  their record (owner, 2026-10-02): one named by mistake asks the author to
  take them off. `@@unique([staffId, workId])` stops
  the same person holding a work twice. Every SUM over `hoursHundredths`
  filters `status: 'APPROVED'`, and every pool arithmetic counts reservations
  too (D20, ННВ/ADMIN decline a record with a reason, post-check not a gate).
- **D27 — a record needs at least one of link or file, never neither.** The
  link lives on the WORK (one DOI, not one per co-author); a file
  (`ScienceRecordFile`, in R2) is proved by re-sniffing and re-hashing the
  STORED bytes, never the browser's own claim, and its SHA-256 is **UNIQUE
  university-wide** (D28) — the same evidence can back only one work, ever.
  **Except a shared file** (owner, 2026-11-13): a вид роботи with
  `ScienceWorkType.sharedFile` — the two conference types — lets colleagues
  connect to the ONE stored file instead of uploading it (the organisers issue no
  certificate; the programme names every presenter). The hash stays unique, the
  file is stored once, and `ScienceRecordFile` ↔ `ScienceWork` is a many-to-many
  (`work.files` reads are unchanged). `presignUpload` answers `reuse` BEFORE any
  bytes move; saves take `{ existingFileId }` as well as `{ objectKey }`
  (`resolveIncomingFile`, `lib/science/file-intake.ts`) and re-check the rule
  (`fileShareProblem`, `lib/science/file-share.ts`): the вид shares files, the
  file belongs only to shared вид (never somebody's сертифікат), and this person
  does not already hold it on a work of the same вид. **A file and its R2 object
  go only when NO work holds it** (`dropOrphanFiles`, in `deleteRecord`,
  `deleteFile`, `replaceFile` and `closeScienceYear`) — delete and replace name
  the work, because a shared file has several. `pnpm db:science-shared-file`
  switches the flag on in existing databases (report first; no admin switch yet).
- **A file is PICKED at once and UPLOADED only on Save** (owner, 2026-11-14,
  replacing «uploaded the moment it is picked», which left an object in R2 for
  every form closed unsaved and kept the picker busy — for ever when the network
  hung). Picking registers the `File` in `lib/files/pending-upload.ts` and
  hands the form a placeholder `{ objectKey: 'pending:<id>', fileName }`; every
  save that can carry a file wraps its server action in `saveWithUploads` (add /
  attach / replace record, qualification, the profile and staff forms for the
  diploma and certificate scans). It uploads behind a full-page blocking overlay
  (`components/ui/saving-overlay.tsx`: 20 s for the server's answer, 2 min per
  PUT, one Cancel, a «leave site?» prompt), swaps in the real key and calls the
  action; if anything fails — or the save is refused — what went up is deleted
  again, so a failed save leaves nothing in R2. Closing the tab aborts a PUT in
  flight and R2 keeps only a finished object. A placeholder that reaches a
  server action is refused (its key is in nobody's folder). **A new caller must
  wrap its save in `saveWithUploads` and its uploader in `withPlaceholders`.**
  **The picked file is copied into memory at pick time** (`holdInMemory`,
  2026-11-26): a picker's `File` points at the disk, and one moved, locked or
  «online only» in OneDrive by Save failed there as a «network» error. An
  unreadable file is now refused beside the field. **A failed PUT is reported**
  to the server log (`files.uploadFailed`, `app/(dashboard)/files/actions.ts`)
  with its kind — `refused` (R2's status), `blocked` (never got through) or
  `timeout` — because the server never sees the PUT itself.
  The duplicate-file rules (D28, the same-person rule, reuse of a shared file)
  are judged at Save now, and show as the save's error. What follows is what the
  SERVER does with the key it receives, unchanged. `presignUpload` needs no
  work — `objectKeyFor` names only the навчальний рік — so `saveRecord` takes
  an `{ objectKey, fileName }` it verifies from the stored bytes and attaches
  in the same transaction that creates the work. The old order (key contained
  the workId, so the upload waited for the record) made a file-only record
  impossible and a failed upload unrecoverable. Every refusal after the
  verification drops the object; an abandoned pick is swept by `discardUpload`.
  **The R2 bucket needs a CORS rule or nothing uploads at all** — see
  `docs/deployment.md` §3a and `pnpm r2:cors`.
- **Correcting is an edit, not a delete-and-retype.** `updateWorkEvidence`
  recomputes the pool from the evidence and moves the AUTHOR's draw with it
  (what the co-authors and reservations leave — never the editor's, who may be
  an ADMIN with no record); what it refuses is a pool that leaves the author
  nothing. Measuring against every claim, the author's own included, refused
  the two commonest corrections there are.
- **The author deleting their record deletes the WHOLE WORK** (owner,
  2026-09-30): every co-author's record, every reservation and its files. The
  co-authors' hours were the author's to give and nobody else can move them, and
  the work's `dedupKey` would block the article from ever being entered again;
  `DeleteRecordButton` warns the author, by number, first. **Only the author
  deletes** (owner, 2026-10-02, reversing «a co-author withdraws their own
  record»): a co-author has no bin and `deleteRecord` refuses them with
  `COAUTHOR_CANNOT_DELETE`. (An INDIVIDUAL work goes with its owner for the same reason: D24
  prefixes its key with their `staffId`, so it guards nothing else.)
- **A co-author may count their share in the NEXT навчальний рік** (D55,
  owner 2026-10-02 — the boss's proposal, amending D30's «no splitting across
  years»). Only a co-author, never the author; only on a SHARED work; only
  while its year is open; and only when its date (the стаття's publication
  date, otherwise the day it was entered) falls January–August of the year the
  рік ends in — spring 2027 can go to 2027/2028, autumn 2026 cannot
  (`deferralYear`, `lib/science/count-year.ts`). The share becomes a
  `ScienceCoauthorShare` with `academicYear` set and turns into a record in
  that year when the person saves its plan — so **a record's `templateId` may
  differ from its work's**. Never re-entered next year.
- **…or mark it «уже списану»** (owner, 2026-10-27, replacing 2026-10-07's
  «Вже зараховано у 2025/2026»). A co-author who already used the work
  elsewhere — a докторант's own plan, a рік reported on paper — presses
  «Відмітити як уже списану» (`writeOffShare`): never the author, SHARED only,
  year open, and **no date window** — the old mark was offered only for
  January–August of the previous рік and missed every other case. The share
  becomes a reservation with `writtenOffAt` set: it counts nowhere, keeps its
  hours in the pool, so the author's and other co-authors' hours do not move,
  and `attachReservations` never turns it into a record. «Повернути» (`setShareYear`
  with the work's own year) undoes it while the year is open. The button is a
  VERB on purpose — the old label read as a status and somebody took it to mean
  the article had been counted. Migration `20261027120000` turned the old marks
  (a share moved to an EARLIER рік) into this one.
- **A decline is of the WORK, not of one record** (owner, 2026-09-30). The proof
  is shared, so when it is wrong nobody counts until it is fixed:
  `removeScienceRecord` switches off EVERY record of the work and stamps
  `ScienceWork.declinedAt` — the same moment it writes into each record's
  `removedAt`, which is how a resubmit or an undo restores exactly those and not
  a record somebody withdrew earlier. The author (or ADMIN) fixes the link or
  file and presses «Надіслати на повторну перевірку» (`resubmitScienceWork`): it
  counts again **at once**, marked «Виправлено» on /moderation, and ННВ may decline
  it again — not an approval step, the app has none for science. What gets fixed
  is whatever the reason names: the link, the file **or the co-authors** (a valid
  one the author left out is a real reason). `updateCoauthors` therefore works
  while a work is declined, and everyone it adds joins switched off under the
  same stamp (`WorkRef.declined` in `coauthor-store.ts`), counting only on the
  resubmit. Co-authors are told whom to ask and cannot fix it. ННВ can never
  remove a record, only decline it; `closeScienceYear` is what drops a work still
  declined when its рік closes, with its files.
- **Oversight is a division switch, «Перевірка науки»**
  (`Division.canOverseeScience`, D43), read by `canOverseeScience()` in
  `lib/science/oversight.ts`; ННВ has it by migration. Never match ННВ by
  `registryKey` for this again. Only ADMIN and that division see
  `/science-plans`, decline records, open other people's files and reopen a
  submitted plan (`unlockPlan`), and read one НПП's plan and records on the
  record tab `/staff/[id]/science` (owner, 2026-10-05). **A завідувач and a
  декан see no science data at all** (D44) — `/my-department/science-plans` was removed.
- **The fact owes `max(план, 500 × ставка)`** (D37, `doneTargetHundredths`);
  the plan itself is still measured against the norm — and **cannot be saved
  below it** (D52, owner 2026-09-24): `lockPlan` refuses, the dialog disables
  «Так, зберегти». A draft under the norm is fine; a submitted one is not.
- **The rating waits for a saved plan** (D56, owner 2026-10-05). «Розділ 1–5»
  show «Спершу збережіть планування…» until EVERY кафедра the НПП is on has a
  `lockedAt` plan in the open навчальний рік, and `createActivity` /
  `deleteActivity` refuse the same way — `planGate` in
  `lib/science/plan-gate.ts`. No open science year means no gate. **No ставка,
  no planning**: «Запланувати роботу» is disabled and `savePlanRow` refuses a
  NEW row (an edit still saves); the header says why (`NO_RATE_DETAIL`). Such a
  person stays blocked from the rating until the завідувач distributes.
  The rating's note (`PlanGateNote`) names every кафедра still missing a plan,
  says which of them has given no ставка and whom to ask, and its button opens
  that кафедра's tab (`?dept=`) — a сумісник with the main plan saved used to
  land on «План збережено» and never see the cause (owner, 2026-10-28).
- **Link and file are two separate rules per вид роботи** (D47,
  `ScienceWorkType.linkRule` / `fileRule`: REQUIRED / OPTIONAL / NONE, set by
  ADMIN). Only when neither is REQUIRED must one of the two be given; a proof
  on a NONE side proves nothing and is refused on save. **Five types are link
  REQUIRED, file NONE** (owner, 2026-09-30, after reading the наказ's «Форма
  звітності»): the дисертація, both п.3 books and the two п.10 editorial
  types. **The стаття is link OR DOI, at least one** (owner, 2026-10-02): link
  OPTIONAL, file NONE, and a filled DOI counts as a proof (`doiProof` in
  `lib/science/evidence-rule.ts`). The DOI stays its own field and the link
  box REFUSES one (`linkProblem`) — pasted as a link, the same DOI keyed as two
  works and the article went in twice. `pnpm db:science-link-isbn` carries the
  rule to existing databases and moves a DOI already saved in a link box into
  the DOI field. Every other type is link OR file, at least one — a
  certificate, order or review is a document, and a person holds it as a PDF as
  often as a URL. `requiresFile` no longer exists. **Both NONE = no
  proof needed** (D53, owner 2026-09-24): п.12 «Керівництво аспірантами» is
  recorded by the аспірант's ПІБ alone; «never neither» holds everywhere else.
  **That ПІБ is to be CHOSEN, not typed** (owner, 2026-10-07): `pickFrom:
'aspirants'` on the group's first field draws one select of the аспіранти
  the НПП supervises by the аспірантура's list (`listMyAspirants`), and
  `saveRecord` / `updateWorkEvidence` refuse anyone else's
  (`pickedPersonProblem`). **Built but switched OFF** until a complete list
  is in — the first left out the first year; `db:import-aspirants --pick`
  turns it on. The stored answer is the three name fields either way, so a
  record typed before keeps its key and text, and stays editable.
- **A record PROVES the work; it does not track when it was done** (D50,
  owner 2026-09-24). The execution month (D41/D48/D49) is **hidden, not
  removed**: `SHOW_EXECUTION_PERIOD` in `lib/science/execution-month.ts` is
  `false`, so nobody picks a month, «Виконано» is grouped by пункт like «План»,
  and `saveRecord` stamps the month of saving into the NOT NULL
  `executedMonth`. Flip the constant to bring the picker, the month headings,
  the month on /moderation and ⚙ «Останній місяць» back — every stored row
  stays valid. Month maths only through that file, which reads Kyiv time.
- **The стаття's «Опубліковано/Проіндексовано» refuses old publications** (D51,
  window widened 2026-10-30). `publishedOn` is a `date` evidence field with
  `rule: 'currentYear'`: from 1 January of the FIRST calendar year of the
  record's навчальний рік to today (Kyiv) — for 2026/2027 that is 1 January
  2026, so autumn-2026 articles stay takeable in spring 2027 and a 2025 one is
  refused, by the picker and the schema alike (`academicYearBounds`; the рік
  is the template's, passed as `academicYear`, never the client's). Without a
  рік it falls back to the calendar year (`currentYearBounds`). A value already
  saved is not re-judged on edit. A faked date inside the window is ННВ's to
  catch. Never one of the type's `identityFields`, so a typed date cannot make
  one article look like two. The same article cannot go in twice across роки:
  a ONCE work's `dedupKey` carries no year (only YEARLY adds it).
- **A file is changed by whoever entered the work or uploaded it; a record's
  only proof is swapped with `replaceFile`, never deleted first** —
  `deleteFile` refuses it and names «Замінити». (D46's «every co-author
  changes their own share» is retired: `updateRecordHours` and «Моя частка» no
  longer exist — see the pool bullet above.)
- **A book's ISBN is required only for a монографія / підручник and for a
  перевидання, never for a посібник** (owner, 2026-09-30): the field carries
  `requiredWhen: { field: 'option', in: ['monograph'] }`, which `schemaForFields`
  enforces because the select is in the same object.
- **The record form reads: name → kind → link → details → co-authors** (owner,
  2026-09-30). `splitAtLink` (`lib/science/field-order.ts`) puts the link box
  after the first choice field (the article's category), or after the title when
  there is none — and after a book's ISBN, which identifies it; the file box
  follows it; the rest of the вид роботи's own fields
  (DOI, ISBN, pages, dates) come next and «Співавтори» last. The order of the
  fields themselves is the catalogue's, stored in JSON — so a database made
  earlier is reordered by `pnpm db:science-link-isbn`, not by the seed.
- **Sheets are typed with ONE decimal at most** (owner, 2026-10-16): the three
  «Кількість друкованих аркушів» fields (монографія, перевидання, рецензування)
  carry `decimals: 1`. The box REFUSES a second digit while typing
  (`limitDecimals`, a text box that takes a comma or a point and always SHOWS
  the comma — the Ukrainian separator, owner 2026-10-19; every printed number
  goes through `decimalText` too) and `schemaForFields`
  refuses it again on the server; a value already saved is not re-judged on
  edit. A монографія may be **0,5** sheets here, перевидання and рецензування
  1 (owner, 2026-10-19) — the rating's 3.7 and the Характеристика's п.3 keep
  their 1,5 per person: the two systems measure apart. The
  catalogue change reaches existing databases through
  `pnpm db:science-sheets-decimals`, not the seed.
- **A failed save must never destroy a form.** Every science dialog runs its
  action through `attempt()` (`lib/science/attempt.ts`): a rejected request
  (a phone losing signal, a server error) would otherwise be re-thrown into
  the page's error boundary, replacing the whole page — dialog and everything
  typed with it. It becomes the same `{ error }` a refusal is, shown inside
  the dialog beside the button to try again.
- **Catalogue changes reach existing databases through a one-off script**, not
  the seed (`pnpm db:science-link-isbn` for the article link, the book ISBN and
  every type's proof rules): the seed overwrites what an admin edited, production is never seeded
  again, and a cloned template is never reseeded. Report first, `--apply` to
  write.

## Підвищення кваліфікації / Стажування (built, owner 2026-10-13)

A plain record list on an НПП's profile: courses and internships, each with the
document that proves it. Tab «Підвищення кваліфікації/Стажування» at
`/profile/qualifications` (your own) and `/staff/[id]/qualifications`; table
`Qualification`; actions in `app/(dashboard)/qualifications/`.

- **It feeds nothing** — not the rating, not the ставки, not the Характеристика.
  No year gate and no `NPP_RATING_OPEN` freeze: it is not rating data.
- **Who may do what** (`qualificationAccessFor`, `lib/qualifications/access.ts`;
  every action asks it through `authoriseQualifications`, the tab flag is not a
  permission): the НПП reads and writes their own; ADMIN reads and writes
  anybody's; an EDITOR whose division carries **`canViewQualifications`**
  («Перегляд підвищення кваліфікації», a switch like `canOverseeScience`, set on
  `/divisions/[id]`) **reads only**, files included. **A завідувач and a декан read
  their own people's records, files of the qualifications included, and write nothing**
  (owner, 2026-11-06): `overseesStaff` (`lib/queries/scope.ts`) — head of a кафедра the
  person works on, additional ones too, or декан of its факультет. They get no
  Excel (`canViewAnyQualifications` stays ADMIN and the division), and the
  diploma and certificate scans stay closed to them: `authoriseQualifications`
  lets an overseer through only when the qualification file action passes
  `allowOverseer`. For anybody else the staff route is `notFound`. **Only an НПП has records** —
  every action refuses an administrative owner, ADMIN included.
- **Серія and номер are both optional, and there is an optional «Посилання»**
  (`url`, owner, 2026-10-14) — some certificates carry no number at all. The link
  is **http(s) only** (`validations/web-link.ts`, the one rule the language
  certificates share), because it is drawn as a clickable link. A document with
  neither серія nor номер prints no «№» (`documentNumber` returns `null`); the
  Excel has a «Посилання» column, last.
- **Four kinds of document** (owner, 2026-11-06 added the fourth): довідка,
  сертифікат, **свідоцтво** (`COMPLETION_CERTIFICATE`, migration
  `20261106160000`), диплом — `QualificationDocumentType`, labels in
  `lib/qualifications/options.ts`. Only a диплом changes the topic box's label.
- **The topic box is one column.** Its label is «Тема стажування», or
  «Спеціальність» when the document is a диплом; the Підвищення кваліфікації /
  Стажування toggle is `kind` and changes no field.
- **The date on the document is limited to the last five CALENDAR years**
  (owner, 2026-10-14, replacing five навчальних років) — in 2026 nothing before
  01.01.2022, up to today; it moves on 1 січня, Kyiv time. It follows the
  calendar, **not the rating year or the навчальний рік** — these
  records are independent of the rating. `qualificationMinDate()`
  (`lib/qualifications/window.ts`) limits the date picker and the Save button;
  the schema refuses it again on the server. An existing record older than the
  window may be corrected while keeping its own date (`keepDate`), and is still
  listed.
- **Credits are INTEGER HUNDREDTHS** (`creditsHundredths`, 1,5 → 150); the
  schema (`validations/qualification.ts`) keeps `credits` as a number up to two
  decimals and the action converts. Required, ≥ 0.
- **Hours are NEVER typed or stored: 1 кредит = 30 годин**
  (`hoursFromCredits`, `lib/qualifications/format.ts`). The form shows them
  under the credits as the person types; the list and the Excel compute them.
  There is no `hours` column (dropped 2026-10-13) — a second number would only
  have a way to disagree with the first.
- **The scan is optional and one per record**, stored as columns on the row. It
  uploads straight to R2 before the save (same flow and checks as science
  evidence, through `EvidenceFileField` with its own `FileUploader`), under
  `qualifications/<staffId>/<uuid>.<ext>`; `isQualificationKeyOf` stops anyone
  attaching a key from another person's folder. **Its SHA-256 is NOT unique**
  (unlike science's D28): nothing here is claimed hours, and a person may attach
  their own scan again. Deleting a record or replacing its file deletes the
  object; deleting a _person_ does not (the known R2 gap).
- **Excel export** (`GET /api/export/qualifications`, one sheet, **a row per
  PERSON with at most four columns**, owner 2026-11-03): every record is a block
  of lines in the last cell, newest first (`qualificationText`). The columns
  before it say only what the list was not already narrowed to — no filter:
  ПІБ | Факультет | Кафедра; a факультет filter: ПІБ | Кафедра; a кафедра
  filter: ПІБ alone. The cost, accepted: the sheet cannot be sorted or summed
  by date or credits. People with no records have no row. Filterable:
  `?staffId=` for one НПП — the «Вивантажити Excel» button on
  their tab — or the same query string `/staff` is on for the whole list — the
  «Вивантажити кваліфікації» button beside «Вивантажити штат» (the old
  «Експорт», renamed; ADMIN only, unchanged). For ADMIN and a division with
  `canViewQualifications` — **not the НПП themself**; the route refuses them
  as the button hides from them.
- Audited as entity `Qualification`; its field labels are
  `ENTITY_FIELD_LABELS.Qualification`.

## Мовні сертифікати in «Освіта» (built, owner 2026-10-14)

Two optional documents in an НПП's «Освіта» card: the English certificate (not
below B2) and the державний сертифікат про володіння українською мовою. Table
`LanguageCertificate`, **one row per person and kind** (`@@unique([staffId, kind])`).
Information only — they feed nothing.

- **They are NOT Staff columns, and not a tab.** They are fields of the Education
  card, saved with the ordinary profile Save through BOTH `updateStaff` (ADMIN,
  granted editors) and `updateOwnProfile` (the НПП). Both call
  `takeCertificates` to lift them out of `updateData` BEFORE `tx.staff.update`, then
  `prepareCertificates` (scans verified before the transaction) and
  `applyCertificates` (rows written inside it) — `lib/staff/language-certificates.ts`.
  **A certificate key left in `updateData` would be written to a Staff column that
  does not exist.** `createStaff` drops them: a scan lives under the person's own
  id, so the create dialog does not draw them (the card gets `certificates` only
  for an existing person).
- **Fields.** Both have an optional **Посилання** (`url`, http(s) only — never
  another scheme, it is drawn as a link). **Номер stays mandatory** (owner,
  2026-10-14: made optional and taken back the same day — only the
  qualifications' number is optional). English: Серія (optional), Номер,
  **Рівень (B2, C1 or C2 — B2, the baseline, is the default)**, Ким виданий,
  Дата видачі. Ukrainian: Серія (optional), Номер, Рівень володіння (**free text**, as the certificate words it,
  required), Дата видачі, and the
  commission's decision as **number + date, both or neither** — one general label
  «Рішення Національної комісії зі стандартів державної мови» over two inputs.
  Each has one optional scan. The English default lives in the popup's DRAFT only:
  the form row stays empty until «Додати», so the default alone never makes a
  certificate «entered». The English level is nullable in the schema (a certificate
  saved before it existed still saves); the popup always sets one.
- **Optional as a whole, strict once begun** (`validations/language-certificate.ts`):
  an empty block stores nothing (and deletes a stored one); the moment anything —
  a scan or a link included — is entered, номер, дата and the kind's own third
  field (рівень / ким виданий) are required. **A schema here must accept its own OUTPUT**: the form passes the
  server what the resolver produced, and an empty block's output is `null`, which
  the action parses again. Refusing it made every save answer «Невірні дані».
- **Who writes** (`authoriseCertificateWrite`, for the upload; the save applies the
  same through the field filters): the НПП their own, ADMIN anybody's, an EDITOR only
  with STAFF UPDATE **and** the grant for that very certificate — `englishCertificate`
  / `ukrainianCertificate` are fields in the division settings' «Освіта» group
  (`ACADEMIC_EDITABLE_FIELDS`). Only an НПП has them.
- **Who opens a scan**: the owner, ADMIN and a division with `canViewQualifications`
  — exactly `authoriseQualifications(…, 'read')`, one rule for both kinds of scan.
  The TEXT is read like the rest of «Освіта»; heads and деканs see it, not the file.
- **Scans**: the qualifications' flow (`ScanField` over `EvidenceFileField`, key
  `language-certificates/<staffId>/<uuid>.<ext>`, SHA-256 not unique). A failed
  save leaves the staged scan alone — the form still holds its key, so the retry
  finds it; a replaced or removed scan's object is deleted AFTER the commit.
  The popup's «Додати» / «Готово» is disabled while a chosen file uploads, so a key
  R2 has not finished writing never reaches the form; a scan staged in a popup visit
  and then abandoned (Скасувати, Esc, ×) is discarded by the slot
  (`visitScan` in `components/staff/certificate-fields.tsx`).
- **UI is a button → card → popup, like the diplomas** (owner, 2026-10-14: «not
  overpopulated for the default user»): the diploma cards, then the certificate
  cards, then **every «Додати …» button at the bottom of «Освіта»** (owner,
  2026-10-14: «Додати освіту» and the two certificate buttons, in that order —
  `CertificateFields` hands the cards and buttons to `EducationCard` separately);
  the popup edits a draft and hands it back with «Готово», the profile's
  «Зберегти» saves.
- Audited as one readable line per certificate on the `Staff` entry
  (`englishCertificate`, `ukrainianCertificate` in `FIELD_LABELS`).

## Зовнішній сумісник (built, owner 2026-11-10)

`Staff.isExternalPartTimer` — a person from another institution who works part-time on
ONE кафедра. **Still an НПП** (`isNpp` stays true): profile, Характеристика (the
positions from the profile plus lines typed by hand), «Підвищення кваліфікації/Стажування»
(kept for now — removing it later is easier than adding it) and a ставка in the кафедра's
spread, badged «Зовнішній сумісник». **Outside the university's rating system:** no rating,
no «Мої здобувачі», no science plan (the plan may be added later — one place to change).
Everything lives in `lib/staff/external-part-timer.ts`.

- **Who sets it:** ADMIN, and an editor whose division was granted the `isExternalPartTimer`
  field (group «Організаційне»); on CREATE anybody who may create a person. A завідувач
  cannot. The schema (`validations/staff.ts`) requires an НПП on exactly ONE additional
  кафедра and no main one — so the 0,10–0,25 ставка limits apply and Кнпп never counts them.
- **Switching it on FREEZES, never deletes** (owner: «prevent mistakes … revert without any
  harm»). Rating entries, activities, plans and claims stay in the database. The rating
  lists leave them out (`RATED` in the queries: `/rating`, charts, top, trend, the
  division-data grid, science plans and coauthor lists, student claims, the ratings Excel),
  every action that would add refuses (`createActivity`, `deleteActivity`, student claims,
  science plan and records, division-data), their rating and science pages redirect or 404,
  and the profile-derived sync leaves their rows untouched — switching it off finds
  everything as it was and the next save brings it up to date. **Closed years are history
  and keep whoever was in them.**
- **Ставка:** the формула sees their rating as 0 (`OF_RATED_STAFF` on every
  `ratingEntries` read in the ставка code), so it proposes their Мін, and the head types
  the number as for anybody.
- **UI:** a switch in «Місця роботи» of the staff form, the badge on `/staff`, the profile
  and the ставка grid; no Рейтинг tab, no «Мої здобувачі» / «Наукова робота» in the nav.
- **Known, not done:** «Моя кафедра» (`list-my-department`) still lists them with their
  rating column (a frozen figure, if any); the moderation page can still discard or restore
  an old entry of theirs (ADMIN / ННВ).

## Новачок — стаж 0 (built, owner 2026-11-26)

An НПП whose `pedagogicalExperience` is **0** is not expected to have a rating or a
Характеристика. An EMPTY стаж is not 0 — that person is rated as before. Nothing is
stored or deleted: the day HR types стаж 1, they are back everywhere. Everything is in
`lib/staff/newcomer.ts` (`isNewcomer`, `EXPECTED_IN_RATING`, `expectedInRating(where)` —
wrapped in an AND, because a bare OR spread into a `where` would overwrite
`onDepartment`'s).

- **Hidden** from the open year's `/rating`, the charts and the PDF report, the «top», the
  trend, the dashboard, and the bulk ratings and Характеристика Excel archives (their own
  file still downloads). Left out of `Кнпп` and its п.38 lists — in `getDepartmentsKnpp`
  AND in the ставка grid's own count (`get-stake-distribution.ts`) — but **kept in both
  headcounts**: they are in the ставка grid and paid. The licence card counts them apart
  (`newcomerCount`, «Із них N зі стажем 0…»), so they never read as «не досягають». The
  formula never reads `Кнпп`. Closed years keep whoever was in them.
- **Never blocked**: `blockedStaff` skips them at `closeYear`, `loadRatingGate` is open (no
  5.1 warning), and `getSciencePlanGate` is open. They may still add entries. A
  «Виконано» mark (the sidebar, Розділ 5's header) reads `loadFilledGate` — what is
  really filled — never the open gate.
- **Unlike an external part-timer** (`RATED`), nothing refuses them: the ставка формула
  reads their real points, divisions enter data for them, and Рейтинг кафедри still counts
  their works.

## Перевірка профілів (built, owner 2026-11-04)

ADMIN-only page `/admin/profile-check`: the ORCID, Web of Science, Scopus and
Google Scholar of every active НПП, judged against what the university requires.
Ported from the standalone Python `npp-profile-scraper`. Code in
`lib/profile-check/`; tables `ProfileCheck` (latest result per person and
platform, replaced on every run — a status board, not a history) and
`ProfileCheckRun`.

- **The list is every active НПП, scanned or not** (owner, 2026-11-06). A person with no
  stored result shows «Не перевіряли» (has a link) or «Немає посилання» per platform
  (`emptyCellText`), and is never a «problem». It used to list only people with a
  result, so a fresh database showed a handful while the run popup counted ~300.
- **Four platforms, one `PlatformChecker` each** (`lib/profile-check/platforms.ts`).
  ORCID and Google Scholar are read over plain HTTP; **Web of Science through a
  browser**; **Scopus only by its link** (below). A platform with no checker
  would be reported `not_implemented`.
- **Web of Science** (owner, 2026-11-05) has no key-free API and its profile page
  is a JavaScript shell, so it is read in a browser (Playwright, the TypeScript
  counterpart of the old tool's Selenium; `lib/profile-check/browser.ts`). The
  profile shows without a login: name (`h1.wat-author-name`), the organisation,
  ResearcherID, ORCID and the Core Collection h-index. **Rules:** the ORCID on it
  is the person's own, the name is Latin, the organisation is the university
  (English or Ukrainian, a misspelling is not accepted); the h-index is a number
  with no threshold. **The Subject Categories are NOT checked any more** (owner,
  2026-11-06; they were a requirement for one day) — no check, no scraping, no
  export column. A missing
  record redirects to `/wos/error/authorNotFound`. **WoS rate-limits (owner
  2026-11-05, found the hard way):** after about a dozen profile loads from one
  address in an hour its own data calls (`/api/esti/SearchEngine/search`) answered
  **429** and the page stayed an empty shell. That is reported as a block, not as
  «did not load» (`whyNoProfile`); the door (`wosGate`) is ~10 s apart and a
  refusal closes it for ten minutes, so a full run takes ~25 minutes and may still
  be refused part-way. Do not hammer it while testing.
  **The browser is honest on purpose** — no stealth flags, no spoofed agent; a
  challenge page («Just a moment…») is reported as a block and everything fails
  fast for 10 minutes, never worked around. It needs a browser on the machine. With none of
  the settings below, an installed Playwright Chromium, Chrome or Edge is tried
  in turn — so a laptop works as it is. On a server set one:
  `PROFILE_BROWSER_WS` (a separate container — keeps ~300 MB of Chromium out of
  the app image), `PROFILE_BROWSER_PATH` or `PROFILE_BROWSER_CHANNEL`. If nothing
  starts, the platform says «Браузер недоступний» with the setting to use, the
  REAL reason for every candidate is logged once (`profileCheck.browser`), and
  the rest are unaffected; a failed start is not retried for a minute. **Not in
  the Docker image today — prod needs one of the three before this check works.**
  Whether Clarivate's terms allow it is the owner's call; the Researcher API
  (key, probably an institutional subscription) is the clean route.
- **Scopus through Elsevier's Author Retrieval API** (owner, 2026-11-05), when
  `SCOPUS_API_KEY` is set (`lib/profile-check/scopus/`; the key is free for
  non-commercial use — 5,000 requests a week, 3 a second; it lives in `.env`, never
  in git). `GET api.elsevier.com/content/author/author_id/<id>?view=ENHANCED`
  with the key in `X-ELS-APIKey` returns the ORCID, name, current affiliation,
  h-index and subject areas. **Rules, the same as for WoS:** the ORCID on the
  profile is the person's own, the name is Latin, the CURRENT affiliation is the
  university (English or Ukrainian, a misspelling is not accepted), and the
  h-index is a number with no threshold. The subject areas are not checked
  either (owner, 2026-11-06).
  **Without a key Elsevier answers 200 with a «minimized metadata response» —
  only the author id** — and scopus.com itself sends everything but a signed-in
  browser to a login, so the profile cannot be read any other way. That minimized
  answer is reported as «the key does not give the profile» (`minimized`), never
  as an empty profile. With no key set the checker reads only `authorId=` from the
  link and says so. A 429 closes the door for ten minutes like the other sites';
  the gate is ~0.5 s. **What the ORCID check adds:** the Scopus Author ID and the
  WoS ResearcherID listed on ORCID must be the SAME as in the person's own links
  (a numeric WoS record id cannot be compared and is skipped).
- **Google Scholar** (owner, 2026-11-04/05) is one plain GET of
  `scholar.google.com/citations?user=<id>&sortby=pubdate`;
  `lib/profile-check/google-scholar/`. **The rules are those of a reference
  profile the owner named** (`user=0Vx_b04AAAAJ`): (1) the **name** is Latin and
  carries the person's own ORCID — «Name (ORCID 0000-…)», compared with
  `Staff.orcidId`; another spelling of the same iD is only advice; (2) the
  **description** line names the
  university (English or Ukrainian, a misspelling is NOT accepted) AND its ROR
  link `https://ror.org/01p07y544` — the country is advice; (3) the **verified email**
  is at `uhsp.edu.ua` and its **homepage** link is the person's page on the university
  site (`uhsp.edu.ua/personnel/…`) — the `Verified email at … - Homepage` line, its
  domain read as the first domain in it so the page language does not matter
  (owner, 2026-11-06). **Advice only:** the **latest article** from this year or the
  last (the MAX year of the page) — «if you have up-to-date publications, please add
  them» — and the **keywords** (the profile's interests). The h-index,
  citations and i10-index (all time and last 5 years) are recorded as `ok`
  checks and have NO threshold. The six `<td class="gsc_rsb_std">` cells are read
  BY POSITION, not by label (labels follow the page language); if the count is
  not six the result is a warning, never invented numbers. Redirects are NOT
  followed: to a login page means no such (or a private) profile, to `/sorry`,
  a 429 or a CAPTCHA body means Google blocked us. **Scholar has no API and
  blocks scripts**, so `gate.ts` spaces every request (~7 s + jitter — 2 s got us blocked, owner 2026-11-05 — however
  many people run at once) and, after a block, fails everything for 10 minutes
  instead of lengthening it. Verified against the reference profile and on
  four others against numbers read by hand.
- **The Scholar NAME check judges letters, not the word «ORCID»** (owner, 2026-11-09,
  `checkScholarName`). An ORCID iD anywhere in the name counts — with or without the
  word «ORCID», brackets, a link form, spaces or hyphens between the groups — and
  must equal `Staff.orcidId`. What is left after taking the iD, the word and the
  brackets out is judged by `latinKind`: «Ім’я не латиницею» (really not Latin) or
  «В імені кириличні літери, схожі на латинські» (a Cyrillic С in «ORСID»). Leftover
  digits are «ORCID записано неправильно», not a letters problem. Only the exact
  `(ORCID 0000-…)` spelling is the recommended form (advice otherwise). The popup
  shows the Cyrillic letters of a mixed name in bold red (`cyrillicRuns`,
  `CurrentValue` in `profile-check-details.tsx`); «Зараз» is `text-sm`.
- **The local Scholar fetcher** (`scholar-selenium/`, GITIGNORED — real people's pages
  inside). Scholar blocked the dev IP, and a block is per IP, so the pages are fetched by
  a visible Chrome on the owner's machine and judged by the app's own checker:
  `export_todo.ts` (who needs a check → `todo.json`; `--all`), `fetch_pages.py`
  (Selenium, `py` not `python`; 12–25 s gap; ONE CAPTCHA to solve by hand, then stops
  after 10 min; resumable `manifest.json`; never bypasses a CAPTCHA, no stealth),
  `import_pages.ts` (feeds the saved HTML to `createScholarChecker` through a fake
  `fetch` and `saveResult`; `--dry`), `fix_names.ts` (re-judges only the stored name
  check after a rule change). Selenium does NOT prevent a block — it only lets a human
  solve the CAPTCHA. 2026-11-09: 177 profiles fetched into `edurank_prod_20261106`
  (the owner's local copy); ~104 other Scholar rows are from older rules.
- **Requirements per platform, at a glance** (errors unless marked advice). ORCID: Latin
  name — the PUBLISHED name when the record has one (it is the bold name in ORCID's
  header; given + family then sit under it), otherwise given + family (owner,
  2026-11-23); ≥2 emails — a VERIFIED `@uhsp.edu.ua` and a personal one; links — the university
  page always, WoS ResearcherID / Scopus Author ID when the person gave those profiles (and
  equal to them), Scholar is advice; country UA; the university listed (EN or UK), ★ and
  current; a publication from this or last year; advice: keywords, education, professional
  activity, position/кафедра/start date. WoS and Scopus: profile exists, its ORCID is the
  person's own, name Latin, (current) organisation the university; h-index recorded, no
  threshold; Scopus needs the institutional token on prod. Scholar: as above, plus
  description (university + ROR), verified email `uhsp.edu.ua`, homepage
  `uhsp.edu.ua/personnel/…`; advice: recent article, keywords, country.
- **The university's requirements live in `config.ts`** (name — English or Ukrainian, case/quotes/spacing ignored, a misspelling is NOT accepted — domain, country,
  the personal page host), not in the checks.
- **The ★ is read from ORCID's website JSON, not its public API** (owner,
  2026-11-04): `orcid.org/<id>/affiliationGroups.json`, an employment with
  `featured: true`. Checked against the rendered page on two profiles — one
  starred, one not — and they agree; `display-index` is NOT the star (matched in
  5 of 8). It is an undocumented endpoint, so any failure to read it leaves the
  star unknown and the check says «не вдалося перевірити», never «гаразд». No
  headless browser: the Python tool's Selenium was for this one bit.
- **A run is a background job in the server process** (no queue, no worker):
  `startRun` writes the row and returns, `executeRun` saves each person as they
  finish, the page polls `getRunState`. `heartbeatAt` tells a dead run (server
  restarted mid-run) from a live one — after `STALE_MS` it is marked FAILED when
  the next run starts. **One run per platform** (owner, 2026-11-04): four buttons, one per platform, because the speeds do not compare (Scholar is spaced to ~2 s a person, ORCID is not) and a block by one site must hold nothing back. Two runs of the SAME platform never overlap; ORCID and Scholar may run at once. `ProfileCheckRun.platform` (`all` = a run from before the split); a run saves only its own platform's rows, so it never touches the others'. With «Є проблеми» on, a button re-checks the people with a problem ON THAT PLATFORM. A started run is NOT audited (owner,
  2026-11-06: it changes no data, and the log page hides the old entries).
- **A result saved under older rules is read as today's** (`lib/profile-check/legacy.ts`,
  2026-11-06): the retired category check is dropped and an old latest-publication
  error shows as advice, the platform's status worked out again. Nothing is written back.
- **A failed attempt NEVER replaces a real result** (owner, 2026-11-05). `failed`
  means we could not ask (blocked, no browser, network) and says nothing about
  the profile. When Google began refusing, a re-run wrote «Не вдалося» over 294
  saved Scholar results. `saveResult` now keeps a stored answer (`ok`,
  `warning`, `error`) when the new status is `failed`; with nothing stored, or
  only an earlier failure, the failure IS written so the page shows it. A genuine
  `error` («profile not found») is an answer and does replace. The run counts
  its failures (`ProfileCheckRun.failed`, «не вдалося перевірити: N — попередні
  дані збережено» on the panel) and the per-person re-check says so too.
- **A run button opens a choice** (owner, 2026-11-05): «ще не перевіряли» /
  «всіх» / «Скасувати», over the people shown (with a filter) or everyone with a
  link on that platform. «Не перевіряли» = has a link and (no stored row, or the
  last attempt `failed`, or `no_link` with a link added since) —
  `lib/profile-check/pending.ts`, resolved on the server in `startRun`
  (`onlyMissing`), never from ids the browser sends. A site that refuses a long
  run part-way can thus be finished later without asking the first ones again.
- **A minute between two runs of one platform** (owner, 2026-11-05): after a run
  ends, the same platform cannot start another for `RUN_COOLDOWN_MS` (60 s,
  `lib/profile-check/cooldown.ts`). Pressing the button again and again is how
  Google and WoS were made to refuse us. The server enforces it in `startRun`
  (counted from the last run's `finishedAt`; a run that never ended has none and
  does not count); the button only counts it down («Зачекайте 52 с»). Per
  platform, because the sites' limits are per site. A person's re-check is not a
  run and is not held by it.
- **Every run counts its requests** (owner, 2026-11-05; `lib/profile-check/usage.ts`).
  Each limit that matters is a number of requests, and Google and WoS publish none
  — a count is the only way to learn where they cut us off. `countingFetch` wraps
  the `fetch` a checker is given, so ORCID, Scholar and Scopus are counted without
  knowing; WoS is read in a browser, so its checker calls `countRequest()` once
  per page load (the page's own data calls are not counted — its figure is a
  floor). The run row keeps `requests`, and — where the site says so in its
  headers, as Elsevier does (`X-RateLimit-*`) — `quotaLimit` / `quotaRemaining` /
  `quotaResetAt`. The panel shows the last 7 days per platform and Elsevier's real
  remaining quota while its window is open. **Known limits:** ORCID's anonymous
  public API 12 requests/s, 40 burst (over it: 503), 25,000 reads a day per IP —
  a registered client 100,000 a day (ORCID FAQ, 2025; it sends no usage headers);
  Elsevier 5,000 a week and 3/s per key. A person's re-check is not a run and is
  not counted. The usage read never breaks the page: a server on a stale database
  client shows 0 and logs.
- **Concurrency 4**, one retry on 429/5xx: ORCID's public API is rate limited.
- **Excel** `/api/export/profile-checks` (ADMIN; owner, 2026-11-09), built by
  `lib/profile-check/export-workbook.ts` (pure, tested): **a sheet per platform**, a row
  per person, a column per requirement of that platform (header = its label), each cell
  saying what the profile holds or what is wrong («Зараз: …»), plus Статус and a
  clickable Посилання. Colours: error → name AND its cells red; advice → cell yellow,
  name green; all fine → green; «Увага» → amber; **no profile on that platform → the
  whole row gray, taller, name only**. No filter → faculty and кафедра heading rows;
  any filter (кафедра, name, «Є проблеми») → flat, with Факультет/Кафедра columns, and
  with «Є проблеми» every sheet lists the same people who have a problem on ANY platform
  (so those without this platform show gray). **Sort: факультет and кафедра
  alphabetically; inside a кафедра** all fine → fine with advice → doubt → error → not
  checked / could not check → no profile, then by name. The default (grouped) file
  leaves 1 blank row after a кафедра and 3 after a факультет; the headings are taller
  and bigger (факультет 22 pt, кафедра 16.5 pt, the body 11). **«Вивантажити .zip»**
  (`/api/export/profile-checks/zip`, same filters): a folder per факультет, in it one
  `<кафедра>.xlsx` of that кафедра's people (no place columns, no headings) — no
  subfolder per кафедра, the file is enough (owner, 2026-11-09; the long names were also
  near Windows' 260-character path limit).

## Naming conventions

- Files and folders: `kebab-case` everywhere
- React component exports: `PascalCase`
- `actions.ts` colocated inside each feature route folder, `'use server'` at top of file
- Queries (`lib/queries/`): noun-first (`get-professor.ts`, `list-divisions.ts`)
- Zod schemas (`validations/`): entity name (`professor.ts`, `division.ts`)
- Hooks (`hooks/`): `use` prefix, camelCase (`useProfessorForm.ts`)
- Tests: colocated next to the file they test, `.test.ts(x)` suffix

## Audit log

Mutations use `diffChanges` from `lib/audit.ts` to capture before/after state in `AuditLog.changes` (JSON). The audit log page renders these diffs using `FIELD_LABELS` from `lib/labels.ts`.

**When adding a new field to any model**, also add its Ukrainian label to `FIELD_LABELS` in `lib/labels.ts`. When adding a new entity with mutations, wire up `diffChanges` in its `actions.ts` following the pattern in existing action files.

**When adding a new editable Staff field**, also add it to `ALLOWED_FIELD_NAMES` and to `FIELD_GROUPS`, both in `lib/divisions/field-grants.ts`, so it appears on the division settings page (`/divisions/[id]`) and can be granted to divisions.

## UI feedback conventions

Feedback must appear as close to its cause as possible:

- **Field-level problems → inline.** Required-but-empty, wrong format, etc. render as red text directly under the field (react-hook-form resolver + `FormField` error). Never a toast for something a field can show itself.
- **Modal (dialog)** — for actions the user must explicitly confirm (destructive, irreversible) or events they must understand before continuing.
- **Toast** — only for quick transient outcomes with no specific element to attach to: save success, unexpected server error.

## Errors: never swallow one

An action that fails must leave two traces — a Ukrainian sentence for the person
and an entry somebody can debug from. Before `lib/log.ts` existed there was only
the first, and «Помилка при збереженні» with no stack anywhere made a support
report unactionable.

- **Never show an error code, a digest or an id to a user.** They cannot act on
  it, and it makes an ordinary failure look alarming. A message says what failed
  and what happened to their work — «Не вдалося зберегти. Зміни не застосовано» —
  so they know whether to try again. Support traces an entry by `userId` and
  time, which every log line carries.
- **Write failures → `parseDbError(e, 'Ukrainian message', 'scope.action', { userId })`.**
  It splits the two cases by itself: P2002/P2025/P2003 are the person doing what
  the data forbids, so they get a specific message and are **not** logged;
  anything else is a defect and gets the stack, the scope and the caller's id in
  the log, while the person just gets the sentence.
- **Anything else you catch → `logError(scope, e, context)`** before returning a
  message. A bare `} catch {` that returns a string is how SMTP stayed broken
  with nobody knowing.
- **`logWarning`** for what nobody is blocked by and no id is needed — a failed
  invite mail, a backfill that did not run.
- Scope names the operation, not the file: `staff.archiveStaff`, `rating.closeYear`.
  It is what you grep when the report is «archiving is broken».
- Output is one JSON line per entry to stdout, which the container runtime
  already collects. There is no error table and no external service — if
  support gets painful, an `ErrorLog` model plus a small admin page is the next
  step, deliberately not an outside dependency.

## Key conventions

- **Commits: always use the `commit` skill (`/commit`)** — never compose raw `git add`/`git commit` commands yourself
- Import alias `@/*` maps to project root (e.g. `@/lib/db`, `@/components/ui`)
- App Router only — no Pages Router
- Server Actions for all mutations — no separate REST API layer
- Zod schemas are the single source of truth for validation — shared between client form and server action
- Role checks in server actions and queries, never only in components
- All UI text in Ukrainian — no hardcoded Ukrainian strings in logic files, only in components
- Add tests whenever practical — colocated, not in a separate test directory
- `lib/utils.ts` — `cn()` and shared utilities (shadcn convention, do not move)

## Tailwind v4 + shadcn conventions

- No `tailwind.config.js` — configure via `@theme` directive in `app/globals.css`
- Use Tailwind utility classes; avoid arbitrary values (`[value]`) when a standard utility exists
- Follow shadcn/ui patterns for all base UI components
- PostCSS plugin: `@tailwindcss/postcss`

## Next.js 16 notes

This is Next.js 16 with React 19 — APIs and conventions differ from older versions. Before writing any routing, data-fetching, or caching code, check `node_modules/next/dist/docs/` for current behavior. Do not rely on pre-2025 Next.js knowledge.

`proxy.ts` (Next 16's rename of `middleware.ts`) is an **optimistic gate only**: it checks that a session cookie exists and nothing more. It deliberately does not call `auth()`, because it runs on every route including prefetched ones and `lib/auth.ts` re-reads the Staff row on each call — that cost a query per prefetched link. Next's own auth guide says the proxy "should not be your only line of defense".

**The real check is per page and per action.** Every page starts with `if (!session) redirect('/login')` and every server action re-checks role and permissions. Keep doing both:

- **New public (unauthenticated) route** → whitelist it in `proxy.ts`, otherwise visitors are bounced to `/login`.
- **New authenticated page** → start it with the `auth()` + `if (!session)` guard. The proxy will not do it for you.
- **New `/api` route** → the proxy matcher excludes `/api` entirely, so it must authenticate itself (see `app/api/export/ratings/route.ts`).
- `/login` is intentionally not gated on the cookie — a stale cookie would ping-pong against the dashboard's own redirect. `app/(auth)/login/page.tsx` checks the verified session instead.

## Tailwind v4 notes

Tailwind v4 has no `tailwind.config.js`. Configuration (custom colors, fonts, spacing) is done in `app/globals.css` using the `@theme` directive. The PostCSS plugin is `@tailwindcss/postcss`.
