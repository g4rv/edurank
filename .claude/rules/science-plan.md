---
paths:
  - 'lib/science/{plan,target,oversight,hours,to-plan,group-by-item,list-params,academic-year,work-types}*.ts'
  - 'app/*/science-plan/{page,loading,actions}*'
  - 'app/*/science-plans/**'
  - 'app/*/staff/**/science/**'
  - 'app/*/admin/science-plan/**'
  - 'components/science/{plan,add-plan,delete-plan,lock-plan,unlock-plan,department-plans,record-tabs,work-type}*'
  - 'lib/queries/*science-{plan,plans,template}*.ts'
  - 'prisma/science*.ts'
---

# Наукова робота: the plan, target, oversight, rating gate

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
- **Oversight is a division switch, «Перевірка науки»**
  (`Division.canOverseeScience`, D43), read by `canOverseeScience()` in
  `lib/science/oversight.ts`; ННВ has it by migration. Never match ННВ by
  `registryKey` for this again. Only ADMIN and that division see
  `/science-plans`, decline records, open other people's files and reopen a
  submitted plan (`unlockPlan`), and read one НПП's plan and records on the
  record tab `/staff/[id]/science` (owner, 2026-10-05). **A завідувач and a
  декан see no science data at all** (D44).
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
  that кафедра's tab (`?dept=`) (owner, 2026-10-28), because a сумісник's main plan may
  be saved while the other is the one missing.
- **Catalogue changes reach existing databases through a one-off script**, not
  the seed (`pnpm db:science-link-isbn` for the article link, the book ISBN and
  every type's proof rules): the seed overwrites what an admin edited, production is never seeded
  again, and a cloned template is never reseeded. Report first, `--apply` to
  write.
