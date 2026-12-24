---
paths:
  - 'lib/language-certificates/**'
  - 'lib/staff/language-certificates*.ts'
  - 'app/*/language-certificates/**'
  - 'components/staff/certificate-*'
  - 'validations/{language-certificate,web-link}*.ts'
  - 'lib/queries/get-language-certificates.ts'
---

# Мовні сертифікати in «Освіта»

Two optional documents in an НПП's «Освіта» card: the English certificate (not
below B2) and the державний сертифікат про володіння українською мовою. Table
`LanguageCertificate`, **one row per person and kind** (`@@unique([staffId, kind])`).
Information only — they feed nothing.

- **They are NOT Staff columns, and not a tab.** They are fields of the Education
  card, saved with the ordinary profile Save through BOTH `updateStaff` (ADMIN,
  granted editors) and `updateOwnProfile` (the НПП). Both call
  `takeCertificates` to lift them out of `updateData` BEFORE `tx.staff.update`, then
  `prepareCertificates` (scans verified before the transaction) and
  `applyCertificates` (rows written inside it) — `lib/staff/language-certificates.ts`.
  **A certificate key left in `updateData` would be written to a Staff column that
  does not exist.** `createStaff` drops them: a scan lives under the person's own
  id, so the create dialog does not draw them (the card gets `certificates` only
  for an existing person).
- **Fields.** Both have an optional **Посилання** (`url`, http(s) only — never
  another scheme, it is drawn as a link). **Номер stays mandatory** (owner,
  2026-10-14: made optional and taken back the same day — only the
  qualifications' number is optional). English: Серія (optional), Номер,
  **Рівень (B2, C1 or C2 — B2, the baseline, is the default)**, Ким виданий,
  Дата видачі. Ukrainian: Серія (optional), Номер, Рівень володіння (**free text**, as the certificate words it,
  required), Дата видачі, and the
  commission's decision as **number + date, both or neither** — one general label
  «Рішення Національної комісії зі стандартів державної мови» over two inputs.
  Each has one optional scan. The English default lives in the popup's DRAFT only:
  the form row stays empty until «Додати», so the default alone never makes a
  certificate «entered». The English level is nullable in the schema (a certificate
  saved before it existed still saves); the popup always sets one.
- **Optional as a whole, strict once begun** (`validations/language-certificate.ts`):
  an empty block stores nothing (and deletes a stored one); the moment anything —
  a scan or a link included — is entered, номер, дата and the kind's own third
  field (рівень / ким виданий) are required. **A schema here must accept its own OUTPUT**: the form passes the
  server what the resolver produced, and an empty block's output is `null`, which
  the action parses again. Refusing it made every save answer «Невірні дані».
- **Who writes** (`authoriseCertificateWrite`, for the upload; the save applies the
  same through the field filters): the НПП their own, ADMIN anybody's, an EDITOR only
  with STAFF UPDATE **and** the grant for that very certificate — `englishCertificate`
  / `ukrainianCertificate` are fields in the division settings' «Освіта» group
  (`ACADEMIC_EDITABLE_FIELDS`). Only an НПП has them.
- **Who opens a scan**: the owner, ADMIN and a division with `canViewQualifications`
  — exactly `authoriseQualifications(…, 'read')`, one rule for both kinds of scan.
  The TEXT is read like the rest of «Освіта»; heads and деканs see it, not the file.
- **Scans**: the qualifications' flow (`ScanField` over `EvidenceFileField`, key
  `language-certificates/<staffId>/<uuid>.<ext>`, SHA-256 not unique). A failed
  save leaves the staged scan alone — the form still holds its key, so the retry
  finds it; a replaced or removed scan's object is deleted AFTER the commit.
  The popup's «Додати» / «Готово» is disabled while a chosen file uploads, so a key
  R2 has not finished writing never reaches the form; a scan staged in a popup visit
  and then abandoned (Скасувати, Esc, ×) is discarded by the slot
  (`visitScan` in `components/staff/certificate-fields.tsx`).
- **UI is a button → card → popup, like the diplomas** (owner, 2026-10-14: «not
  overpopulated for the default user»): the diploma cards, then the certificate
  cards, then **every «Додати …» button at the bottom of «Освіта»** (owner,
  2026-10-14: «Додати освіту» and the two certificate buttons, in that order —
  `CertificateFields` hands the cards and buttons to `EducationCard` separately);
  the popup edits a draft and hands it back with «Готово», the profile's
  «Зберегти» saves.
- Audited as one readable line per certificate on the `Staff` entry
  (`englishCertificate`, `ukrainianCertificate` in `FIELD_LABELS`).
