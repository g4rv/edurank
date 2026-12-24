---
paths:
  - 'lib/science/{evidence-rule,execution-month,group-by-month,academic-year,field-order,file,attempt,r2,work-types}*.ts'
  - 'lib/aspirants/**'
  - 'app/*/science-plan/{record-actions,file-actions}*.ts'
  - 'app/*/admin/science-plan/**'
  - 'components/science/{add-record,edit-record,attach-file,replace-file,delete-file,evidence-file,file-view,scan-field,execution-period,dialog-problem}*'
  - 'components/science/admin/**'
  - 'lib/queries/list-my-aspirants*.ts'
  - 'validations/science-work-type*.ts'
---

# Наукова робота: proof and the record form

Who shares a work's hours, and declines, are in `science-records.md`. How a file
travels is in `file-uploads.md`.

## Link and file

- **Two separate rules per вид роботи** (D47): `ScienceWorkType.linkRule` /
  `fileRule`, each REQUIRED / OPTIONAL / NONE, set by ADMIN. When neither is
  REQUIRED, one of the two must still be given (D27). A proof on a NONE side is
  refused. **Both NONE = no proof needed** (D53, owner, 2026-09-24): only п.12
  «Керівництво аспірантами», recorded by the аспірант's ПІБ.
- **Five types are link REQUIRED, file NONE** (owner, 2026-09-30, from the наказ's
  «Форма звітності»): the дисертація, both п.3 books and the two п.10 editorial types.
- **The стаття is link OR DOI, at least one** (owner, 2026-10-02): link OPTIONAL,
  file NONE, a filled DOI is a proof (`doiProof`, `lib/science/evidence-rule.ts`).
  The link box REFUSES a DOI (`linkProblem`), because one DOI in two boxes keyed as
  two works.
- The link lives on the WORK, one for all co-authors.
- **A file is proved from the STORED bytes**, re-sniffed and re-hashed, never from the
  browser's claim. Its SHA-256 is **UNIQUE university-wide** (D28): one document backs
  one work.
- **Except a shared file** (owner, 2026-11-13): types with `ScienceWorkType.sharedFile`
  (the two conference types) connect to the ONE stored file, because the programme
  names every presenter and there is no certificate. `ScienceRecordFile` ↔
  `ScienceWork` is many-to-many. `presignUpload` answers `reuse` before any bytes
  move; saves take `{ existingFileId }` or `{ objectKey }` (`resolveIncomingFile`).
  `fileShareProblem` (`lib/science/file-share.ts`) checks: the вид shares files, the
  file belongs only to shared види, and this person does not hold it already on a work
  of the same вид. The flag has no admin switch: `pnpm db:science-shared-file`.
- **A file and its R2 object go only when NO work holds it** (`dropOrphanFiles`).
  Delete and replace name the work, because a shared file has several.
- **A file is changed by whoever entered the work or uploaded it.** A record's only
  proof is swapped with `replaceFile`; `deleteFile` refuses it and names «Замінити».

## Dates

- **A record PROVES the work; it does not track when it was done** (D50, owner,
  2026-09-24). The execution month is **hidden, not removed**: `SHOW_EXECUTION_PERIOD`
  in `lib/science/execution-month.ts` is `false`, and `saveRecord` stamps the month of
  saving into the NOT NULL `executedMonth`. Flipping it brings the month back
  everywhere. Month maths only through that file, which reads Kyiv time.
- **The стаття's «Опубліковано/Проіндексовано» refuses old publications** (D51, window
  of 2026-10-30): `publishedOn`, `rule: 'currentYear'`, runs from 1 January of the
  FIRST calendar year of the record's навчальний рік to today (Kyiv). For 2026/2027
  that is 1 January 2026, so an autumn-2026 article can be entered in spring 2027
  (`academicYearBounds`; the рік is the template's, never the client's). A saved value
  is not re-judged on edit. It is never an identity field, or a typed date could make
  one article look like two.

## The form

- **Order: name → kind → link → details → co-authors** (owner, 2026-09-30).
  `splitAtLink` (`lib/science/field-order.ts`) puts the link after the first choice
  field, or after the title when there is none, and after a book's ISBN; the file box
  follows it.
- **The ISBN is required only for a монографія / підручник and a перевидання, never for
  a посібник** (owner, 2026-09-30), through `requiredWhen` with `in: ['monograph']`.
- **Sheets have ONE decimal at most** (owner, 2026-10-16): `decimals: 1` on the three
  «Кількість друкованих аркушів» fields. The box refuses a second digit while typing
  (`limitDecimals`) and always shows a comma (`decimalText`); `schemaForFields` refuses
  it again; a saved value is not re-judged. The minimum is 0,5 for a монографія and 1
  for перевидання and рецензування (owner, 2026-10-19). The rating's 3.7 and п.3 keep
  their own 1,5: the two systems measure apart.
- **An аспірант is to be CHOSEN, not typed** (owner, 2026-10-07): `pickFrom:
'aspirants'` draws a select of those the НПП supervises (`listMyAspirants`), and
  `pickedPersonProblem` refuses anyone else's. **Built but switched OFF** until the list
  is complete; `pnpm db:import-aspirants --pick` turns it on. The answer is the three
  name fields either way, so typed records stay valid.
- **A failed save must never destroy a form.** Every science dialog runs its action
  through `attempt()` (`lib/science/attempt.ts`), because a rejected request would reach
  the page's error boundary and take everything typed with it.
- Field order, decimals and proof rules are catalogue JSON. They reach existing
  databases by `pnpm db:science-link-isbn` and `pnpm db:science-sheets-decimals`, not
  the seed.
