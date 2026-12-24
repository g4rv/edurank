---
paths:
  - 'lib/rating/inspection*.ts'
  - 'lib/queries/get-section-inspection.ts'
  - 'app/*/rating-inspection/**'
  - 'components/rating-inspection/**'
  - 'components/staff/rating-inspect-dialog.tsx'
---

# Перегляд рейтингу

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
