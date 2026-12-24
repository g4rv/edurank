---
paths:
  - 'lib/stake/**'
  - 'lib/{students,specialities}/**'
  - 'app/*/{stakes,my-department}/**'
  - 'app/*/admin/{stakes,students}/**'
  - 'app/*/achievements/students/**'
  - 'components/stake/**'
  - 'validations/{stake,student-claim,admitted-student}*.ts'
  - 'lib/queries/{get-stake,list-stake,list-student-claims}*.ts'
---

# Розподіл ставок

Full specification: `docs/stake-distribution.md`. It is long, so find the heading and read
only the sections your change touches:

| Changing                            | Sections                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| the formula, `Кст`, student bonuses | «The formula» down to «No hand-override of a student's value»                                 |
| student claims, recruiters          | «How a recruited student gets into the system», «A recruiter may recruit…», «…approval queue» |
| `Кнпп`                              | «Кнпп comes from the Характеристика data»                                                     |
| who does what                       | «Process and who does what»                                                                   |
| Мін/Макс, the floor                 | «Per-person caps», «Nobody gets zero…»                                                        |
| the 0,05 ladder, rounding           | «Rounding…», «Precision»                                                                      |

Two people, two screens. ADMIN/проректор allocates pools across all 31 кафедри on
`/stakes`; the завідувач spreads one pool among their own people on `/stakes/[id]`,
which is додаток 2 on screen. **A декан sees neither** (owner, 2026-09-24): both pages gate on `headOf`, and
«Мій факультет» (`/my-faculty`) shows no fund. It DOES show the saved ставки
(owner, 2026-10-02): a total per кафедра on «Кафедри» and
the Ставка column on each кафедра's page — read-only, the head's own split.

Three facts shape every model, and all three are easy to lose:

1. **Every ставка is an INTEGER HUNDREDTHS.** Never a float, in the database or in
   any sum. The old system used floats and produced negative «нерозподілено» — a
   кафедра that had overspent according to a subtraction and had not according to
   the people in it. See `lib/stake/units.ts`.
2. **`Кст` bounds the first term only.** The pool is spread by rating; recruitment
   bonuses are a second phase, months later, handed out by hand. `bonusPoolHundredths`
   is a separate column and **the formula must never read it**.
3. **There is no approval step** (decided 2026-08-10). ADMIN sets the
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
  tested together in `lib/stake/settle.ts`. The server checks the bounds, the ladder
  and «тільки збільшити» (since 2026-08-19); a lowered Макс wins over the last.
- **Overspending is allowed and shown, never refused.** The university's own sheet
  does the same. Refusing it deadlocked the grid, because ladder rounding can put the
  formula's own proposal above `Кст`.
- **A year is never taken from client input.** Every ставка mutation compares the
  submitted year against `activeYear()` and refuses a mismatch (`closedYearProblem`).
- **A student claim is the app's first and only approval queue**, deliberately: a
  rating entry affects its own author, but a claim takes a bonus from a colleague who
  may have recruited the same person. Duplicates are shown as evidence — there is no
  automatic winner and no «assign to».
- **Only ADMIN confirms or rejects a claim** (2026-08-25). A confirmed claim pays a bonus out of a fund the завідувач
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
- **A ставка is kept when somebody's «Основне» is flipped** (owner, 2026-10-08),
  so the head's decision is never lost silently. Only a
  кафедра the person has LEFT stops paying them; on one whose kind changed the
  stale explicit bounds go and exactly enough of a new Макс is written to cover
  the kept rate (never lower, never more than it needs). It is audited as
  `raisedLimits`.
- **On the staff form ADMIN may type any ставка — the Макс moves up to meet
  it** (owner, 2026-10-08). The grid on `/stakes/[id]` refuses one above Макс, for
  ADMIN too. On the form `seedAllocations`
  throws `LimitRaiseNeeded`, the whole save rolls back, and the form
  asks «Підвищити максимум ставки?». Only a re-send with `confirmRaise` raises
  anything — the server decides, the popup is not the guard. The floor is still
  refused and nothing ever lowers a Макс.
- **`Staff.employmentRate` is the SUM across every кафедра that pays somebody.**
  `saveDistribution` writes it, adding what the other кафедри already allocated this
  year. Writing only this кафедра's share meant the second head to save overwrote
  the first. `headcount` counts сумісники so `Кст ≥ 0,1 × N` covers them; `Кнпп`
  never does.
