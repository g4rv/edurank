---
paths:
  - 'lib/disciplines/**'
  - 'lib/rating/rating-gate*.ts'
  - 'app/*/moderation/disciplines/**'
  - 'components/rating/{discipline,count-entry,gate-mark,rating-gate}*'
  - 'app/*/achievements/**'
  - 'app/*/admin/rating/**'
  - 'prisma/{discipline,import-disciplines,lecturer-gate}*.ts'
---

# Rating 5.1: «Я лектор» and assigned disciplines

- **5.1 scores nothing and is mandatory, judged at the CLOSE** (owner,
  2026-10-19). Its form opens with «Я лектор»; nothing else is drawn until it is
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
