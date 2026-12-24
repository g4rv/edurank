# One-off scripts

Each one reports by default and writes only with `--apply`, unless its line says
otherwise. The header of the script itself is the authority; scripts missing
here have one too. Back production up before any `--apply` there.

```bash
pnpm db:fix-rounding  # one-off repair: re-round RatingEntry totals to 2 decimals
pnpm db:gate-to-check-sum  # one-off: convert retired GATE indicator rows to CHECK_SUM
# The three below all report by default and write only with --apply. Each one
# reaches EVERY template, which `pnpm db:seed` cannot — it upserts 2026 alone,
# and production is never seeded again.
pnpm db:patent-kind   # one-off: give 3.25 its «Вид патенту» select and route
                      #   п.2 by it; lists patents that still name no kind
pnpm db:cat-a-quartile  # one-off: rating 3.8's «Q3-4 / відсутній» becomes two
                      #   options, same points, in every open year; moves the 34
                      #   saved entries by ННВ's journal list (ids in the script).
                      #   An entry not on the list stops --apply. Report first; --apply.
pnpm db:scientific-school-circle  # one-off: rating 3.17 «Керівництво науковою школою» gains
                      #   «гурток / проблемна група» (100; the школа keeps the row's own
                      #   points) and an optional «Номер наказу», in every open year
                      #   (owner, 2026-11-25). Saved entries get the «школа» answer, no
                      #   score moves. Both options feed Характеристика п.14. Report first; --apply.
pnpm db:rating-1-7-2-6  # one-off (owner, 2026-11-26), every open year: rating 1.7 (both rows)
                      #   gains «здійснення акредитації освітньої програми за спрощеною
                      #   процедурою» — гарант 300, член групи 200; rating 2.6 (both rows) is
                      #   entered by the Навчальний відділ instead of ННЦЗЯО. No entry or score
                      #   moves. Report first; --apply.
pnpm db:import-programmes  # the university's освітні програми (owner, 2026-12-18) from
                      #   lib/educational-programmes/programmes-2026-2027.json into
                      #   EducationalProgramme; upserts on (рівень, назва), never deletes.
                      #   --file for another year's list. Report first; --apply.
pnpm db:rating-2-6-group  # one-off (owner, 2026-12-18), every open year, AFTER migrate deploy
                      #   and db:import-programmes: 2.6's points split among a group
                      #   (`splitsAmongGroup`), out of the bulk dialog, and «Спеціальність» →
                      #   «Рівень вищої освіти» + «Освітня програма» (from the list on
                      #   «Оновлення»). Refuses a form an admin reshaped. No entry or score
                      #   moves. Report first; --apply.
pnpm db:rating-2-4-programmes  # one-off (owner, 2026-12-22), every open year, AFTER
                      #   db:import-programmes: 2.4's three rows ask «Рівень вищої освіти» +
                      #   «Освітня програма» (from the list, typed on «Розробка»). Points are NOT
                      #   split. Refuses a form an admin reshaped. No entry or score moves.
                      #   Report first; --apply.
pnpm db:rating-inspector  # who may READ which rating sections on «Перегляд рейтингу»
                      #   (owner, 2026-12-21). Bare: lists the grants. --email <x> --sections 3
                      #   (or 3,4; or --clear) reports; --apply writes and audits.
pnpm db:rating-3-7-own-sheets  # one-off (owner, 2026-11-29), every open year: rating 3.7 asks «Обсяг усього
                      #   видання» + «Мій обсяг» instead of the co-authors; the 8 chapters the owner
                      #   accepted get their whole book's size (ids in the plan file); every other entry
                      #   gets its old share as «Мій обсяг». No score or п.3 answer moves —
                      #   checked, a mismatch stops it. Report first; --apply.
pnpm db:rating-3-12-role  # one-off (owner, 2026-11-30), every open year: 3.12 gains «Моя роль» (керівник /
                      #   здобувач, a note under it) and п.6 counts the supervisor only; old entries get
                      #   their role (own surname as «ПІБ здобувача» = здобувач). No score moves.
                      #   Report first; --apply.
pnpm db:rating-3-20-file  # one-off (owner, 2026-11-30), AFTER migrate deploy (RatingFile): every open
                      #   year's 3.20 asks a link and a PDF, BOTH optional. Also fixes a form its first
                      #   version changed (link hidden, PDF required).
                      #   No entry or score moves. Report first; --apply.
pnpm db:division-page-access-report  # read-only: per division, its editors and which of the
                      #   five pages they keep or lose under the page switches (owner,
                      #   2026-11-25). Run on prod BEFORE deploying that change.
pnpm db:doi-publication-isbn  # one-off: rating 3.11 takes DOI OR ISBN (one
                      #   of the two required) in every open year; the title
                      #   and the hint say so. No entry or
                      #   score moves. Report first; --apply.
pnpm db:doi-publication-issn  # one-off, AFTER db:doi-publication-isbn: 3.11 takes DOI, ISBN
                      #   OR ISSN (one of the three, owner 2026-11-23) in every open year;
                      #   adds the ISSN box, title and hint. No entry or score moves.
                      #   Report first; --apply. (`empty` + `alsoEmpty` in FieldCondition.)
pnpm db:import-disciplines  # the departments' NAME_TOPICS.json into AssignedDiscipline (owner, 2026-11-19).
                      #   Replaces a person's rows from the file; report first, --apply, --year.
pnpm db:discipline-pick  # marks 5.1 «per assigned discipline» in every year's form. Needs the NEW code
                      #   running (the old strict schema rejects the marker). Report first; --apply.
pnpm db:discipline-list-edit  # one person's LIST: --email, --replace "<name>", --with "<name>" (repeat),
                      #   or --remove "<name>" to drop one name.
                      #   Entries untouched. Report first; --apply. ADMIN now does the same on
                      #   «Дисципліни 5.1» («Налаштувати»), no shell needed (2026-11-30).
pnpm db:discipline-fix-names  # one-off, after db:import-disciplines: renames a 5.1 entry typed with a slip
                      #   («органзація», a Latin «i») to the discipline's assigned name, so the per-
                      #   discipline rule sees it. Open year, ≥ 0.9 similar (--min), one entry ↔ one
                      #   name, no close rival, never when one name is the other plus words
                      #   («д.ф.», «(вибіркова)», a group code); only the `discipline` text, audited. Report first; --apply.
pnpm db:department-rating-derivation  # one-off, after migrate deploy: links
                      #   Рейтинг кафедри lines to the personal indicators they are
                      #   counted from. Create-only, every year whose line is still
                      #   the 2026 one. Report first; --apply.
                      #   Re-run after 2026-12-01: adds 6.3 (every monograph) and 7.3
                      #   (every article of line 7) as PARTIAL hints — no personal form
                      #   asks «indexed» or «open access».
pnpm db:science-catalogue  # how PRODUCTION gets Додаток III: creates the
                      #   2026/2027 рік and any missing вид роботи, CREATE-ONLY —
                      #   never updates or deletes a row an admin edited. Not the
                      #   seed: db:seed would overwrite the rating indicators.
pnpm db:book-sheets  # one-off: rating 3.7 / 2.2 typed in друкованих аркушах, not
                      #   pages. Converts the field, sets 1,5 minimum on монографія,
                      #   and converts + RE-SCORES the open year's entries (pages ÷ 24
                      #   to 0,1). Closed years untouched. Report first; --apply.
pnpm db:lecturer-gate  # one-off, after migrate deploy: 5.1 «Я лектор» — the new form, no
                      #   points, mandatory for the year to count; its saved entries kept
                      #   and re-scored to 0; every open-year total recomputed. Re-running
                      #   it is how the form's wording reaches a database. Report first
                      #   (runs and rolls back); --apply.
pnpm db:intl-publication  # one-off: the new 3.10, and 3.10–3.25 → 3.11–3.26 in every open
                      #   year. No entry or score moves. Report first; --apply.
pnpm db:doi-publication  # one-off: the new 3.11 (publications with a DOI, not «А»/«Б»),
                      #   and 3.11–3.26 → 3.12–3.27 in every open year. Run AFTER
                      #   db:intl-publication. No entry or score moves. Report first; --apply.
pnpm db:science-sheets-decimals  # one-off: «Кількість друкованих аркушів» takes ONE decimal
                      #   (1,7, never 1,73) in every planning year, and its minimum
                      #   from the catalogue (монографія 0,5, the others 1). Report
                      #   first; --apply writes. Saved works with two decimals are
                      #   only listed.
pnpm db:science-title-multiline  # one-off: «Назва роботи» is a textarea in every
                      #   вид роботи of every planning year (owner, 2026-11-13). Report
                      #   first; --apply. The catalogue constant has it for new years.
pnpm db:science-shared-file  # one-off, after migrate deploy: the two conference types may
                      #   share ONE stored file (sharedFile, owner 2026-11-13). Report first; --apply.
pnpm db:science-conference-yearly  # one-off: «Участь у конференціях» ONCE →
                      #   YEARLY (D25). The наказ caps it at 5 per рік, and a
                      #   ONCE key carries no year — so the same annual
                      #   конференція could never be attended twice.
pnpm db:kharakterystyka-cleanup  # one-off: drop imported «evidence» that
                      #   evidences nothing («Так»/«Ні», a bare role) and strip
                      #   the «Оберіть …:» prompts. --bare also drops the
                      #   subjectless fragments. See docs/kharakterystyka.md.
pnpm db:kharakterystyka-drop-moodle  # one-off: rating 5.1 feeds NO Характеристика
                      #   position (owner, 2026-10-19 — linking it to п.4 was a
                      #   mistake). Unlinks 5.1 in every year, the closed 2025 too,
                      #   and hides the imported 2022–2024 «5.1» lines so a
                      #   re-import cannot bring them back. Names who drops out
                      #   of Кнпп. Report first; --apply.
pnpm db:bib-placeholder  # one-off: put the ДСТУ example into every
                      #   «Бібліографічний опис» box; refreshes stale wording
pnpm db:import-students  # one-off: load lib/students/accepted-<year>.json into
                      #   AdmittedStudent. --apply to write, --year for another
                      #   campaign. Adds only, never removes. NOT a seed — this
                      #   is how PRODUCTION gets the реєстр, because the JSON is
                      #   in git and edu-reference/ is not.
pnpm db:clean-student-names  # one-off: take the birth dates out of ПІБ in
                      #   AdmittedStudent. The first import carried the ЄДЕБО
                      #   «Вступник» column («ПІБ 16.05.1985») into 781 rows;
                      #   the parser strips it now, this catches up what went in
                      #   before. Refuses to touch a row a StudentClaim names.
pnpm tsx prisma/check-academic-mirrors.ts  # after the 2026-10-06 academic-info
                      #   migrations: the old academicRank / scientificDegree /
                      #   degreeDefenceDate / adminPosition columns must equal what
                      #   the new fields derive. Expect «розбіжностей: 0».
pnpm db:headship-admin-position  # one-off, on that deploy: rating 1.6 now pays
                      #   a завідувач / декан for being named on the кафедра /
                      #   факультет. Reports who moves (~36 on prod); --apply writes.
                      #   Order: back up → migrate deploy → mirror check → this.
pnpm db:check-staff-list  # edu-reference/staff.xlsx and «Заступники з науки.doc»
                      #   against DATABASE_URL — run it LOCALLY on a restored prod backup first
                      #   (the list holds every ставка). Prints a summary, writes staff-check.xlsx
                      #   (gitignored). Several categories are not errors — read
                      #   lib/staff-check/compare.ts first. Needs antiword. --apply writes TWO
                      #   things only (owner, 2026-10-28, HR's list trusted for them): the стаж,
                      #   and the галузь of a degree stored as bare «Кандидат/Доктор наук». The
                      #   стаж pays rating points — re-synced, before/after printed (prod 28.10:
                      #   239 people, +112). Never ставки (next script), посади, звання
                      #   or accounts.
pnpm db:staff-list-rates  # the ставки from the same staff.xlsx into the ACTIVE year's
                      #   розподіл (owner, 2026-10-29: «for everyone»). A штатний +
                      #   сумісник pair on one кафедра is ONE ставка, the sum. Overwrites
                      #   the heads' numbers; raises a Макс to meet the new number, never
                      #   lowers one; skips archived, off-ladder, under-Мін, no-Кст. Also
                      #   lists every SAVED science plan under the new norm (ННВ reopens
                      #   it — the rating closes until it is saved again). Prod copy
                      #   28.10: 112 ставки on 27 кафедри, 4 plans to top up. --apply.
pnpm db:basic-education-every-match  # one-off: rating 1.9 pays EVERY basic education that fits the
                      #   кафедра, one row each (owner, 2026-11-09). Lists who moves (42, +2800
                      #   on prod copy 06.11); --apply writes through the profile sync.
pnpm db:admin-position-every-post  # one-off: rating 1.6 pays EVERY post, one row
                      #   per post (owner, 2026-10-28). Lists who moves (28, +1090 on
                      #   prod 27.10); --apply writes through the profile sync.
pnpm db:import-aspirants  # the аспіранти list into Aspirant + their керівники
                      #   (matched to НПП by surname ±1 letter AND initials; the
                      #   rest reported, never guessed). Report first; --apply
                      #   writes; --apply --pick ALSO switches п.12 to the select
                      #   (off until a complete list is in). Re-run with every
                      #   new list — upserts, never doubles.
pnpm profiles:check   # read-only: ORCID of every active НПП against the university's
                      #   requirements → profile-check-report.json (gitignored). --limit N,
                      #   --concurrency N. The admin page /admin/profile-check does the same.
```
