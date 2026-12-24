---
paths:
  - 'app/**/actions.ts'
  - 'app/**/*-actions.ts'
  - 'app/api/**/*.ts'
  - 'lib/{audit,log,db-error,labels}*.ts'
  - 'lib/audit/**'
---

# Server actions: audit log and errors

## Audit log

Mutations use `diffChanges` from `lib/audit.ts` to capture before/after state in `AuditLog.changes` (JSON). The audit log page renders these diffs using `FIELD_LABELS` from `lib/labels.ts`.

**When adding a new field to any model**, also add its Ukrainian label to `FIELD_LABELS` in `lib/labels.ts`. When adding a new entity with mutations, wire up `diffChanges` in its `actions.ts` following the pattern in existing action files.

**When adding a new editable Staff field**, also add it to `ALLOWED_FIELD_NAMES` and to `FIELD_GROUPS`, both in `lib/divisions/field-grants.ts`, so it appears on the division settings page (`/divisions/[id]`) and can be granted to divisions.

## Errors: never swallow one

An action that fails must leave two traces — a Ukrainian sentence for the person
and an entry somebody can debug from. Before `lib/log.ts` existed there was only
the first, and «Помилка при збереженні» with no stack anywhere made a support
report unactionable.

- **Never show an error code, a digest or an id to a user.** They cannot act on
  it, and it makes an ordinary failure look alarming. A message says what failed
  and what happened to their work — «Не вдалося зберегти. Зміни не застосовано» —
  so they know whether to try again. Support traces an entry by `userId` and
  time, which every log line carries.
- **Write failures → `parseDbError(e, 'Ukrainian message', 'scope.action', { userId })`.**
  It splits the two cases by itself: P2002/P2025/P2003 are the person doing what
  the data forbids, so they get a specific message and are **not** logged;
  anything else is a defect and gets the stack, the scope and the caller's id in
  the log, while the person just gets the sentence.
- **Anything else you catch → `logError(scope, e, context)`** before returning a
  message. A bare `} catch {` that returns a string is how SMTP stayed broken
  with nobody knowing.
- **`logWarning`** for what nobody is blocked by and no id is needed — a failed
  invite mail, a backfill that did not run.
- Scope names the operation, not the file: `staff.archiveStaff`, `rating.closeYear`.
  It is what you grep when the report is «archiving is broken».
- Output is one JSON line per entry to stdout, which the container runtime
  already collects. There is no error table and no external service — if
  support gets painful, an `ErrorLog` model plus a small admin page is the next
  step, deliberately not an outside dependency.
