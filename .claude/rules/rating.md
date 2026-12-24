---
paths:
  - 'lib/rating/**'
  - 'app/*/{achievements,rating,division-data}/**'
  - 'app/*/moderation/*'
  - 'app/*/admin/rating/**'
  - 'components/rating/**'
  - 'validations/{activity-evidence,rating-admin}*.ts'
  - 'lib/queries/{list-ratings,list-activities,list-npp-activities,list-division-data,get-rating}*.ts'
---

# Rating: entries, years, moderation

This note is enough for most changes. Two long documents stand behind it; search them, never
read them whole:

- `docs/rating-2026-catalogue.md` — what the 2026 sheet says about one indicator. Search for its
  number or `Код`, and read the «Changed» notes at the top, because numbers moved after 3.10.
  The code and the database win over it.
- `docs/phase-2-plan.md` — history: why the rating was built this way. Only when a reason is
  missing here.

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
- **A `ratingYear` date is judged against the TEMPLATE's year**, never today's
  (3.11's «Дата публікації»): a 2026 rating still open in January 2027 takes
  2026 publications. Pass `ratingYear` to `schemaForFields`; without it the
  calendar year stands in.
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
