---
paths:
  - 'lib/science/{coauthor,work-key,identity,similar,count-year}*.ts'
  - 'app/*/science-plan/{page.tsx,record-actions*.ts}'
  - 'app/*/moderation/{page.tsx,science-actions*.ts}'
  - 'components/science/{add-record,edit-,coauthors,delete-record,existing-work,record-list,share-year,typed-errors}*'
  - 'components/science/moderation/**'
  - 'lib/queries/{list-science-records,list-coauthor-candidates}*.ts'
---

# Наукова робота: works, co-authors, hours, declines

What proves a work, and the record form, are in `science-evidence.md`.

## One work, entered once

- **One `ScienceWork` per identity, `dedupKey` UNIQUE** (`lib/science/identity.ts`).
  Built from `identityFields`: doi, link, title, in that order; `link` is the
  record's own «Посилання на роботу». `YEARLY` adds the навчальний рік to the key,
  `ONCE` does not, so the same article cannot go in twice across роки. `SHARED`
  has no person prefix, so it cannot go in twice university-wide; an INDIVIDUAL
  key carries the `staffId` (D24).
- **Only a link that IS a DOI identifies a work** (owner, 2026-11-13), because two
  authors in one збірник share its page. An ordinary address falls through to the
  title; a type whose identity is `link` ALONE still keys by the address.
- **The same link with a description that reads as a copy is refused**
  (`findSimilarWorkKey`, `lib/science/similar-work.ts`): ≥ 90 % of the SHORTER
  text's words are in the longer. Different page ranges, or a number only one text
  has («Частина 1/2», a year), make two articles (`similar-title.ts`). Asked on
  create and on an edit that moves the description or the link. It reads the stored
  `link`, so works under an old `url:` key are found too.
- **Nobody joins a work by themselves** (owner, 2026-09-30). A second person who
  enters it is told who has it and to agree the hours with them (`ExistingWorkPanel`).

## Hours

- **The pool is divided by the AUTHOR, not by whoever types fastest** (owner,
  2026-09-30). `ScienceWork.totalHundredths` is the pool of a `SHARED` type. The
  author names the co-authors and their hours; **the author's own share is what is
  left and is never typed**. `lib/science/coauthor-store.ts` writes it: a co-author
  with a SAVED plan gets a `ScienceRecord`, one without gets a
  `ScienceCoauthorShare`, a reservation that `lockPlan` turns into a record.
- **Only the author or ADMIN changes the list** (`updateCoauthors`; owner,
  2026-10-02). A co-author cannot move their share or delete their record; one named
  by mistake asks the author. `@@unique([staffId, workId])`.
- Every SUM over `hoursHundredths` filters `status: 'APPROVED'`, and all pool
  arithmetic counts reservations too.
- **Correcting is an edit** (`updateWorkEvidence`): it recomputes the pool and moves
  the AUTHOR's draw, never the editor's, who may be an ADMIN with no record. It
  refuses only a pool that leaves the author nothing; measuring against the author's
  own claim too would refuse the commonest corrections.
- **A co-author may count their share in the NEXT навчальний рік** (D55, owner,
  2026-10-02). Never the author; SHARED only; while the work's year is open; and only
  when its date (publication, otherwise entry) falls January–August of the year the
  рік ends in (`deferralYear`, `lib/science/count-year.ts`). The share becomes a
  `ScienceCoauthorShare` with `academicYear`, and a record when that year's plan is
  saved, so **a record's `templateId` may differ from its work's**.
- **…or mark it «уже списану»** (`writeOffShare`; owner, 2026-10-27), when they used
  the work elsewhere, such as a докторант's own plan. Never the author, SHARED only,
  year open, no date window. The reservation gets `writtenOffAt`: it counts nowhere
  but keeps its hours in the pool, so nobody else's move, and `attachReservations`
  never makes it a record. «Повернути» (`setShareYear`) undoes it while the year is
  open. The button is a VERB, because a label that reads as a status was taken to
  mean the article had been counted.

## Deleting and declining

- **Only the author deletes, and it deletes the WHOLE WORK** (owner, 2026-09-30 and
  2026-10-02): every record, reservation and orphaned file. The hours were the author's to give,
  and a leftover `dedupKey` would block the article for ever. `DeleteRecordButton`
  warns by number; a co-author gets `COAUTHOR_CANNOT_DELETE`.
- **A decline is of the WORK, not of one record** (owner, 2026-09-30), because the
  proof is shared. `removeScienceRecord` switches off EVERY record and stamps
  `ScienceWork.declinedAt` with the same moment as each `removedAt`; that is how a
  resubmit or an undo restores exactly those.
- **A resubmit counts at once** (`resubmitScienceWork`, «Надіслати на повторну
  перевірку»), marked «Виправлено» on /moderation, and ННВ may decline it again. It
  is not an approval step. The author or ADMIN fixes what the reason names: link,
  file or co-authors. Anyone `updateCoauthors` adds meanwhile joins switched off
  under the same stamp (`WorkRef.declined`).
- ННВ declines and never deletes. `closeScienceYear` drops a work still declined when
  its рік closes, with its files.
