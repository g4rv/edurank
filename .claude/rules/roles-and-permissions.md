---
paths:
  - 'lib/permissions*.ts'
  - 'lib/divisions/**'
  - 'app/*/divisions/**'
  - 'components/division/**'
  - 'components/sidebar.tsx'
  - 'validations/division.ts'
  - 'lib/queries/{scope,get-editor-permissions,list-divisions}*.ts'
---

# Roles and permissions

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
  «Перегляд рейтингу» — and nothing else. See `rating-inspection.md`.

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
ADMIN or the кафедра's head (a декан lost it on 2026-09-24, see `stakes.md`).

**Layer 2 — Entity permissions (`DivisionEntityPermission` table)**
Which CRUD operations on top-level entities each division can perform. Example: ННВ can create/delete Staff, Departments, Faculties. Another division may have none of these.

Rules:

- Divisions themselves can **only** be created/deleted by `ADMIN` — never by editors (divisions control permissions; editors touching them would be privilege escalation).
- Confidential fields (e.g. ставка): only `ADMIN` can read them. `EDITOR` never sees them. `USER` sees only their own.
- All permission enforcement is **server-side** — never only in UI components.
- **All of a division's rights are edited in one place** (owner, 2026-10-12): `/divisions/[id]` — name, the switches, entity actions and field access — with one Save (`updateDivisionSettings`), ADMIN only, audited as one entry.

**Page switches (owner, 2026-11-25).** Штат, Кафедри, Факультети,
Рейтинг НПП and Графіки are opened by division, never by the EDITOR role alone,
because not every division needs the whole rating table. Each is a column on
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
