# Rating 3.20 — a PDF instead of a link (owner, 2026-11-30)

## Why

The university asked that 3.20 «Наукове консультування установ, організацій» be
proved by an uploaded PDF instead of a link. Colleagues often hold the same
document, so one PDF must be stored once and reused (owner, 2026-11-28: «as we did
for science execution»).

## Decided (owner)

- A NEW 3.20 entry needs a PDF; the link box is no longer drawn.
- The link field is NOT dropped (owner: «maybe we will revert»): it stays in the
  form's JSON as a `legacy` box — not drawn, not asked, still printed — so the 355
  old entries keep showing their link and a revert is one flag.
- Only the owner, ADMIN and a moderating division (ННВ, `canModerateRating`) open
  the PDF. Anyone else who sees the entry sees the file name only.
- A new table is fine.

## How (my calls)

- New evidence field kind `file` (PDF only, 10 MB), stored in evidence as
  `{ fileId, fileName }`. The first rating field that uploads.
- `RatingFile` table (objectKey, name, size, sha256 UNIQUE, uploader), many-to-many
  with `Activity`. Same bytes = one row and one R2 object (`rating/<year>/<uuid>.pdf`).
- Reuse: `presignRatingUpload` answers «reuse» when the hash is stored; the save
  connects the entry to that file. Refused: the same person putting one file on two
  entries of the same indicator.
- Upload on Save through `saveWithUploads`, verified from the stored bytes
  (`verifyUploadedObject`), like the science plan.
- Deleting an entry drops a file no other entry holds (row in the transaction, R2
  object after it). Discarding keeps it.
- `pnpm db:rating-3-20-file`: every open year's 3.20 gains the PDF box; the link
  becomes `legacy`. No entry or score moves. Report first; `--apply`.

## Changed the same day (owner, 2026-11-30)

«we should make 3.20 file not mandatory / lets also add link field, also optional».
The form is now: the link box (optional, drawn again) and the PDF box (optional).
An entry may have either, both or neither. The `legacy` flag stays in the code,
unused by the catalogue. `db:rating-3-20-file` brings both the original form and
the one its first version wrote to this shape.

## Not now

- Other indicators with a PDF (the field kind allows it; the builder offers no
  «file» kind yet).
- R2 objects of entries removed by archiving/deleting a person (the known R2 gap).
