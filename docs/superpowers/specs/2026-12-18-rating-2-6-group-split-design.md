# Rating 2.6 — points split among a development group

Owner request, 2026-12-18.

## Why

Rating 2.6 («Розробка та оформлення нового навчального плану», 80;
«Оновлення навчального плану», 50) pays the same points to everyone entered for
a curriculum, whether one person made it or a group of three. That is unfair, and
the положення itself prices it «балів / група розробників»: the points belong to
the group. Goal: a group of M НПП each gets N / M; a person who worked alone
keeps N.

## Goals

- The Навчальний відділ editor enters a curriculum on ONE НПП's 2.6 cell on
  «Дані відділу», names the other group members there, and Save gives every
  member the same record worth N / M.
- The members stay LINKED: any later change keeps the group adding up to N.
- «Спеціальність» on 2.6 becomes «Освітня програма»: on «Оновлення» two
  selects — «Рівень вищої освіти», then the programme of that level — over the
  university's list; on «Розробка» a text box, because a new curriculum may be
  for an ОП that does not exist yet (owner, 2026-12-18).
- The list is its own table, the first piece of the later «Освітні програми»
  feature (owner: «own table»).
- Built as a per-indicator switch, so 2.4 can be switched on later from the admin
  page with no code (2.4 waits for a decision by the people responsible for it).

## Non-goals

- **2.4 is not switched on.** It keeps paying full points per person until the owner says otherwise.
- **No page for the programme list yet.** The «Освітні програми» page comes
  later; until then the list changes through its import script (once a year).
- No change for the НПП's own submissions: 2.6 is `DIVISION_MANAGED`, and the
  split is offered on the division path only.
- No re-scoring of 2.6 entries already saved: each is a group of one until an
  editor opens it and adds members.

## Anti-goals

- A group whose shares silently stop adding up to N (why approach A was dropped).
- Keying anything on `curriculum_development` / `curriculum_update` — the
  switch is a column, like `entityFirstEntry` and `requiresVerification`.
- A half-saved group: if any member fails a check, nothing is written.

## Approaches considered

- **Programme list inside the indicator** (a level select plus three hidden
  per-level selects, possible with today's `requiredWhen … hide`): editable on
  the admin page at once, but a copy per indicator per year that the coming
  «Освітні програми» page would have to move out. Rejected for its own table.
- **A. Copy and forget.** On Save, one independent entry per member at N / M.
  Simplest, no schema change, but a later removal, addition or correction leaves
  the others at the old share; the editor fixes each by hand. Rejected by the
  owner: «make it linked».
- **B. Linked group (chosen).** The copies share a group id. Editing any member's
  entry edits all of them; adding, removing, deleting or discarding a member
  re-splits the rest.
- **The existing group dialog (`EntityEntryDialog`)** already fans one record out to
  several people, but gives each the full points and keeps no link. The owner
  asked for the group to be named from the person-by-person editor instead, and
  the dialog is turned off for the two 2.6 lines.

## Design

### Data

- `ActivityType.splitsAmongGroup Boolean @default(false)`: «Бали діляться між
  учасниками групи». A switch in the indicator dialog on `/admin/rating/[year]`,
  copied by `cloneTemplate`, label in `FIELD_LABELS`. Offered on
  `DIVISION_MANAGED` indicators only (my call: the НПП path has no group
  editor).
- `Activity.groupId String?`, indexed. A group = every non-`REMOVED` activity
  with that `groupId`. `null` = a group of one (every entry saved before this).
- **M** = the number of live members. Only НПП in the system count; there is no
  «outside participants» number (my call; the owner did not answer, and it can
  be added later).

### Score

- Each member's score = round₂(base ÷ M) × multiplier, where base is what
  `computeScore` gives today. 80 / 3 = 26.67 each; the total may be off by 0.01,
  accepted. ADMIN's `multiplier` stays on the entry it was set on, and
  `score ÷ multiplier` must still be the base share (`lib/rating/multiplier.ts`).
- Re-splitting recomputes every member's score and their `RatingEntry`
  (`recomputeRatingEntries`, one call for the batch), audited per changed entry.

### Entering and editing (`/division-data`, the cell dialog)

- On an indicator with the switch on, `CellForm` gets «Інші учасники групи»: a
  name search over the grid's НПП (on the roster, `isNpp`, not archived, not an
  external part-timer), excluding the cell's own person. Editing an entry that
  has a group shows the current members.
- Save (one transaction, all or nothing):
  - same evidence written to every member;
  - members added → new entries in the group;
  - members removed → their entries in this group are deleted;
  - everyone re-split.
