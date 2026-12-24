@AGENTS.md

# EduRank

A self-hosted staff management platform for a university science department. It
replaces Google Sheets and a Google Apps Script pipeline. About 300 staff, tens
of editors, a couple of admins. Next.js 16 (App Router), Prisma 7, PostgreSQL,
Tailwind v4, NextAuth v5 with JWT sessions.

## Context vault

The rules of each feature live in `.claude/rules/`, one note per topic. Claude
Code loads a note by itself when a file it covers is read or edited. **When you
plan, or answer a question, before opening such a file, read the note first** —
nothing has loaded it yet.

| Task is about                                                                  | Note in `.claude/rules/`                          |
| ------------------------------------------------------------------------------ | ------------------------------------------------- |
| факультет, кафедра, відділ, НПП, сумісник                                      | `university-structure.md`                         |
| archive / delete a person, email, administrative accounts                      | `staff-profile.md`                                |
| diplomas, basic education, their scans                                         | `diplomas.md`                                     |
| мовні сертифікати                                                              | `language-certificates.md`                        |
| підвищення кваліфікації / стажування                                           | `qualifications.md`                               |
| зовнішній сумісник; стаж 0                                                     | `external-part-timer.md`, `newcomer.md`           |
| roles, division rights, page switches                                          | `roles-and-permissions.md`                        |
| sign-in, invites, passwords, letters                                           | `accounts.md`                                     |
| заморозка, what a plain НПП may edit                                           | `freeze.md`                                       |
| рейтинг: entries, moderation, years, points                                    | `rating.md`                                       |
| rating 5.1, «Я лектор», assigned disciplines                                   | `rating-disciplines.md`                           |
| the rule of one indicator (1.6, 2.4, 2.6, 3.7, 3.12, 3.20), `requiredWhen`     | `rating-fields.md`                                |
| an indicator's form or scoring, `ActivityType`                                 | `rating-indicators.md`                            |
| перегляд рейтингу                                                              | `rating-inspection.md`                            |
| рейтинг кафедри                                                                | `department-rating.md`                            |
| ставки, Кст, Мін/Макс, student claims                                          | `stakes.md`                                       |
| Характеристика, п.38, Кнпп                                                     | `kharakterystyka.md`                              |
| наукова робота: plan, target, the gate on the rating                           | `science-plan.md`                                 |
| наукова робота: works, co-authors, hours, declines                             | `science-records.md`                              |
| наукова робота: proof (link, file, DOI), dates, the record form                | `science-evidence.md`                             |
| DOI, ISBN, ISSN, ORCID and phone boxes                                         | `identifiers.md`                                  |
| any file upload                                                                | `file-uploads.md`                                 |
| перевірка профілів: page and runs; how ORCID, WoS, Scopus and Scholar are read | `profile-check.md`, `profile-check-platforms.md`  |
| any UI                                                                         | `design.md` (says which part of `docs/aurora.md`) |
| server actions, errors, the audit log                                          | `server-actions.md`                               |
| a new page or API route                                                        | `routes.md`                                       |
| schema, migrations, seeds                                                      | `prisma.md`                                       |
| a one-off script, a change that must reach an existing database                | `docs/scripts.md`                                 |

Ukrainian terms and their names in code: `docs/glossary.md`. Open work, bugs and
undecided questions: `docs/todo.md`.

**Keeping it true.** A rule has one home. Put a new one in its note, not here;
this file gets a line only when nearly every task needs it. Say why the rule
exists and keep the «(owner, YYYY-MM-DD)» tag, because the date shows which of
two rules is newer. If a note and the code disagree, find out which is right and
fix the other. A new note needs `paths:` and a row above. Write a route group as
`app/*/…`, because `[` in a pattern is read as a bracket expression.

## Rules that apply everywhere

- **Every permission is checked on the server**, in the page and in the action,
  because a hidden button stops nobody from calling the action.
- **Money, hours and credits are integer hundredths**, because floats once gave
  a кафедра a negative remainder.
- **A person is archived, not deleted**, because deleting removes closed years.
  A list of current people spreads `ON_ROSTER`; «who is on this кафедра» spreads
  `onDepartment` (`lib/queries/roster.ts`).
- **A year never comes from client input, and a closed year is read-only**,
  because its numbers are final university records.
- **Find an indicator by its row's columns, never its `code`, and a division by
  `registryKey`, never its `name`**, because admins edit and add both.
- **Ask `freezeFor(session.user)` whether something is frozen**, never the role,
  because of the whitelist.
- **Never swallow an error**: use `parseDbError` or `logError`, and give the
  person a Ukrainian sentence with no code or id in it.
- **A new model field needs a label** in `FIELD_LABELS` (`lib/labels.ts`), or the
  audit log shows its raw name.

## Commands

```bash
pnpm check         # lint, type-check and tests side by side; lists what failed
pnpm test <path>   # only the tests you name
pnpm db:migrate --name <x>
pnpm db:generate   # after a schema change; the running dev server must be restarted
```

The owner runs `pnpm dev` and Docker. Use the running server; if it is down, ask.

## Working here

- Run the tests for what you changed, once. Run `pnpm check` once at the end.
  Don't re-run passing checks. For a migration, or anything that moves saved
  points, hours or ставки, check as much as you need to.
- Do what was asked. If you notice other work worth doing, list it at the end
  and leave it alone.
- Check what another agent or a review tells you against the code before acting
  on it.
- To check a change in the browser, follow the `verify` skill.
- Commit with the `commit` skill, and only when the owner asks. Work on a branch:
  `main` is what production deploys.

## Conventions

- Server Actions for every mutation, in an `actions.ts` beside the route. The
  `/api` routes are for exports, files and auth.
- Zod schemas in `validations/` are shared by the form and the action, so the two
  cannot disagree.
- All UI text is in Ukrainian, including the messages a server action returns.
- Files are `kebab-case`, components `PascalCase`, queries noun-first
  (`get-staff.ts`, `list-divisions.ts`). Tests sit beside the file they cover.
- A comment says why the code is as it is today. What it used to be is in git.
