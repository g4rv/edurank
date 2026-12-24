---
paths:
  - 'lib/freeze/**'
  - 'app/*/admin/freeze/**'
  - 'lib/staff/profile-freeze*.ts'
  - 'validations/freeze.ts'
  - 'lib/kharakterystyka/self-entry*.ts'
---

# Заморозка: the freeze switches

**The profile is frozen for the plain НПП** (owner, 2026-11-02, the university's
request): a `USER` edits their phone and the research links (NOT the h-index, which is not drawn
beside each) and nothing else — no academic info, no «Освіта», no диплом or
certificate scans, no «Підвищення кваліфікації/Стажування» writes (reads stay).
**Editors and ADMIN are unchanged.** A switch on `/admin/freeze` («Профіль
НПП», owner, 2026-11-11) — see «Заморозка»
below. The server decides (`ownEditableFields(freeze)` in `updateOwnProfile`
and `updateStaff`, `authoriseQualifications` and `authoriseEducationWrite`,
each reading `freezeFor(session.user)`); the form only greys, from a `freeze`
prop the page resolves.
`createStaff` is not an edit and is untouched.

**Заморозка — four switches on `/admin/freeze`, no redeploy** (owner,
2026-11-11). ADMIN only. One `FreezeSettings` row
(`id = 'default'`, created by its migration, never deleted): «Характеристика»
(`kharakterystykaFrozen`), «Показники рейтингу, що входять до характеристики»
(`linkedRatingFrozen`), «Профіль НПП» (`profileFrozen`) and «Заморозити все»
(`allFrozen`) — the master is an OVERRIDE, a thing is frozen when its own
switch OR the master is on, so turning the master off brings back what the
three said. Plus a whitelist, `FreezeExemption`: one list for all four
switches, a person on it is frozen by nothing. ADMIN is never frozen and is
refused from the list. Both are audited (`FreezeSettings`, `FreezeExemption`).

- **Rules in `lib/freeze/rules.ts`, no database**: `effectiveFreeze(settings,
{ role, exempt })` → a `Freeze` `{ kharakterystyka, linkedRating, profile }`
  for ONE viewer. `profile` is for `USER` only. **Reads in
  `lib/freeze/state.ts`**: `loadFreezeSettings()` (React-cached per request),
  `isFreezeExempt(staffId)`, and `freezeFor(session.user)` — the one question
  a page or action asks, then hands the answer down. Every helper takes that
  `Freeze`, never a role: `linkedRatingProblem(freeze, licencePositions)`,
  `ownEditableFields(freeze)`, `self-entry`'s `Who.freeze`. A client form gets
  it as a prop. The ADMIN's note on a person's record (`adminFreezeNote(role,
settings, exempt)`) reads the SETTINGS and says «у списку винятків» for a
  whitelisted person.
- **What each switch closes.** The document: a non-admin cannot type, delete
  or remove a line of a Характеристика. Linked rating: a non-admin cannot add,
  delete or discard a rating entry of an indicator with `licencePositions`
  (НПП `createActivity`/`deleteActivity`, `/division-data`, `/moderation`),
  because the document is computed live from those rows; other indicators stay
  open. Profile: see «The profile is frozen for the plain НПП» above.
- **Known gap (KISS, chosen over a stored copy):** the profile-derived
  positions follow the live profile.
- Tests mock `@/lib/freeze/state` (nothing frozen); the frozen mechanics are
  tested with a `Freeze` passed in, so both states run every time.
