# TODO

The only list of open work. Written 2026-11-12. On 2026-12-24 every bug in section 1
was confirmed in the code, finished items were removed, and most of the rest was
checked again; confirm an item before you build it.

- `OPEN` — the code shows it is not done. `UNSURE` — the code cannot prove it: data
  on production, a setting in a dashboard, a person's answer.
- `[owner]` — needs the owner's decision before anyone builds it.
- Delete a finished item, never tick it. Never reuse an id.
- Line numbers drift; search for the name.

## 1. Bugs and inconsistencies

- **T-001 · Ставка grid caps a raise at the fund remainder; the server allows an overspend.** `[owner]`
  When the кафедра is over its funds nobody can be raised, even by 0,05 or by ADMIN.
  Decide one rule: the server refuses past the funds too, or the grid lets ADMIN
  type past them with the red «перевищення» as the warning. Evidence:
  `components/stake/distribution-grid.tsx:290`, `lib/stake/settle.ts:72-74`.
  Source: todo-2026-11-11 §1.1. OPEN.
- **T-002 · The ▼ stepper's floor is today's формула; the typed value uses the frozen one.**
  Give `Row` the same `boundsFor(row)` floor. Evidence: `distribution-grid.tsx:1273`, `:1282`
  use `row.formulaHundredths`; `:312` uses `savedFormulaHundredths ?? formulaHundredths`. OPEN.
- **T-003 · A zero-rating person's 0,00 row can never move** when the fund is over.
  Follows from T-001; fix that first. OPEN.
- **T-004 · Setting or resetting a password, or activating, does not clear the login throttle.**
  A person who locked themselves out stays locked after a new password. Clear the email subject in
  `resetPassword`, `setPasswordManually` and `activateAction`. Evidence: the only caller of
  `unlockEmail` is `unlockLogin` (`app/(dashboard)/staff/[id]/actions.ts:1255`). OPEN.
- **T-005 · Dead retry in `batchUpsertDivisionActivity`.** The index it recovered from is gone;
  the single save already dropped its retry. Evidence: `app/(dashboard)/division-data/actions.ts:576-597`. OPEN.
- **T-006 · `setStaffLimits` is not atomic.** The limits row and the audit row are two statements;
  wrap both in `db.$transaction`. Evidence: `app/(dashboard)/stakes/actions.ts:514-540`. OPEN.
- **T-007 · The Мін/Макс stepper writes one audit row per ▲▼ click** (deferred by the owner,
  2026-08-24). Debounce the commit ~800 ms. Evidence: `step` in `distribution-grid.tsx`. OPEN.
- **T-008 · External part-timer: `/moderation` can still discard or restore their old entries**, and
  «Моя кафедра» still shows their rating column. Evidence: no `isExternalPartTimer` check in
  `app/(dashboard)/moderation/actions.ts` or `lib/queries/list-my-department.ts`. OPEN.

## 2. Decisions the owner must make

