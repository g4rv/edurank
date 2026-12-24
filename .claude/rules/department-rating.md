---
paths:
  - 'lib/department-rating/**'
  - 'app/*/department-rating/**'
  - 'components/department-rating/**'
  - 'app/api/export/department-*/**'
  - 'validations/department-report*.ts'
  - 'lib/queries/*department-{report,reports,derived}*.ts'
  - 'prisma/department-rating*.ts'
---

# Рейтинг кафедри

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