- Every per-member check of `upsertDivisionActivity` applies to EVERY member:
  open year, section lock, freeze (`linkedRatingProblem`), division rights,
  `maxPerYear`, archived, external part-timer. The first failure refuses the
  whole save with that person's name.
- A member ADDED to the group who already holds an identical entry (same
  summary) of this line is refused by name — the same duplicate rule the cell
  applies today; the editor deletes the old one first. (Found while planning:
  leaving it would pay the person twice.)
- `upsertDivisionActivity` and `batchUpsertDivisionActivity` refuse an
  indicator with the switch on, so no path writes a group member around the
  split.

### Other paths that change a group

- **Delete** (`clearDivisionActivity`) of one member's entry → the rest re-split
  (base recomputed from the stored evidence with `computeScore`).
- **Discard / restore** on /moderation do not apply: `removeActivity` refuses any
  entry not submitted by the НПП, so a division entry is never discarded.
- **Multiplier** (`setActivityMultiplier`) touches one entry only.
- Known, not handled: deleting a PERSON (`deleteStaff`, ADMIN, archive only)
  cascades their entry without re-splitting the rest.
- **Closed years** are snapshots and never re-split; reopening a year allows it
  again like any other edit.

### The programme list (`EducationalProgramme`)

- A table: `level` (enum — `BACHELOR` «Перший (бакалаврський) рівень»,
  `MASTER` «Другий (магістерський) рівень», `PHD` «Третій
  (освітньо-науковий) рівень»), `name`, `specialityCode` (e.g. «A4»),
  `isActive`, timestamps; unique on (level, name). Never deleted — a programme
  dropped from a later list is made inactive and leaves the select.
- Source: «Освітні програми УГСП 2026-2027 н.р..docx» (from the owner, 79
  programmes: 36 / 32 / 11 — rechecked against the docx 2026-12-21), transcribed once into a committed JSON
  (`lib/educational-programmes/programmes-2026-2027.json`). Three fixes on the
  way in (owner: «fix»): drop the stray «« before «Середня освіта (Математика)»
  (магістр); «В5» with a Cyrillic В → Latin «B5»; «ОНП Психологія» stays a
  programme of its own beside «Психологія» (магістр).
- `pnpm db:import-programmes` loads it — report first, `--apply`; upserts on
  (level, name), never deletes. This is how production gets it.
- Linking `specialityCode` to the `Speciality` table is left to the builder
  (only if every code matches; not needed for 2.6).

### The 2.6 fields

- **«Розробка» (`curriculum_development`)**: «Рівень вищої освіти» (the same
  select of three levels, owner 2026-12-18) and a text box «Освітня програма».
  The text field keeps its name `specialty`, so saved entries keep their text;
  an old entry has no level, and editing one asks for it.
- **«Оновлення» (`curriculum_update`)**: «Рівень вищої освіти» (a select of the
  three levels), then «Освітня програма» — a select over the ACTIVE programmes
  of that level, empty until a level is picked, with type-to-filter (32–37
  options). This needs a select whose options come from the table, like
  `pickFrom: 'aspirants'` (owner's earlier pattern): the server refuses a
  programme that is not in the table, not active or not of the chosen level.
- **The evidence stores the level and the programme's NAME as text** (plus its
  id), so every summary, export and closed-year snapshot prints without reading
  the table, and a later rename does not rewrite history.
- **Old «Оновлення» entries** keep their typed `specialty` text and still print
  it. Editing one asks for the two selects. The builder decides how the old
  text is kept printable (a hidden legacy field, like the url kind's `legacy`).

### Rollout — one-off script `pnpm db:rating-2-6-group`

Report first, `--apply` to write, every OPEN year (like `db:rating-1-7-2-6`),
AFTER `migrate deploy` and `db:import-programmes`:

- turn `splitsAmongGroup` on for both 2.6 lines;
- «Розробка»: the level select added, `specialty` relabelled «Освітня програма»;
- «Оновлення»: the two selects in place of the text box (old text kept for
  printing, as above);
- turn `entityFirstEntry` off for both 2.6 lines.

The catalogue (`activity-types.ts`, `evidence-fields.ts`,
`docs/rating-2026-catalogue.md`) gets the same changes for future seeds.
No entry or score moves.

### Docs

A bullet under «Rules that are easy to get wrong» in CLAUDE.md, and the script in
the command list.

## Left to the builder

- Name of the server action(s): extend `upsertDivisionActivity` with a
  `members` argument, or add one action. Either way, one transaction.
- Where the re-split helper lives (`lib/rating/group-split.ts` suggested) and its
  tests: rounding, add / remove / delete / discard / restore, all-or-nothing on
  a failing member, multiplier kept.
- Whether the НПП's own rating page names the group («спільно з …»); not required.
