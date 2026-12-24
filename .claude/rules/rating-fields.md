---
paths:
  - 'lib/rating/{evidence-fields,evidence-detail,scoring,activity-types,db-specs,profile-derived,rating-file,reused-doi}*.ts'
  - 'lib/educational-programmes/**'
  - 'components/rating/{evidence-fields,add-achievement-form,entity-entry-dialog}*'
  - 'validations/activity-evidence*.ts'
  - 'app/*/{achievements,division-data}/*.ts'
  - 'prisma/{rating,book-sheets,doi,intl}*.ts'
---

# Rating: rules of single indicators and their forms

- **A box can be required only in some state of the form** — `requiredWhen` on
  any kind: `{ field, in }` (a select's answer), `{ field, checked }` (a switch;
  the box is also hidden and dropped while it is off) or `{ field, empty }`
  (another box left empty — 3.10's «DOI or ISSN»). `schemaForFields` enforces
  it; on a checkbox it means «at least one of the group». `hide: true` on `in` /
  `empty` also hides the box while unmet and drops its value — 3.10's article
  link is not drawn once a DOI is given (owner, 2026-10-19).
- **A book is typed in друкованих аркушах, not pages** (owner, 2026-10-16). The
  page-based indicators (3.7 монографія, 2.2 видання) ask «Друкованих аркушів»
  (`sheets`, one decimal) and «Кількість співавторів». The person's share is
  `personalSheets` — sheets ÷ co-authors, rounded to 0,1 — and it is what is
  scored and what Характеристика п.3 judges. A монографія's share must reach
  `scoring.minShare` (1,5); 2.2 has no floor. A row saved before carries
  `pages` and is read as pages ÷ 24 until `pnpm db:book-sheets` converts it.
- **3.7 asks the whole book AND the person's own part** (owner, 2026-11-29): «Обсяг
  усього видання» (`sheets`) and «Мій обсяг» (`ownSheets`, never more than the whole),
  no co-authors box — a chapter in a collective monograph typed as the whole book
  failed п.3's «≥ 5 sheets». The rule's `scoring.ownShare` says so (a switch on
  `/admin/rating/[year]`); `personalSheets` reads `ownSheets` when an entry has one,
  else divides by the co-authors (closed years, typed п.3 rows). 2.2 keeps the old
  two boxes. Existing databases: `pnpm db:rating-3-7-own-sheets`, which also moves
  every open-year 3.7 entry into the two boxes (own = the old share) — otherwise an
  old entry printed the book alone, its co-authors count gone with the box.
- **3.20 takes a link AND a PDF, both optional** (owner, 2026-11-30) — the PDF is the first rating
  field that uploads, kind `file` (PDF only, 10 MB). Stored in the evidence as
  `{ fileId, fileName }`; the bytes are a `RatingFile` (sha256 UNIQUE, many-to-many
  with `Activity`, key `rating/<year>/<uuid>.pdf`). **One document is stored once**:
  `presignRatingUpload` answers «reuse» for a hash already stored and the save connects
  the entry to it; an upload that raced past is folded in (`lib/rating/rating-files.ts`).
  Refused only: one person putting the same document on two entries of one indicator
  row (`ratingFileProblem`). Upload on Save via `saveWithUploads`, checked from the
  stored bytes (`verifyUploadedObject`). **Opened by the owner, ADMIN and a moderating
  division only** (`mayOpenRatingFile`, `ratingFileUrl`); others see the name. A file
  goes with the LAST entry that holds it (`dropOrphanRatingFiles` — НПП delete, a
  Характеристика line removal, the close-year purge), its R2 object after the commit.
  The url kind's `legacy` flag (not drawn, dropped on save, still printed) stays in the
  code but no catalogue form uses it now. Existing databases: `pnpm
db:rating-3-20-file`, after the migration.
- **3.12 asks who is entering it** (owner, 2026-11-30): «Моя роль» — науковий
  керівник (консультант) or здобувач (their own defence), with a note under the box
  (`hint` on a select, drawn as the field's description). Both score the same (by the
  degree); only the SUPERVISOR feeds Характеристика п.6 (`licencePositions` with
  `when: { field: 'role', in: ['supervisor'] }`). Existing databases: `pnpm
db:rating-3-12-role` — the role of old entries by the owner's rule: whoever entered
  their OWN surname as «ПІБ здобувача» is the defender (3 of 26 on a prod copy).
- **One DOI once per person per POINT, in every year** (owner, 2026-10-27).
  `createActivity` refuses a DOI the person already holds in the same indicator
  — matched by `code` across years, case and prefix ignored. Another point may
  reuse it, co-authors each enter it, and a discarded or deleted entry frees
  it. Production had three second articles saved with the first one's DOI
  pasted in. The rating form also warns when the description or link names a
  different DOI, and offers «Підставити» when the box is empty (`doiHint`) —
  a hint, never a refusal.
- **1.6 pays every post, one row each** (owner, 2026-10-28). «Each different
  post pays its points to the sum» — two posts the положення prints under one
  option included (лабораторія + центр = 30 + 30). The sync writes one SYSTEM
  row per held post, its `post` in the evidence so rows stay paired with their
  post; a headship counts as a post. `effectiveAdminPosition` (the highest)
  is not what the rating pays.
- **2.6's and 2.4's «Освітня програма»** (owner, 2026-12-18; 2.4 on 2026-12-22): «Рівень вищої освіти» then the
  programme — typed on «Розробка» (a new curriculum may be for a new ОП), picked on
  «Оновлення» and 2.4's self-analysis from `EducationalProgramme` (`pnpm db:import-programmes`). The text field
  carries `fromProgrammes`; `withProgrammes` (`lib/educational-programmes/fields.ts`)
  expands it at runtime into a select with `filterBy: 'level'` and options carrying
  their `parent` level — every place that DRAWS or VALIDATES the form calls it (today
  the /division-data page and its actions). The answer stays the programme's NAME, so
  old typed entries print as before and must be picked again when edited. The table is
  the first piece of a coming «Освітні програми» page; until then the list changes
  through the import script.