- **T-020 · The ставка rule in T-001** — who may pass the funds; does the grid or the server give way.
- **T-021 · Does ADMIN keep `canDistribute`** (typing a кафедра's split)? «Provisional» since
  2026-08-13. Evidence: `app/(dashboard)/stakes/actions.ts:63`, used at `:130`, `:500`.
- **T-023 · The v2 rewrite idea** — keep improving this codebase or start over. A product decision.
- **T-024 · Who answers when an НПП cannot log in?** (work-remaining §E: «nobody currently owns support»). UNSURE.
- **T-025 · Dispute rule for student claims**, and whether previous years' ставки stay visible
  (open-questions Q19, Q20). UNSURE — no code settles either.
- **T-026 · Does HR need a ставка export for payroll?** Q18. work-remaining says the 1С export is
  «not wanted»; if it is asked for, get one sample payroll import file first. UNSURE.

## 3. Features not built

- **T-040 · Notifications.** Mail sends invites and resets only. Nothing tells an НПП that an
  entry was discarded, a claim rejected, or that the year closes. Minimum: a mail when a claim
  is rejected, one when a rating entry is discarded, and a «year closes on X» an admin can
  trigger. Evidence: `lib/mail/` has `invite`, `templates`, `allowance`, `validity`, `mailer`
  only. OPEN (the biggest adoption risk).
- **T-041 · Moderation of self-typed п.38 rows (§H).** A typed row counts toward `Кнпп`, which
  funds a кафедра, and nobody checks it. If abuse appears: surface MANUAL rows on `/moderation`
  so ННВ can discard with a reason. Do NOT build an approval queue. Evidence: no `MANUAL` in
  `app/(dashboard)/moderation/`. OPEN, deferred.
- **T-042 · п.38 rules postponed 2026-10-15 (§C9).** п.8 satisfied by `leader` only; п.5 prints no
  line outside the 2022–2026 window; duplicates between the rating and typed lines (warn, flag,
  freeze a snapshot). Evidence: `lib/kharakterystyka/build.ts:515` (`defencePosition`),
  `position-evidence.ts:156`. OPEN (unverified in the rating mapping).
- **T-043 · Column picker on `/division-data` (A5).** 202 rows × 8–12 columns is unreadable
  when working on one indicator. Evidence: no column-picker component in `components/` or `app/`. OPEN.
- **T-044 · Section 3 form (A3) and the «Звіти ННВ»-style Публікації report (A4).** Evidence: no
  match for «Звіти ННВ» or a publications report in `app/`, `lib/`, `components/`. OPEN (the
  scope of A3 is unclear — «shorter than today's» form).
- **T-045 · Bulk entry for per-person Мін/Макс** (B2). Fine per кафедра, tedious for the
  university. Evidence: no bulk-limits action. OPEN.
- **T-046 · п.38 mapping editor in the UI** (B1). The mapping is edited per indicator in the
  admin dialogs; a whole-map editor does not exist. UNSURE which was meant.
- **T-047 · Ukrainian help pages (C2).** No `/help`. Four audiences: НПП, division editors, ННВ
  moderators, admins. The wording must be reviewed by the owner. Evidence: `app/(dashboard)/help`
  does not exist. OPEN.
- **T-048 · «Графіки» page for a завідувач and a декан (C7)**, owner: later. Until then they
  export from `/api/export/department-ratings`. OPEN.
- **T-049 · Bulk moderation** (phase-2 plan, 2026-07-15): checkboxes on `/moderation`. OPEN.
- **T-050 · DOI-checker worker** (phase-2 plan, 2026-07-15): a small container using Crossref /
  OpenAlex that sets `Activity.verifiedAt`. ADMIN now accepts or discards publications by hand on
  `/admin/publication-check`, so check that it is still wanted. OPEN.
- **T-051 · Multi-year (carry-over) achievements** (2026-07-17, very optional, boss must decide).
  No `carryOver` anywhere. OPEN.
- **T-052 · Bulk profile-edit grid** (2026-07-17). No such page under `app/(dashboard)/staff/`. OPEN.
- **T-053 · Mobile / responsive pass** (2026-07-21). Not measured again on this date. OPEN.
- **T-054 · Staff import that can be re-run, with a dry-run report** (C1). The import creates
  and never updates. Waiting on the newer НПП file. `db:seed:staff` upserts on email and
  `db:check-staff-list` reports, so this may be largely covered. UNSURE — check before building.

## 4. Security and operations

- **T-060 · CSP is Report-Only.** Add the R2 host to `connect-src`, walk the app with devtools
  open, then enforce. Evidence: `next.config.ts:92`. OPEN.
- **T-061 · HSTS is defined but not sent.** `void HSTS;` — not in `SECURITY_HEADERS`. Start with
  `max-age=300`. Evidence: `next.config.ts:134-138`. OPEN.
- **T-062 · Docker `HEALTHCHECK` is commented out.** Evidence: `Dockerfile:180-181`. OPEN.
- **T-063 · R2 bucket versioning.** `docs/deployment.md` says to turn it on; the setting is not
  visible from the code. UNSURE.
- **T-064 · The restore drill is half done.** The backup of 2026-11-12 restored cleanly into a scratch
  database, and the steps are in `docs/deployment.md` («The restore drill»). Not done: starting the app
  against a restored copy. UNSURE.
- **T-065 · Scopus institutional token** (boss), **Web of Science browser on production**
  (`PROFILE_BROWSER_*` — not in the Docker image today). UNSURE (production state).
- **T-067 · Production data items** (from the dump of 2026-11-12, not checked again): 11 active НПП had
  no password — send invitations from `/admin/invites`; five стаж decreases to look at before the
  staff-list `--apply`, which needs `edu-reference/staff.xlsx`. UNSURE.
- **T-069 · The master freeze was ON in production** on 2026-11-12 (`FreezeSettings.allFrozen`), so
  every non-admin was frozen on the Характеристика, the linked indicators and the профіль. Look at
  `/admin/freeze`; if it is still on, decide when it goes off. `[owner]` UNSURE.

## 5. Code health

- **T-081 · `format:check` is not run by the hook or by CI.** The hook formats staged files only. OPEN.
- **T-083 · No end-to-end tests.** The permission matrix (USER / EDITOR with grants / head / декан /
  ADMIN on each page) is the most worth a Playwright run. Evidence: no `e2e/`, no `*.spec.ts`. OPEN.
- **T-084 · Delete old branches.** Most local branches are merged into `main`. Not merged:
  `docs/context-vault` and `docs/context-vault-check` (superseded by `.claude/rules/`; the second is
  where this list came from) and `feat/lecturer-disciplines`, which has one own commit, `b2522a0`
  (the missing-scan note on the profile page) — check whether `main` needs it. `[owner]` OPEN.
- **T-085 · Split the biggest files:** `science-plan/record-actions.ts` 1532, `distribution-grid.tsx`
  1473, `staff/[id]/actions.ts` 1387, `lib/rating/evidence-fields.ts` 1164, `admin/rating/actions.ts`
  1154 lines. OPEN.
- **T-086 · Move one-off scripts out of `prisma/`.** 106 `.ts` files there; most ran once. Keep the
  seeds, move the rest to `scripts/archive/` with the date each ran on production. OPEN.
- **T-087 · `Staff.employmentRate` is a cache column** of Σ allocations; two repair scripts exist.
  Deferred by the owner (2026-08-27) until things settle. OPEN.
- **T-088 · Refactor backlog (§G).** G1: skeletons are second copies — `FigureShell`, `FormShell`,
  `FieldShell`, `PickerShell`, `TableShell` still used in `achievements/students/loading.tsx`,
  `kharakterystyka-table.tsx`, `rating-table.tsx`, `my-claims.tsx`. G2: `record-toolbar.tsx`
  still in `components/staff/`, belongs in `components/aurora/ui/`. G4: 259 explicit
  `text-foreground` uses (154 when written). Not before the redesign is finished. OPEN.
- **T-089 · One tab bar (C8).** The science `RecordTabs` (`components/science/record-tabs.tsx`) and
  `StaffTabs` should use `components/aurora/ui/link-tabs.tsx`. OPEN.
- **T-090 · Small ones from the audits:** `/staff` slices pages after fetching all rows (fine at
  ~300); export routes let any EDITOR download every НПП's workbook (matches «editors see nearly
  everything», confirm). UNSURE.

## 6. Knowledge base

- **T-102 · Compare each note in `.claude/rules/` with the code.** They were moved word for word from
  the old `CLAUDE.md` on 2026-12-22 and trimmed on 2026-12-24; only names and paths were checked. Do
  one when you next work on its feature. OPEN.
- **T-103 · No note for the dashboard, the exports and HR's staff list** (`lib/dashboard`,
  `lib/staff-check`). Their rules are in the file headers; write a note only if that stops being
  enough. OPEN.
- **T-104 · Old documents to retire** once nothing open is left in them: `docs/work-remaining.md`, both
  audits, the question files, `documentation/project-plan.md`. `[owner]` OPEN.
