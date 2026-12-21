# Rating 2.6 group split + освітні програми — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 2.6's points are split N / M among a linked group entered from one НПП's cell, and both 2.6 lines ask «Рівень вищої освіти» + «Освітня програма» (a select over a new programme table on «Оновлення»).

**Architecture:** A column switch `ActivityType.splitsAmongGroup` and a link `Activity.groupId`; one new server action writes the whole group in one transaction; pure share maths in `lib/rating/group-split.ts`. Programmes are a table; a text field marked `fromProgrammes` is expanded at runtime into a select whose options carry their level (`parent`) and are filtered by the `level` select (`filterBy`) — the same runtime-expansion pattern as `withAssignedDisciplines`.

**Tech Stack:** Next 16 server actions, Prisma 7, Zod, React Hook Form, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-rating-2-6-group-split-design.md`

## Global Constraints

- Never key behaviour on `curriculum_*` codes — the switch and the field markers decide.
- Score per member = `multiplied(round2(base / M), multiplier)`; `score ÷ multiplier` stays the share.
- Every check of `upsertDivisionActivity` applies to every member; one failure → nothing saved, the person named.
- The evidence stores level value and programme NAME as text.
- All UI text Ukrainian; field labels: «Рівень вищої освіти», «Освітня програма», «Інші учасники групи»; switch «Бали діляться між учасниками групи».
- Level values `bachelor` / `master` / `phd`; labels «Перший (бакалаврський) рівень», «Другий (магістерський) рівень», «Третій (освітньо-науковий) рівень».

## Review Focus

- A group shrinking to one person → that entry gets the full N and `groupId` null.
- Editing a member's entry from ANOTHER member's cell → same group, nobody duplicated.
- An old «Оновлення» entry whose typed text is not in the list → the select refuses it until a programme is picked (not a crash, not a silent keep).
- Level changed after a programme was picked → the programme is cleared, and the server refuses a programme of another level.
- A double-click on Save of a new group → the second is refused as a duplicate, not a second group.

---

### Task 1: Share maths

**Files:** Create `lib/rating/group-split.ts`, `lib/rating/group-split.test.ts`

**Produces:** `groupShare(base: number, members: number): number` (round2(base/members), members ≥ 1); `memberScore(base: number, members: number, multiplier: number): number`.

- [ ] Tests: `groupShare(80, 3) === 26.67`, `groupShare(50, 1) === 50`, `groupShare(80, 4) === 20`, `memberScore(80, 3, 2) === 53.34`; run, fail; implement; pass.

### Task 2: Schema — switch, link, programmes

**Files:** `prisma/schema.prisma`, new migration, `lib/labels.ts`, `lib/rating/db-specs.ts`, `lib/rating/activity-types.ts` (def type), `prisma/catalogue.ts`, `prisma/core-export.ts`, `prisma/core-import.ts`, `prisma/core-data.ts`, `app/(dashboard)/admin/rating/actions.ts`, `app/(dashboard)/admin/rating/[year]/page.tsx`, `components/admin/activity-type-dialog.tsx`, `components/admin/new-activity-type.tsx`, `validations/rating-admin.ts`

- [ ] `ActivityType.splitsAmongGroup Boolean @default(false)`; `Activity.groupId String?` + `@@index([groupId])`; `enum ProgrammeLevel { BACHELOR MASTER PHD }`; `model EducationalProgramme { id, level, name, specialityCode String?, isActive Boolean @default(true), timestamps, @@unique([level, name]) }`.
- [ ] Migration via `pnpm db:migrate --name rating_group_split_programmes`; `pnpm db:generate`.
- [ ] Plumb `splitsAmongGroup` exactly where `entityFirstEntry` goes (grep it) — clone, save, dialog switch, export/import, labels.
- [ ] `pnpm type-check` and the existing admin rating tests pass.

### Task 3: Field kinds — `fromProgrammes`, `filterBy`, option `parent`

**Files:** `lib/rating/evidence-fields.ts`, `validations/activity-type-spec.ts`, `validations/activity-evidence.ts` (+ test), `components/rating/evidence-fields.tsx`, create `lib/educational-programmes/levels.ts`, `lib/educational-programmes/fields.ts` (+ test)

**Produces:** `PROGRAMME_LEVELS` (value ↔ enum ↔ label); `levelSelect(): EvidenceField`; `withProgrammes(fields, programmes: {level: ProgrammeLevel; name: string}[]): EvidenceField[]` — a `text` field with `fromProgrammes: true` becomes `select` with `filterBy: 'level'`, options `{ value: name, label: name, parent: <level value> }`; without the marker the fields come back unchanged.

- [ ] Tests (`schemaForFields`): with a `filterBy` select, `{ level: 'master', specialty: 'Психологія' }` passes; `{ level: 'bachelor', specialty: 'ОНП Психологія' }` fails on `specialty`; a value in no option fails. `withProgrammes` test: marker expanded, unmarked untouched, duplicate names across levels kept as separate options.
- [ ] Spec schema accepts `fromProgrammes` on text, `filterBy` on select, `parent` on an option.
- [ ] Renderer: a select with `filterBy` draws a `Combobox` of the options whose `parent` equals the watched value, disabled until it is set, and clears its value when the parent changes to one that does not hold it.

### Task 4: The programme list and its import

**Files:** create `lib/educational-programmes/programmes-2026-2027.json`, `prisma/import-programmes.ts`, `package.json` script `db:import-programmes`; `lib/queries/list-educational-programmes.ts`

- [ ] JSON: 79 rows (the docx holds 79, not 80) `{ level, name, specialityCode }` from the owner's docx, with the three fixes (stray «, «В5» → «B5», «ОНП Психологія» kept).
- [ ] Script: report counts (new / unchanged / updated code) by default; `--apply` upserts on (level, name); never deletes.
- [ ] `listActiveProgrammes(): Promise<{ level; name }[]>` ordered by level, name.

### Task 5: The group action and the delete re-split

**Files:** `app/(dashboard)/division-data/actions.ts` (+ `actions.test.ts`)

**Consumes:** Task 1, Task 3 `withProgrammes`, Task 4 `listActiveProgrammes`.
**Produces:** `saveGroupActivity(staffId: string, activityTypeId: string, evidence: unknown, memberIds: string[], activityId?: string): Promise<{ error: string } | { success: true; score: number; members: number }>`.

- [ ] Tests (mocked db like the existing ones): 3 people new → 3 creates at 26.67, one shared `groupId`; edit with one member removed → the removed one deleted, two updated to 40; members [] on a group → the one left gets 80 and `groupId: null`; an archived member → `{ error }` naming them, no write; a type without the switch → refused; `upsertDivisionActivity` / `batchUpsertDivisionActivity` on a switched type → refused; `clearDivisionActivity` of a member of 3 → remaining two updated to 40.
- [ ] Implement; the specs of a switched type are expanded with `withProgrammes` before `schemaForFields` in `saveGroupActivity`.

### Task 6: The cell form

**Files:** `components/rating/division-entry-grid.tsx`, `app/(dashboard)/division-data/page.tsx`, `lib/queries/list-division-data.ts`

- [ ] Page: fields of a switched type expanded with `withProgrammes(listActiveProgrammes())`; `EntryGridType.splitsAmongGroup`; `EntryGridCell.groupId`; a `groups: Record<groupId, staffId[]>` prop built from the entries.
- [ ] `CellForm` on a switched type: «Інші учасники групи» rows of `Combobox` (the entity dialog's pattern), prefilled from the group minus the cell's person, «Додати учасника»; Save calls `saveGroupActivity`; toast «Збережено: N балів кожному (M осіб)».
- [ ] `EntryList` shows «Група: M осіб» under a grouped entry; the bin's toast says the rest were re-split.

### Task 7: Rollout script, catalogue, docs

**Files:** create `prisma/rating-2-6-group.ts`, `package.json` script `db:rating-2-6-group`; `lib/rating/activity-types.ts`, `lib/rating/evidence-fields.ts` (2.6 fields), `docs/rating-2026-catalogue.md`, `CLAUDE.md`

- [ ] Catalogue: both 2.6 → `splitsAmongGroup: true`, `entityFirstEntry` off; fields `[levelSelect(), text('specialty', 'Освітня програма')]`, and on `curriculum_update` the text carries `fromProgrammes: true`.
- [ ] Script (pattern of `prisma/rating-1-7-2-6.ts`): every OPEN template, both 2.6 rows by `code` (a one-off migration, the allowed place for codes): set the switch, turn the entity flag off, write the new fields. Report first; `--apply` in one transaction; audited.
- [ ] `pnpm test`, `pnpm type-check`, `pnpm lint` all pass. Report then `--apply` on the local DB; check «Дані відділу» in the browser.
