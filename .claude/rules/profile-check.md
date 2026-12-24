---
paths:
  - 'lib/profile-check/**'
  - 'app/*/admin/profile-check/**'
  - 'app/api/export/profile-checks/**'
  - 'components/admin/profile-check*'
  - 'lib/queries/list-profile-checks.ts'
  - 'prisma/check-profiles.ts'
---

# Перевірка профілів: the page, runs, export

ADMIN-only page `/admin/profile-check`: the ORCID, Web of Science, Scopus and
Google Scholar of every active НПП, judged against what the university requires.
Ported from the standalone Python `npp-profile-scraper`. Code in
`lib/profile-check/`; tables `ProfileCheck` (latest result per person and
platform, replaced on every run — a status board, not a history) and
`ProfileCheckRun`.

- **The list is every active НПП, scanned or not** (owner, 2026-11-06). A person with no
  stored result shows «Не перевіряли» (has a link) or «Немає посилання» per platform
  (`emptyCellText`), and is never a «problem».
- **Four platforms, one `PlatformChecker` each** (`lib/profile-check/platforms.ts`).
  ORCID and Google Scholar are read over plain HTTP; **Web of Science through a
  browser**; **Scopus through its API, or only by its link when no key is set**
  (`profile-check-platforms.md`). A platform with no checker
  would be reported `not_implemented`.
- **The university's requirements live in `config.ts`** (name — English or Ukrainian, case/quotes/spacing ignored, a misspelling is NOT accepted — domain, country,
  the personal page host), not in the checks.
- **A run is a background job in the server process** (no queue, no worker):
  `startRun` writes the row and returns, `executeRun` saves each person as they
  finish, the page polls `getRunState`. `heartbeatAt` tells a dead run (server
  restarted mid-run) from a live one — after `STALE_MS` it is marked FAILED when
  the next run starts. **One run per platform** (owner, 2026-11-04): four buttons, one per platform, because the speeds do not compare (Scholar is spaced to ~2 s a person, ORCID is not) and a block by one site must hold nothing back. Two runs of the SAME platform never overlap; ORCID and Scholar may run at once. `ProfileCheckRun.platform` (`all` = a run from before the split); a run saves only its own platform's rows, so it never touches the others'. With «Є проблеми» on, a button re-checks the people with a problem ON THAT PLATFORM. A started run is NOT audited (owner,
  2026-11-06: it changes no data, and the log page hides the old entries).
- **A result saved under older rules is read as today's** (`lib/profile-check/legacy.ts`,
  2026-11-06): the retired category check is dropped and an old latest-publication
  error shows as advice, the platform's status worked out again. Nothing is written back.
- **A failed attempt never replaces a real result** (owner, 2026-11-05). `failed`
  means we could not ask (blocked, no browser, network) and says nothing about
  the profile. `saveResult` keeps a stored answer (`ok`,
  `warning`, `error`) when the new status is `failed`; with nothing stored, or
  only an earlier failure, the failure IS written so the page shows it. A genuine
  `error` («profile not found») is an answer and does replace. The run counts
  its failures (`ProfileCheckRun.failed`, «не вдалося перевірити: N — попередні
  дані збережено» on the panel) and the per-person re-check says so too.
- **A run button opens a choice** (owner, 2026-11-05): «ще не перевіряли» /
  «всіх» / «Скасувати», over the people shown (with a filter) or everyone with a
  link on that platform. «Не перевіряли» = has a link and (no stored row, or the
  last attempt `failed`, or `no_link` with a link added since) —
  `lib/profile-check/pending.ts`, resolved on the server in `startRun`
  (`onlyMissing`), never from ids the browser sends. A site that refuses a long
  run part-way can thus be finished later without asking the first ones again.
- **A minute between two runs of one platform** (owner, 2026-11-05): after a run
  ends, the same platform cannot start another for `RUN_COOLDOWN_MS` (60 s,
  `lib/profile-check/cooldown.ts`). Pressing the button again and again is how
  Google and WoS were made to refuse us. The server enforces it in `startRun`
  (counted from the last run's `finishedAt`; a run that never ended has none and
  does not count); the button only counts it down («Зачекайте 52 с»). Per
  platform, because the sites' limits are per site. A person's re-check is not a
  run and is not held by it.
- **Every run counts its requests** (owner, 2026-11-05; `lib/profile-check/usage.ts`).
  Each limit that matters is a number of requests, and Google and WoS publish none
  — a count is the only way to learn where they cut us off. `countingFetch` wraps
  the `fetch` a checker is given, so ORCID, Scholar and Scopus are counted without
  knowing; WoS is read in a browser, so its checker calls `countRequest()` once
  per page load (the page's own data calls are not counted — its figure is a
  floor). The run row keeps `requests`, and — where the site says so in its
  headers, as Elsevier does (`X-RateLimit-*`) — `quotaLimit` / `quotaRemaining` /
  `quotaResetAt`. The panel shows the last 7 days per platform and Elsevier's real
  remaining quota while its window is open. **Known limits:** ORCID's anonymous
  public API 12 requests/s, 40 burst (over it: 503), 25,000 reads a day per IP —
  a registered client 100,000 a day (ORCID FAQ, 2025; it sends no usage headers);
  Elsevier 5,000 a week and 3/s per key. A person's re-check is not a run and is
  not counted. The usage read never breaks the page: a server on a stale database
  client shows 0 and logs.
- **Concurrency 4**, one retry on 429/5xx: ORCID's public API is rate limited.
- **Excel** `/api/export/profile-checks` (ADMIN; owner, 2026-11-09), built by
  `lib/profile-check/export-workbook.ts` (pure, tested): **a sheet per platform**, a row
  per person, a column per requirement of that platform (header = its label), each cell
  saying what the profile holds or what is wrong («Зараз: …»), plus Статус and a
  clickable Посилання. Colours: error → name AND its cells red; advice → cell yellow,
  name green; all fine → green; «Увага» → amber; **no profile on that platform → the
  whole row gray, taller, name only**. No filter → faculty and кафедра heading rows;
  any filter (кафедра, name, «Є проблеми») → flat, with Факультет/Кафедра columns, and
  with «Є проблеми» every sheet lists the same people who have a problem on ANY platform
  (so those without this platform show gray). **Sort: факультет and кафедра
  alphabetically; inside a кафедра** all fine → fine with advice → doubt → error → not
  checked / could not check → no profile, then by name. The default (grouped) file
  leaves 1 blank row after a кафедра and 3 after a факультет; the headings are taller
  and bigger (факультет 22 pt, кафедра 16.5 pt, the body 11). **«Вивантажити .zip»**
  (`/api/export/profile-checks/zip`, same filters): a folder per факультет, in it one
  `<кафедра>.xlsx` of that кафедра's people (no place columns, no headings) — no
  subfolder per кафедра, the file is enough (owner, 2026-11-09; the long names were also
  near Windows' 260-character path limit).
