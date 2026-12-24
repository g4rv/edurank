---
paths:
  - 'lib/staff/newcomer*.ts'
  - 'lib/queries/**'
  - 'lib/rating/rating-gate*.ts'
---

# Новачок — стаж 0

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
