---
paths:
  - 'lib/files/**'
  - 'app/*/files/**'
  - 'app/**/file-actions*.ts'
  - 'components/ui/{file-input,saving-overlay}.tsx'
  - 'components/science/*file*'
  - 'lib/science/file*.ts'
  - 'lib/rating/rating-file*.ts'
---

# File uploads: picked at once, uploaded on Save

Written for science evidence and used by every upload. What a proof must be, and
the duplicate rules (D27, D28), are in `science-evidence.md`.

- **A file is PICKED at once and UPLOADED only on Save** (owner, 2026-11-14),
  because uploading at pick time leaves an object in R2 for every form closed
  unsaved. Picking registers the `File` in `lib/files/pending-upload.ts` and
  hands the form a placeholder `{ objectKey: 'pending:<id>', fileName }`; every
  save that can carry a file wraps its server action in `saveWithUploads` (add /
  attach / replace record, qualification, the profile and staff forms for the
  diploma and certificate scans). It uploads behind a full-page blocking overlay
  (`components/ui/saving-overlay.tsx`: 20 s for the server's answer, 2 min per
  PUT, one Cancel, a «leave site?» prompt), swaps in the real key and calls the
  action; if anything fails — or the save is refused — what went up is deleted
  again, so a failed save leaves nothing in R2. Closing the tab aborts a PUT in
  flight and R2 keeps only a finished object. A placeholder that reaches a
  server action is refused (its key is in nobody's folder). **A new caller must
  wrap its save in `saveWithUploads` and its uploader in `withPlaceholders`.**
  **The picked file is copied into memory at pick time** (`holdInMemory`,
  2026-11-26): a picker's `File` points at the disk, and one moved, locked or
  «online only» in OneDrive by Save failed there as a «network» error. An
  unreadable file is refused beside the field. **A failed PUT is reported**
  to the server log (`files.uploadFailed`, `app/(dashboard)/files/actions.ts`)
  with its kind — `refused` (R2's status), `blocked` (never got through) or
  `timeout` — because the server never sees the PUT itself.
  The duplicate-file rules (D28, the same-person rule, reuse of a shared file)
  are judged at Save, and show as the save's error. **On the server**,
  `presignUpload` needs no work — `objectKeyFor` names only the навчальний рік — so `saveRecord` takes
  an `{ objectKey, fileName }` it verifies from the stored bytes and attaches
  in the same transaction that creates the work. The key never contains the workId:
  the upload would have to wait for the record, and a file-only record could not exist. Every refusal after the
  verification drops the object; an abandoned pick is swept by `discardUpload`.
  **The R2 bucket needs a CORS rule or nothing uploads at all** — see
  `docs/deployment.md` §3a and `pnpm r2:cors`.
