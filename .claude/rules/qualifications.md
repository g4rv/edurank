---
paths:
  - 'lib/qualifications/**'
  - 'app/*/qualifications/**'
  - 'app/*/{profile,staff}/**/qualifications/**'
  - 'app/api/export/qualifications/**'
  - 'components/qualifications/**'
  - 'validations/qualification*.ts'
  - 'lib/queries/*qualifications.ts'
---

# Підвищення кваліфікації / Стажування

A plain record list on an НПП's profile: courses and internships, each with the
document that proves it. Tab «Підвищення кваліфікації/Стажування» at
`/profile/qualifications` (your own) and `/staff/[id]/qualifications`; table
`Qualification`; actions in `app/(dashboard)/qualifications/`.

- **It feeds nothing** — not the rating, not the ставки, not the Характеристика.
  No year gate and no `NPP_RATING_OPEN` freeze: it is not rating data.
- **Who may do what** (`qualificationAccessFor`, `lib/qualifications/access.ts`;
  every action asks it through `authoriseQualifications`, the tab flag is not a
  permission): the НПП reads and writes their own; ADMIN reads and writes
  anybody's; an EDITOR whose division carries **`canViewQualifications`**
  («Перегляд підвищення кваліфікації», a switch like `canOverseeScience`, set on
  `/divisions/[id]`) **reads only**, files included. **A завідувач and a декан read
  their own people's records, files of the qualifications included, and write nothing**
  (owner, 2026-11-06): `overseesStaff` (`lib/queries/scope.ts`) — head of a кафедра the
  person works on, additional ones too, or декан of its факультет. They get no
  Excel (`canViewAnyQualifications` stays ADMIN and the division), and the
  diploma and certificate scans stay closed to them: `authoriseQualifications`
  lets an overseer through only when the qualification file action passes
  `allowOverseer`. For anybody else the staff route is `notFound`. **Only an НПП has records** —
  every action refuses an administrative owner, ADMIN included.
- **Серія and номер are both optional, and there is an optional «Посилання»**
  (`url`, owner, 2026-10-14) — some certificates carry no number at all. The link
  is **http(s) only** (`validations/web-link.ts`, the one rule the language
  certificates share), because it is drawn as a clickable link. A document with
  neither серія nor номер prints no «№» (`documentNumber` returns `null`); the
  Excel has a «Посилання» column, last.
- **Four kinds of document** (owner, 2026-11-06 added the fourth): довідка,
  сертифікат, **свідоцтво** (`COMPLETION_CERTIFICATE`, migration
  `20261106160000`), диплом — `QualificationDocumentType`, labels in
  `lib/qualifications/options.ts`. Only a диплом changes the topic box's label.
- **The topic box is one column.** Its label is «Тема стажування», or
  «Спеціальність» when the document is a диплом; the Підвищення кваліфікації /
  Стажування toggle is `kind` and changes no field.
- **The date on the document is limited to the last five CALENDAR years**
  (owner, 2026-10-14) — in 2026 nothing before
  01.01.2022, up to today; it moves on 1 січня, Kyiv time. It follows the
  calendar, **not the rating year or the навчальний рік** — these
  records are independent of the rating. `qualificationMinDate()`
  (`lib/qualifications/window.ts`) limits the date picker and the Save button;
  the schema refuses it again on the server. An existing record older than the
  window may be corrected while keeping its own date (`keepDate`), and is still
  listed.
- **Credits are INTEGER HUNDREDTHS** (`creditsHundredths`, 1,5 → 150); the
  schema (`validations/qualification.ts`) keeps `credits` as a number up to two
  decimals and the action converts. Required, ≥ 0.
- **Hours are never typed or stored: 1 кредит = 30 годин**
  (`hoursFromCredits`, `lib/qualifications/format.ts`). The form shows them
  under the credits as the person types; the list and the Excel compute them.
  There is no `hours` column — a second number would only
  have a way to disagree with the first.
- **The scan is optional and one per record**, stored as columns on the row. It
  uploads straight to R2 before the save (same flow and checks as science
  evidence, through `EvidenceFileField` with its own `FileUploader`), under
  `qualifications/<staffId>/<uuid>.<ext>`; `isQualificationKeyOf` stops anyone
  attaching a key from another person's folder. **Its SHA-256 is NOT unique**
  (unlike science's D28): nothing here is claimed hours, and a person may attach
  their own scan again. Deleting a record or replacing its file deletes the
  object; deleting a _person_ does not (the known R2 gap).
- **Excel export** (`GET /api/export/qualifications`, one sheet, **a row per
  PERSON with at most four columns**, owner 2026-11-03): every record is a block
  of lines in the last cell, newest first (`qualificationText`). The columns
  before it say only what the list was not already narrowed to — no filter:
  ПІБ | Факультет | Кафедра; a факультет filter: ПІБ | Кафедра; a кафедра
  filter: ПІБ alone. The cost, accepted: the sheet cannot be sorted or summed
  by date or credits. People with no records have no row. Filterable:
  `?staffId=` for one НПП — the «Вивантажити Excel» button on
  their tab — or the same query string `/staff` is on for the whole list — the
  «Вивантажити кваліфікації» button beside «Вивантажити штат» (ADMIN only). For ADMIN and a division with
  `canViewQualifications` — **not the НПП themself**; the route refuses them
  as the button hides from them.
- Audited as entity `Qualification`; its field labels are
  `ENTITY_FIELD_LABELS.Qualification`.
