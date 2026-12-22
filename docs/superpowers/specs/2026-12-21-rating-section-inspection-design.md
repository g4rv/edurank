# Перегляд рейтингу — read-only inspection of one rating section

Owner, 2026-12-21. Short design (a small change).

## Intent

The проректор з наукової роботи, Носаченко В. М., asked to inspect Розділ 3 of the
rating: every entry any НПП made, with its description and score, in every year. He
must change nothing. Nobody else is expected to need this, and V2 will redo
permissions, so the owner asked for the simplest thing that works: a personal grant.

The owner also asked for a proper page — «like the rating table, a list of their
entries, easy to navigate» — not `/moderation`, which is built for discarding.

## Goals / non-goals

- Goals: every НПП, every year, one section, all the entry details; fast to go
  through people one by one; read-only by construction.
- Non-goals: editing, discarding, verifying, opening stored files, exports, a
  new `Role`, a division switch.
- Anti-goal: a grant that quietly opens other pages (`/rating`, `/moderation`,
  `/staff`, a person's record).

## Approaches

1. **A personal grant + a new page** (chosen). `Staff.ratingInspectSections Int[]`,
   set per person. One new read-only page. Touches no existing permission.
2. A new `Role` (e.g. `INSPECTOR`). Every role check in the app would have to learn
   it, for one person. Rejected.
3. A division with `canViewRating`. Opens the whole `/rating` and every section, and
   a person's record; and he belongs to no division. Rejected — too much, and
   «inspect only section 3» is the request.

## Design

- **Grant:** `Staff.ratingInspectSections` (empty = nothing). ADMIN sees all
  sections without it. `inspectionSectionsFor(user)` is the one question; the page
  and the sidebar ask it, read from the database on every request.
- **Set by** ADMIN on `/staff/[id]`, or `pnpm db:rating-inspector --email <x> --sections 3 [--apply]`
  (`--clear` takes it away; bare lists who has one). Audited as a Staff UPDATE.
- **Page** `/rating-inspection`, in «Управління»:
  - header: section (tabs only when more than one is granted), year;
  - filters: name, факультет, кафедра (the rating's own), indicator (searchable);
  - left: people with their stored section score (or, with an indicator, the sum
    of their lines under it), and the number of lines; sortable;
  - right: the chosen person — score, place in the section, lines grouped by
    indicator, each line field by field, who entered it and when, discarded lines
    struck through with the reason; or, with nobody chosen, the section's
    indicators with people / lines / points, each linking to the filter;
  - ← / → (and k / j) for the previous / next person; the URL holds the whole view.
- **Closed years** read `RatingEntry.snapshot` — the saved summary and score of
  each line; the fields of an activity are not on offer (the snapshot's ids are
  not the activity rows').
- **Read-only:** the page calls no action and draws no control but navigation. A
  stored file is shown by name only. ADMIN's multiplier is not shown.

## Left to later

- Reading a closed year's lines field by field (needs the snapshot to keep the
  activity id).
- ~~A screen to set the grant~~ — built 2026-12-22 at the owner's request: ADMIN
  sets it with a button beside the role on `/staff/[id]`; the script stays.
