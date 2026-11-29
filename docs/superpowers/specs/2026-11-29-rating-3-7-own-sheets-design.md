# Rating 3.7 — whole book and own part (owner, 2026-11-29)

## Why

3.7 asks one «Друкованих аркушів» box and «Кількість співавторів». A person with a
chapter in a collective monograph types only their own part (1,7) with 1 co-author,
so Характеристика п.3 («the book ≥ 5 sheets, ≥ 1,5 per author») reads the chapter as
the whole book and fails. 19 of 30 2026 entries failed; 8 of them are valid chapters.

## Decided

- 3.7 only (both rows). 2.2 had no п.3 failure.
- Two boxes: «Обсяг усього видання (друк. арк.)» (`sheets`) and «Мій обсяг (друк.
  арк.)» (`ownSheets`, ≤ the whole). «Кількість співавторів» goes.
- Points = coefficient × own part. The 1,5 floor stays, on the own part.
- п.3 = whole ≥ 5 AND own ≥ 1,5 — the same `bookSheets` / `personalSheets`.
- Old entries: moved into the two boxes, own = their old share (sheets ÷ co-authors),
  so screens print both numbers. Nothing is re-scored; п.3 unchanged (checked: 24 people).
- 8 accepted entries (Єрічева, Блистів, Борисова, Каменська, Кузнєцов «Innovations…»,
  Кузнєцова «Modern aspects…», Литвин, Левченко) get the whole book's size; their own
  part is what they typed, so the score does not move. The other 11 stay as they are.

## Approaches

1. **A scoring flag `ownShare`** on a page-based rule (chosen): the rule names its
   fields (`sheets`, `ownSheets`), so the admin builder keeps them and never adds
   `coAuthors` back. Data-driven, like `minShare`.
2. Only change the 3.7 form JSON: the builder's `withScoringFields` would re-add
   `coAuthors` on the next admin save. Rejected.
3. Ask co-authors and divide: the people cannot count their share — the problem.

## How

- `ScoringSpec.ownShare?: true` (pageBased only); `scoringFieldNames` → `sheets`,
  `ownSheets`. `specProblems` requires `ownSheets` and pageBased.
- `personalSheets(e)` = `ownSheets` when given, else the old division.
- The save refuses own > whole and own < `minShare` (on the `ownSheets` box).
- Catalogue (`lib/rating/evidence-fields.ts`, `db-specs.ts`) for new years.
- `pnpm db:rating-3-7-own-sheets`: every open year's 3.7 form and rule, then the 8
  entries. Report first, `--apply`. Checks each score is unchanged.
