---
paths:
  - 'lib/profile-check/**'
  - 'scholar-selenium/**'
---

# Перевірка профілів: how each site is read and judged

- **Web of Science** (owner, 2026-11-05) has no key-free API and its profile page
  is a JavaScript shell, so it is read in a browser (Playwright, the TypeScript
  counterpart of the old tool's Selenium; `lib/profile-check/browser.ts`). The
  profile shows without a login: name (`h1.wat-author-name`), the organisation,
  ResearcherID, ORCID and the Core Collection h-index. **Rules:** the ORCID on it
  is the person's own, the name is Latin, the organisation is the university
  (English or Ukrainian, a misspelling is not accepted); the h-index is a number
  with no threshold. **The Subject Categories are NOT checked any more** (owner,
  2026-11-06; they were a requirement for one day) — no check, no scraping, no
  export column. A missing
  record redirects to `/wos/error/authorNotFound`. **WoS rate-limits (owner
  2026-11-05, found the hard way):** after about a dozen profile loads from one
  address in an hour its own data calls (`/api/esti/SearchEngine/search`) answered
  **429** and the page stayed an empty shell. That is reported as a block, not as
  «did not load» (`whyNoProfile`); the door (`wosGate`) is ~10 s apart and a
  refusal closes it for ten minutes, so a full run takes ~25 minutes and may still
  be refused part-way. Do not hammer it while testing.
  **The browser is honest on purpose** — no stealth flags, no spoofed agent; a
  challenge page («Just a moment…») is reported as a block and everything fails
  fast for 10 minutes, never worked around. It needs a browser on the machine. With none of
  the settings below, an installed Playwright Chromium, Chrome or Edge is tried
  in turn — so a laptop works as it is. On a server set one:
  `PROFILE_BROWSER_WS` (a separate container — keeps ~300 MB of Chromium out of
  the app image), `PROFILE_BROWSER_PATH` or `PROFILE_BROWSER_CHANNEL`. If nothing
  starts, the platform says «Браузер недоступний» with the setting to use, the
  REAL reason for every candidate is logged once (`profileCheck.browser`), and
  the rest are unaffected; a failed start is not retried for a minute. **Not in
  the Docker image today — prod needs one of the three before this check works.**
  Whether Clarivate's terms allow it is the owner's call; the Researcher API
  (key, probably an institutional subscription) is the clean route.
- **Scopus through Elsevier's Author Retrieval API** (owner, 2026-11-05), when
  `SCOPUS_API_KEY` is set (`lib/profile-check/scopus/`; the key is free for
  non-commercial use — 5,000 requests a week, 3 a second; it lives in `.env`, never
  in git). `GET api.elsevier.com/content/author/author_id/<id>?view=ENHANCED`
  with the key in `X-ELS-APIKey` returns the ORCID, name, current affiliation,
  h-index and subject areas. **Rules, the same as for WoS:** the ORCID on the
  profile is the person's own, the name is Latin, the CURRENT affiliation is the
  university (English or Ukrainian, a misspelling is not accepted), and the
  h-index is a number with no threshold. The subject areas are not checked
  either (owner, 2026-11-06).
  **Without a key Elsevier answers 200 with a «minimized metadata response» —
  only the author id** — and scopus.com itself sends everything but a signed-in
  browser to a login, so the profile cannot be read any other way. That minimized
  answer is reported as «the key does not give the profile» (`minimized`), never
  as an empty profile. With no key set the checker reads only `authorId=` from the
  link and says so. A 429 closes the door for ten minutes like the other sites';
  the gate is ~0.5 s. **What the ORCID check adds:** the Scopus Author ID and the
  WoS ResearcherID listed on ORCID must be the SAME as in the person's own links
  (a numeric WoS record id cannot be compared and is skipped).
- **Google Scholar** (owner, 2026-11-04/05) is one plain GET of
  `scholar.google.com/citations?user=<id>&sortby=pubdate`;
  `lib/profile-check/google-scholar/`. **The rules are those of a reference
  profile the owner named** (`user=0Vx_b04AAAAJ`): (1) the **name** is Latin and
  carries the person's own ORCID — «Name (ORCID 0000-…)», compared with
  `Staff.orcidId`; another spelling of the same iD is only advice; (2) the
  **description** line names the
  university (English or Ukrainian, a misspelling is NOT accepted) AND its ROR
  link `https://ror.org/01p07y544` — the country is advice; (3) the **verified email**
  is at `uhsp.edu.ua` and its **homepage** link is the person's page on the university
  site (`uhsp.edu.ua/personnel/…`) — the `Verified email at … - Homepage` line, its
  domain read as the first domain in it so the page language does not matter
  (owner, 2026-11-06). **Advice only:** the **latest article** from this year or the
  last (the MAX year of the page) — «if you have up-to-date publications, please add
  them» — and the **keywords** (the profile's interests). The h-index,
  citations and i10-index (all time and last 5 years) are recorded as `ok`
  checks and have NO threshold. The six `<td class="gsc_rsb_std">` cells are read
  BY POSITION, not by label (labels follow the page language); if the count is
  not six the result is a warning, never invented numbers. Redirects are NOT
  followed: to a login page means no such (or a private) profile, to `/sorry`,
  a 429 or a CAPTCHA body means Google blocked us. **Scholar has no API and
  blocks scripts**, so `gate.ts` spaces every request (~7 s + jitter — 2 s got us blocked, owner 2026-11-05 — however
  many people run at once) and, after a block, fails everything for 10 minutes
  instead of lengthening it. Verified against the reference profile and on
  four others against numbers read by hand.
- **The Scholar NAME check judges letters, not the word «ORCID»** (owner, 2026-11-09,
  `checkScholarName`). An ORCID iD anywhere in the name counts — with or without the
  word «ORCID», brackets, a link form, spaces or hyphens between the groups — and
  must equal `Staff.orcidId`. What is left after taking the iD, the word and the
  brackets out is judged by `latinKind`: «Ім’я не латиницею» (really not Latin) or
  «В імені кириличні літери, схожі на латинські» (a Cyrillic С in «ORСID»). Leftover
  digits are «ORCID записано неправильно», not a letters problem. Only the exact
  `(ORCID 0000-…)` spelling is the recommended form (advice otherwise). The popup
  shows the Cyrillic letters of a mixed name in bold red (`cyrillicRuns`,
  `CurrentValue` in `profile-check-details.tsx`); «Зараз» is `text-sm`.
- **The local Scholar fetcher** (`scholar-selenium/`, GITIGNORED — real people's pages
  inside). Scholar blocked the dev IP, and a block is per IP, so the pages are fetched by
  a visible Chrome on the owner's machine and judged by the app's own checker:
  `export_todo.ts` (who needs a check → `todo.json`; `--all`), `fetch_pages.py`
  (Selenium, `py` not `python`; 12–25 s gap; ONE CAPTCHA to solve by hand, then stops
  after 10 min; resumable `manifest.json`; never bypasses a CAPTCHA, no stealth),
  `import_pages.ts` (feeds the saved HTML to `createScholarChecker` through a fake
  `fetch` and `saveResult`; `--dry`), `fix_names.ts` (re-judges only the stored name
  check after a rule change). Selenium does NOT prevent a block — it only lets a human
  solve the CAPTCHA. 2026-11-09: 177 profiles fetched into `edurank_prod_20261106`
  (the owner's local copy); ~104 other Scholar rows are from older rules.
- **Requirements per platform, at a glance** (errors unless marked advice). ORCID: Latin
  name — the PUBLISHED name when the record has one (it is the bold name in ORCID's
  header; given + family then sit under it), otherwise given + family (owner,
  2026-11-23); ≥2 emails — a VERIFIED `@uhsp.edu.ua` and a personal one; links — the university
  page always, WoS ResearcherID / Scopus Author ID when the person gave those profiles (and
  equal to them), Scholar is advice; country UA; the university listed (EN or UK), ★ and
  current; a publication from this or last year; advice: keywords, education, professional
  activity, position/кафедра/start date. WoS and Scopus: profile exists, its ORCID is the
  person's own, name Latin, (current) organisation the university; h-index recorded, no
  threshold; Scopus needs the institutional token on prod. Scholar: as above, plus
  description (university + ROR), verified email `uhsp.edu.ua`, homepage
  `uhsp.edu.ua/personnel/…`; advice: recent article, keywords, country.
- **The ★ is read from ORCID's website JSON, not its public API** (owner,
  2026-11-04): `orcid.org/<id>/affiliationGroups.json`, an employment with
  `featured: true`. Checked against the rendered page on two profiles — one
  starred, one not — and they agree; `display-index` is NOT the star (matched in
  5 of 8). It is an undocumented endpoint, so any failure to read it leaves the
  star unknown and the check says «не вдалося перевірити», never «гаразд». No
  headless browser: the Python tool's Selenium was for this one bit.
