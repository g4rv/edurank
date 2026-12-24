---
paths:
  - 'lib/staff/{diplomas,diploma-scan,academic,academic-options}*.ts'
  - 'app/*/diplomas/**'
  - 'components/staff/academic-*'
  - 'components/staff/profile/**'
  - 'validations/staff*.ts'
---

# Diplomas («Освіта»)

**Diplomas are a list, stored as `Diploma` rows** (owner, 2026-10-10).
Any number per person, in their own order (`position`), edited with «Додати
освіту». The form, the audit and the field grant still call the list `degrees`:
every save lifts it out of the Staff payload AFTER the permission filter
(`takeDiplomas`, like the certificates) and writes the person's rows inside
the transaction (`writeDiplomas`, `lib/staff/diplomas.ts`) — a `degrees` key
left in a Staff update names a column that does not exist. Read them with
`diplomas` selected and `degreesOf(row)`. The six `candidate*` / `doctor*` columns are its
**mirrors**, written on every save (`mirrorsForUpdate` → `deriveDegreeColumns`):
the best doctor-level and the best candidate-level record, a record marked as
matching the кафедра first, otherwise the most recent. The rating, the lists and
the filters keep reading the columns, so no rating point moves; п.5's
`degreeDefenceDate` is the newest defence of ANY diploma. Nobody writes the six
columns directly — the field grant is `degrees`.

**Basic education is entries of that list** (owner, 2026-10-14): one kind,
«Базова освіта» (`basic_education` — бакалавр / магістр / спеціаліст are NOT told
apart), any number of entries. The columns `basicEducationMatch` /
`basicEducationSpecialty` are mirrors too (`deriveBasicEducationColumns`): rating
1.9 pays EVERY entry that matches the кафедра, one row each (owner, 2026-11-09;
the mirrors stay a flag plus one specialty). The date on such an entry is the
diploma's issue date, never a defence — `newestDefence` skips it, so it cannot
open п.5's window.

**A diploma carries its papers** (owner, 2026-10-15): `issuedBy` («Ким
виданий»), `series`, `number`, and by kind: a **basic education** has
`basicLevel` (бакалавр / спеціаліст / магістр, `BASIC_LEVELS`) and its one date
is the issue date; a **candidate / doctor** has `topic` («Тема наукової
роботи») and an `issueDate` BESIDE the defence date — both kept, because п.5
turns on the defence (owner, 2026-10-15). The server drops a key the kind cannot
have. Information only: 1.9, 1.3 and п.5 read the same columns as before, and a
level is NOT a degree key (`degreeLevel('master')` is null). Series and number
are visible like the rest of «Освіта» (owner, 2026-10-15).

**Diplomas are written IN PLACE, by id** (owner, 2026-10-27). `writeDiplomas`
updates the rows the form names (its `diplomaId`, never `id` — that is
`useFieldArray`'s own key), creates the new ones and deletes only those the
person removed. An id that is not one of THIS person's rows is treated as new,
so nobody writes into another's diploma. **The schema keeps `diplomaId` through its
transform**: the browser parses with it and the action parses the RESULT
again — renaming it there drops the id on the server and loses a scan on the
next phone-number save.

**Every diploma carries a scan — any image, mandatory** (owner, 2026-11-23),
a basic education's too. Five `file*` columns on `Diploma`, key `diplomas/<staffId>/<uuid>.jpg|png`,
uploaded before the save like the certificates' (`app/(dashboard)/diplomas/file-actions.ts`,
the `degrees` grant decides who may), checked from the stored bytes by
`prepareDiplomaScans`. **What is stored is JPEG or PNG**, the two image types the
shared file checks can verify from their bytes; the picker takes ANY image and turns
one that is not JPEG or PNG (WebP, GIF, BMP, AVIF…) into a JPEG in the browser
(`convertToJpeg`; HEIC only where the browser can read it, otherwise it says so). A
PDF is not an image and is refused there and by the picker. Opening it
is the certificates' rule (`authoriseQualifications(…, 'read')`). Every read selects
diplomas through `DIPLOMA_ROWS`, which leaves out the key and the hash. Audited as
`diplomaScans`.

- **Grandfathered, like the papers below.** The server refuses a NEW or CHANGED
  diploma with no scan (`hasIncompleteDiploma`, `hasScanAfterSave`); an old one
  with none saves untouched, so nobody's phone-number save is blocked, and its card
  shows a bold red «! Додайте скан диплома» (a note, never a block). A scan a diploma
  HAS can never be removed without another in its place. What the form sent as
  `scanName` is never trusted — the stored row is read.
- **A person being created has no folder yet**, so `createStaff` asks no scan
  (`diplomaRefusal(null, …)` passes `requireScan: false`) and the create form does
  not draw the field; the first edit of that diploma then needs one.
- **The plain НПП cannot add one** while the profile is frozen (2026-11-02): only
  ADMIN or a division granted `degrees` uploads, so the scans are HR's to collect.

**Every field of a diploma is mandatory except the серія and «відповідає
кафедрі»** (owner, 2026-10-15), and a degree's diploma is never issued before its
defence. One rule, `diplomaGaps` (`lib/staff/academic.ts`), serves the popup
and the save. The SERVER refuses only a NEW or CHANGED entry
(`hasIncompleteDiploma`, via `diplomaRefusal` in all three saves): an entry
saved before the papers existed comes back untouched with every profile save,
and refusing it would block a phone number. Touching such an entry at all —
even the tick — makes it changed, and then it must be complete. Its card shows
«Заповніть усі поля диплома» until then.

**A diploma's date is mandatory and never in the future** (owner, 2026-10-14). The
popup refuses an entry with no date, and its picker and `validations/staff.ts`
stop at today (Kyiv). An old dateless entry is grandfathered like the papers
above — the server refuses it only once it is changed.
