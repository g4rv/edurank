# Rating 3.7 own sheets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 3.7 asks the whole book's size and the person's own part; points and п.3 read the own part.

**Architecture:** A `ownShare` flag on the page-based scoring rule names `sheets` + `ownSheets`; `personalSheets` returns `ownSheets` when present, else the old division. A one-off script moves open years and the 8 accepted entries.

**Tech Stack:** TypeScript, Zod, Vitest, Prisma 7 (scripts use relative imports).

**Spec:** `docs/superpowers/specs/2026-11-29-rating-3-7-own-sheets-design.md`

## Global Constraints

- Labels: `sheets` «Обсяг усього видання (друк. арк.)», `ownSheets` «Мій обсяг (друк. арк.)»; both `min: 0.1, decimals: 1`.
- Old entries (no `ownSheets`) read exactly as before. No score moves.
- Never key runtime behaviour on `code`; the script may (one-off, like `book-sheets.ts`).

## Review Focus

- own > whole → refused on the `ownSheets` box («Мій обсяг не може бути більшим за обсяг усього видання»).
- own < 1,5 → refused on `ownSheets`, not `coAuthors`.
- An old entry with `coAuthors: 2` still scores sheets ÷ 2.
- An admin re-saving 3.7 in the builder must not get `coAuthors` back (`withScoringFields`).
- The script run twice changes nothing the second time.

---

### Task 1: engine + validation

**Files:** `lib/specs/scoring.ts`, `validations/activity-type-spec.ts`, `validations/activity-evidence.ts`, tests beside each.

**Produces:** `ScoringSpec.ownShare?: boolean`; `personalSheets(e)` prefers `ownSheets`; `scoringFieldNames({pageBased, ownShare})` = `['sheets','ownSheets', …]`; template `ownSheets`; `specProblems` → «Власний обсяг можливий лише з розрахунком за аркушами» when `ownShare` without `pageBased`, and requires a number `ownSheets`.

- [ ] Tests: `personalSheets({sheets:12.5, ownSheets:1.7})` = 1.7; `{sheets:3.3, coAuthors:2}` = 1.7; `computeScore` of a 3.7 type with ownShare = coefficient × ownSheets; schema refuses ownSheets 13 with sheets 12.5 (path ownSheets) and ownSheets 1.2 (path ownSheets, minShare message); `scoringFieldNames({kind:'MULT', pageBased:true, ownShare:true})` has no `coAuthors`.
- [ ] Run, see them fail. Implement. Run the file tests, then `pnpm test` + `pnpm type-check`.

### Task 2: catalogue + script

**Files:** `lib/rating/evidence-fields.ts` (monograph_ua/eu), `lib/rating/db-specs.ts` (`OWN_SHARE_CODES`), `prisma/rating-3-7-own-sheets.ts`, `package.json` `db:rating-3-7-own-sheets`, CLAUDE.md commands + the «book in друкованих аркушах» rule.

- [ ] Test: `catalogueType('monograph_ua')` has fields `sheets`, `ownSheets`, no `coAuthors`, scoring `ownShare: true`; `specProblems` is empty for both rows.
- [ ] Script: for every OPEN template's monograph_ua/eu — fields as the catalogue, scoring `ownShare: true`. Then the 8 ids → `{ sheets: whole, ownSheets: personalSheets(old) }`, `coAuthors` dropped; refuse to write if `computeScore` ≠ stored score. Whole: Єрічева 14.7 (≥353 p.), Блистів 20.5 (492), Борисова 21.3 (512), Каменська 12.5 (300), Кузнєцов 26.9 (645), Кузнєцова 6.1 (≥147), Литвин 12.5, Левченко 12.5. Skip an entry that already has `ownSheets`.
- [ ] Run report then `--apply` on the local prod copy; run again → nothing to do; check п.3 for the 8 on `/achievements/kharakterystyka` data.
