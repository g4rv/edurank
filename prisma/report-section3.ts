import 'dotenv/config';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { db } from '@/lib/db';
import { ON_ROSTER } from '@/lib/queries/roster';
import { RATED } from '@/lib/staff/external-part-timer';
import { listRatings } from '@/lib/queries/list-ratings';
import { listPublicationAudit, type PublicationRow } from '@/lib/queries/list-publication-audit';
import { fullStaffName } from '@/lib/staff-name';
import {
  byPlace,
  checkRows,
  groupWorks,
  textHash,
  type CheckEntry,
  type CheckFile,
  type DstuCheck,
  type FlaggedPair,
  type SourceFind,
  type Stage,
  type Work,
} from '@/lib/rating/publication-check';

// Розділ 3 of the rating, as files for the owner (2026-12-05). Reads the database
// and a verdicts file — the publication year and whether the description is usable,
// decided per entry by the year reader plus a read of every text — and writes:
//
//   1. Публікації розділу 3.xlsx       2026 | 2025 | без року або з неповним описом
//   2. Категорія А за авторами.xlsx    3.8, each article once with its authors | by author
//   3. Міжнародні проєкти.xlsx         3.1, 3.2, 3.3 (міжнародні), by participant
//   4. Рейтинг розділу 3.xlsx          ranking | by кафедра
//   5. Публікації до 2025.xlsx         who entered works older than 2025 | the ones the search dated so
//   6. Інші пункти розділу 3 — рік.xlsx  the dated points that are not publications
//   0. Звіт.html                       the summary
//
//   pnpm tsx prisma/report-section3.ts --verdicts <verdicts.json> --same <same.json> --out <dir>
//     [--found <found.json>]           the search outside for the works with no year
//     [--dstu <biblio-check.json>]     the ДСТУ check of the descriptions
//     [--check-file <publication-check.json>]  everything above in one file, for
//                                      /admin/publication-check (copy it to the app's folder)
//
// Every file names real people — keep the output out of git. Changes nothing.

const YEAR = 2026;
const PROJECT_CODES = ['intl_grant_won', 'intl_program_participation', 'intl_grant_application'];

type Page = 'p1' | 'p2' | 'p3' | 'old';
interface Verdict {
  year: number | null;
  note: string;
  bad: boolean;
  problems: string[];
  page: Page;
}

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const uk = (a: string, b: string) => a.localeCompare(b, 'uk');

/**
 * The owner's per-entry decisions for these reports (2026-12-06), kept in a
 * gitignored file because they name real people (`--overrides`, default
 * reports/section3-overrides.json; no file — no overrides):
 *   hidden       entries left out of every report, though they stay counted and
 *                stay on /admin/publication-check
 *   description  category A: the description written out in full, where the
 *                owner asked for the right one instead of what was entered
 *   doi          category A: the right DOI where an entry holds another article's
 *   notes        sections at the end of the summary about one person's entries
 */
interface Overrides {
  hidden: string[];
  /** sections added to the end of 0. Звіт.html: decisions about one person */
  notes: { title: string; text: string }[];
  description: Record<string, string>;
  doi: Record<string, string>;
}
const OVERRIDES_FILE = arg('--overrides') ?? 'reports/section3-overrides.json';
const OVERRIDES: Overrides = existsSync(OVERRIDES_FILE)
  ? {
      hidden: [],
      description: {},
      doi: {},
      notes: [],
      ...JSON.parse(readFileSync(OVERRIDES_FILE, 'utf8')),
    }
  : { hidden: [], description: {}, doi: {}, notes: [] };
const HIDDEN = new Set(OVERRIDES.hidden);
const CAT_A_DESCRIPTION = OVERRIDES.description;
const CAT_A_DOI = OVERRIDES.doi;
// …and without a number pasted from somebody's own list («35. Martyniuk…»)
const oneLine = (s: string) =>
  s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\d{1,3}\s*\.\s*(?=\p{L})/u, '');

// ---------- Excel helpers ----------

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFDCE6F2' },
};
const PREVIOUS_YEAR_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFF2CC' },
};
const GROUP_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF2F2F2' },
};
const FACULTY_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFD9D9D9' },
};

interface Col {
  header: string;
  width: number;
  wrap?: boolean;
}

function sheet(wb: ExcelJS.Workbook, name: string, cols: Col[], filter = true) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.header, width: c.width }));
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.eachCell((c) => (c.fill = HEADER_FILL));
  head.height = 30;
  if (filter) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

function addRow(ws: ExcelJS.Worksheet, cols: Col[], values: unknown[]) {
  const row = ws.addRow(values);
  row.alignment = { vertical: 'top' };
  cols.forEach((c, i) => {
    if (c.wrap) row.getCell(i + 1).alignment = { vertical: 'top', wrapText: true };
  });
  return row;
}

function groupRow(
  ws: ExcelJS.Worksheet,
  width: number,
  text: string,
  fill = GROUP_FILL,
  size = 11
) {
  const row = ws.addRow([text]);
  ws.mergeCells(row.number, 1, row.number, width);
  row.font = { bold: true, size };
  row.getCell(1).fill = fill;
  return row;
}

function link(url: string) {
  return /^https?:\/\//i.test(url) ? { text: url, hyperlink: url } : url;
}

function doiLink(doi: string) {
  const d = doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  return d ? { text: d, hyperlink: `https://doi.org/${d}` } : '';
}

// ---------- data ----------

async function optionLabels(codes: string[]) {
  const types = await db.activityType.findMany({
    where: { code: { in: codes }, template: { year: YEAR } },
    select: { code: true, itemNumber: true, label: true, evidenceFields: true },
  });
  const labels = new Map<string, Map<string, string>>();
  for (const t of types) {
    const fields = (t.evidenceFields ?? []) as {
      name: string;
      options?: { value: string; label: string }[];
    }[];
    const option = fields.find((f) => f.name === 'option');
    labels.set(t.code, new Map((option?.options ?? []).map((o) => [o.value, o.label])));
  }
  return { types, labels };
}

async function activitiesOf(codes: string[]) {
  return db.activity.findMany({
    where: {
      year: YEAR,
      status: 'APPROVED',
      activityType: { code: { in: codes }, template: { year: YEAR } },
      staff: { ...ON_ROSTER, ...RATED },
    },
    select: {
      id: true,
      evidence: true,
      score: true,
      activityType: { select: { code: true, itemNumber: true, label: true } },
      staff: {
        select: {
          id: true,
          lastName: true,
          firstName: true,
          patronymic: true,
          department: { select: { name: true, faculty: { select: { name: true } } } },
          partTimeDepartments: { select: { department: { select: { name: true } } }, take: 1 },
        },
      },
    },
  });
}

// ---------- files ----------

const PUB_COLS: Col[] = [
  { header: '№', width: 6 },
  { header: 'ПІБ', width: 30 },
  { header: 'Кафедра', width: 30, wrap: true },
  { header: 'Факультет', width: 26, wrap: true },
  { header: 'Пункт', width: 7 },
  { header: 'Бібліографічний опис', width: 80, wrap: true },
  { header: 'DOI', width: 24 },
  { header: 'Посилання', width: 30 },
  { header: 'Рік', width: 7 },
  { header: 'Бал', width: 8 },
];

function pubRow(r: PublicationRow, v: Verdict, n: number) {
  return [
    n,
    r.staffName,
    r.department,
    r.faculty,
    r.itemNumber,
    oneLine(r.bibliography),
    doiLink(r.doi),
    link(r.link),
    v.year ?? '—',
    r.score,
  ];
}

// ---------- one work, however many co-authors entered it ----------
// The rule lives in lib/rating/publication-check.ts, shared with /admin/publication-check.

interface SameFile {
  same: [string, string][];
  /** Pairs to look at: a DOI shared by two different articles, or a judge unsure */
  flagged: FlaggedPair[];
}

/**
 * The check as the app reads it (`publication-check.json`): every verdict, the
 * pairs, the search outside and the ДСТУ check in one file, keyed by entry. A
 * find belongs to the whole work, so every co-author's entry carries it.
 */
function checkFileOf(
  rows: PublicationRow[],
  verdicts: Record<string, Verdict>,
  same: SameFile,
  found: Found[],
  dstu: Record<string, DstuCheck>
): CheckFile {
  const entries: CheckFile['entries'] = Object.fromEntries(
    rows.map((r) => {
      const v = verdicts[r.activityId];
      const entry: CheckEntry = {
        hash: textHash(r.bibliography),
        year: v.year,
        stage: v.page,
        note: v.note,
        problems: v.bad ? v.problems : [],
      };
      if (dstu[r.activityId]) entry.dstu = dstu[r.activityId];
      return [r.activityId, entry];
    })
  );
  const file: CheckFile = {
    year: YEAR,
    createdAt: new Date().toISOString(),
    entries,
    same: same.same,
    flagged: same.flagged,
  };
  const works = groupWorks(checkRows(rows, file, YEAR), file, YEAR);
  for (const { key, ...find } of found) {
    const w = works.find((x) => x.members.some((m) => m.activityId === key));
    if (!w)
      throw new Error(`Знахідка ${key} не належить жодній роботі — перевірку треба повторити`);
    for (const m of w.members) entries[m.activityId].found = find;
  }
  return file;
}

const distinct = (xs: (string | number)[]) => [
  ...new Set(xs.filter((x) => x !== '' && x !== null)),
];

const WORK_COLS: Col[] = [
  { header: '№', width: 6 },
  { header: 'Бібліографічний опис', width: 80, wrap: true },
  { header: 'Автори з університету', width: 32, wrap: true },
  { header: 'Кафедра', width: 32, wrap: true },
  { header: 'Факультет', width: 26, wrap: true },
  { header: 'Пункт', width: 7 },
  { header: 'DOI', width: 24 },
  { header: 'Посилання', width: 30 },
  { header: 'Рік', width: 7 },
  { header: 'Бал (кожному)', width: 10 },
  { header: 'Примітка', width: 40, wrap: true },
];

function workRow(w: Work, verdicts: Record<string, Verdict>, n: number) {
  const best = w.best;
  const doi = w.members.map((m) => m.doi).find(Boolean) ?? '';
  const url = w.members.map((m) => m.link).find(Boolean) ?? '';
  return [
    n,
    oneLine(best.bibliography),
    distinct(w.members.map((m) => m.staffName)).join('\n'),
    distinct(w.members.map((m) => m.department)).join('\n'),
    distinct(w.members.map((m) => m.faculty)).join('\n'),
    distinct(w.members.map((m) => m.itemNumber)).join(', '),
    doiLink(doi),
    link(url),
    w.year ?? '—',
    distinct(w.members.map((m) => m.score)).join(' / '),
    w.notes.join('\n'),
  ];
}

function byFirstPlace(a: Work, b: Work) {
  return byPlace(a.members[0], b.members[0]);
}

function publicationsFile(works: Work[], verdicts: Record<string, Verdict>, searched: boolean) {
  const wb = new ExcelJS.Workbook();
  const pages: [Stage, string, string][] = [
    ['p1', `${YEAR}`, 'Примітка'],
    ['p2', `${YEAR - 1}`, 'Примітка'],
    ['p3', 'Без року або неповний опис', 'Що не так'],
  ];
  for (const [page, name, last] of pages) {
    // The third page also carries what the search outside found (section 7 of the report)
    const extra: Col[] =
      page === 'p3' && searched
        ? [
            { header: 'Рік за джерелом', width: 9 },
            { header: 'Знайдено (посилання)', width: 30 },
            { header: 'Виправлений опис', width: 80, wrap: true },
            { header: 'Результат пошуку', width: 40, wrap: true },
          ]
        : [];
    const cols = [
      ...WORK_COLS.map((c, i) => (i === WORK_COLS.length - 1 ? { ...c, header: last } : c)),
      ...extra,
    ];
    const ws = sheet(wb, name, cols);
    works
      .filter((w) => w.stage === page)
      .sort(byFirstPlace)
      .forEach((w, i) => {
        const f = w.found;
        const more = extra.length
          ? f?.found
            ? [
                f.year ?? '—',
                link(f.url ?? (f.doi ? `https://doi.org/${f.doi}` : '')),
                f.fixed ?? '',
                f.note,
              ]
            : ['—', '', '', f?.note ?? '']
          : [];
        addRow(ws, cols, [...workRow(w, verdicts, i + 1), ...more]);
      });
  }
  return wb;
}

const doiOfEntry = (m: PublicationRow) => CAT_A_DOI[m.activityId] ?? m.doi;
/** Q1 first, «відсутній» last */
const QUARTILE_ORDER = ['q1', 'q2', 'q3_4', 'none'];

async function categoryAFile(works: Work[]) {
  const { labels } = await optionLabels(['publication_cat_a']);
  const option = new Map(
    (await activitiesOf(['publication_cat_a'])).map((a) => [
      a.id,
      (a.evidence as Record<string, string>)?.option ?? '',
    ])
  );
  const quartile = (id: string) =>
    labels.get('publication_cat_a')?.get(option.get(id) ?? '') ?? option.get(id) ?? '';
  const rankOf = (id: string) => {
    const i = QUARTILE_ORDER.indexOf(option.get(id) ?? '');
    return i < 0 ? QUARTILE_ORDER.length : i;
  };
  const textOf = (m: PublicationRow) => CAT_A_DESCRIPTION[m.activityId] ?? oneLine(m.bibliography);

  // Works holding at least one 3.8 entry, with only their 3.8 authors; a co-author
  // who put the same article under another point is named in the note
  const catA = works
    .map((w) => {
      const own = w.members.filter((m) => m.itemNumber === '3.8');
      if (own.length === 0) return null;
      const elsewhere = w.members.filter((m) => m.itemNumber !== '3.8');
      const quartiles = distinct(own.map((m) => quartile(m.activityId))) as string[];
      const fixed = w.members.map((m) => CAT_A_DESCRIPTION[m.activityId]).find(Boolean);
      // What the entered text lacked (no year, a title alone…) — answered by a
      // description written out in full (owner, 2026-12-06)
      const gaps = new Set(
        w.members.filter((m) => m.why).flatMap((m) => [m.why, `${m.staffName}: ${m.why}`])
      );
      const notes = [
        ...w.notes.filter(
          (n) => !n.startsWith('Співавтори внесли в різні пункти') && !(fixed && gaps.has(n))
        ),
        ...elsewhere.map((m) => `${m.staffName} вніс(-ла) цю статтю в п. ${m.itemNumber}`),
        quartiles.length > 1 ? `Співавтори вказали різні квартилі: ${quartiles.join(', ')}` : '',
      ].filter(Boolean);
      // The best quartile its co-authors chose decides its place
      const rank = Math.min(...own.map((m) => rankOf(m.activityId)));
      // No year in the entry: the year the source search found (owner, 2026-12-06)
      const year = w.year ?? (w.found?.found ? w.found.year : null);
      return {
        ...w,
        members: own,
        notes,
        quartiles,
        rank,
        year,
        text: fixed ?? oneLine(w.best.bibliography),
      };
    })
    .filter((w): w is Work & { quartiles: string[]; rank: number; text: string } => w !== null);
  // By quartile, the previous year above the rating year inside each (owner,
  // 2026-12-06); a work with no year last
  const yearKey = (y: number | null) => y ?? 9999;
  catA.sort(
    (a, b) =>
      a.rank - b.rank ||
      yearKey(a.year) - yearKey(b.year) ||
      b.members.length - a.members.length ||
      uk(a.text, b.text)
  );
  /** A row of the previous year, painted yellow (owner, 2026-12-06) */
  const mark = (row: ExcelJS.Row, year: number | null | undefined) => {
    if (year === YEAR - 1)
      row.eachCell({ includeEmpty: true }, (c) => (c.fill = PREVIOUS_YEAR_FILL));
  };

  const wb = new ExcelJS.Workbook();
  const cols: Col[] = [
    { header: '№', width: 6 },
    { header: 'Бібліографічний опис', width: 80, wrap: true },
    { header: 'Автори з університету', width: 32, wrap: true },
    { header: 'Кафедра', width: 32, wrap: true },
    { header: 'Квартиль', width: 16 },
    { header: 'DOI', width: 26 },
    { header: 'Рік', width: 7 },
    { header: 'Примітка', width: 40, wrap: true },
  ];
  const ws = sheet(wb, 'Публікації', cols);
  catA.forEach((w, i) =>
    mark(
      addRow(ws, cols, [
        i + 1,
        w.text,
        distinct(w.members.map((m) => m.staffName)).join('\n'),
        distinct(w.members.map((m) => m.department)).join('\n'),
        w.quartiles.join(' / '),
        doiLink(w.members.map(doiOfEntry).find(Boolean) ?? ''),
        w.year ?? '—',
        w.notes.join('\n'),
      ]),
      w.year
    )
  );

  // …and by author, for whoever looks for one person
  const acols: Col[] = [
    { header: '№', width: 6 },
    { header: 'Бібліографічний опис', width: 90, wrap: true },
    { header: 'Квартиль', width: 18 },
    { header: 'DOI', width: 26 },
    { header: 'Рік', width: 7 },
  ];
  const bs = sheet(wb, 'За авторами', acols, false);
  const entries = catA.flatMap((w) => w.members);
  const yearOf = new Map(
    catA.flatMap((w) => w.members.map((m) => [m.activityId, w.year] as const))
  );
  const people = new Map<string, PublicationRow[]>();
  for (const m of entries) people.set(m.staffId, [...(people.get(m.staffId) ?? []), m]);
  const ordered = [...people.values()].sort((x, y) => uk(x[0].staffName, y[0].staffName));
  for (const list of ordered) {
    groupRow(
      bs,
      acols.length,
      `${list[0].staffName} — ${list[0].department} · публікацій: ${list.length}`
    );
    list
      .sort(
        (x, y) =>
          rankOf(x.activityId) - rankOf(y.activityId) ||
          yearKey(yearOf.get(x.activityId) ?? null) - yearKey(yearOf.get(y.activityId) ?? null) ||
          uk(textOf(x), textOf(y))
      )
      .forEach((m, i) =>
        mark(
          addRow(bs, acols, [
            i + 1,
            textOf(m),
            quartile(m.activityId),
            doiLink(doiOfEntry(m)),
            yearOf.get(m.activityId) ?? '—',
          ]),
          yearOf.get(m.activityId)
        )
      );
  }
  return {
    wb,
    people: ordered.length,
    entries: entries.length,
    works: catA.length,
    shared: catA
      .filter((w) => w.members.length > 1)
      .map((w) => ({ title: w.text, authors: w.members.map((m) => m.staffName) })),
  };
}

async function projectsFile() {
  const { labels } = await optionLabels(PROJECT_CODES);
  const rows = await activitiesOf(PROJECT_CODES);
  const cols: Col[] = [
    { header: '№', width: 6 },
    { header: 'Пункт', width: 7 },
    { header: 'Показник', width: 44, wrap: true },
    { header: 'Назва проєкту / програми', width: 70, wrap: true },
    { header: 'Роль', width: 34, wrap: true },
  ];
  const wb = new ExcelJS.Workbook();
  const ws = sheet(wb, 'Міжнародні проєкти', cols, false);
  const people = new Map<string, typeof rows>();
  for (const a of rows) people.set(a.staff.id, [...(people.get(a.staff.id) ?? []), a]);
  const ordered = [...people.values()].sort((x, y) =>
    uk(fullStaffName(x[0].staff), fullStaffName(y[0].staff))
  );
  for (const list of ordered) {
    const s = list[0].staff;
    list.sort((x, y) => uk(x.activityType.itemNumber, y.activityType.itemNumber));
    groupRow(ws, cols.length, `${fullStaffName(s)} — ${placeOf(s)} · записів: ${list.length}`);
    list.forEach((a, i) => {
      const ev = (a.evidence ?? {}) as Record<string, string>;
      addRow(ws, cols, [
        i + 1,
        a.activityType.itemNumber,
        a.activityType.label,
        oneLine(ev.title ?? ''),
        labels.get(a.activityType.code)?.get(ev.option) ?? '',
      ]);
    });
  }
  const projects = new Set(
    rows.map((a) => oneLine((a.evidence as Record<string, string>)?.title ?? '').toLowerCase())
  );
  return { wb, people: ordered.length, entries: rows.length, projects: projects.size };
}

async function ratingFile() {
  const facultyOf = new Map(
    (
      await db.department.findMany({ select: { name: true, faculty: { select: { name: true } } } })
    ).map((d) => [d.name, d.faculty.name])
  );
  const list = (await listRatings({ year: YEAR, sort: 's3', dir: 'desc' })).map((r) => {
    const place = r.department ?? r.partTimeDepartments[0] ?? 'Без кафедри';
    return {
      ...r,
      s3: r.sections[2],
      place,
      faculty: r.faculty ?? facultyOf.get(place) ?? null,
      // No main кафедра: they stand on the one that pays them as a сумісник
      partTimeOnly: !r.department && r.partTimeDepartments.length > 0,
    };
  });
  list.sort((a, b) => b.s3 - a.s3 || uk(a.name, b.name));
  const wb = new ExcelJS.Workbook();
  const cols: Col[] = [
    { header: 'Місце', width: 8 },
    { header: 'ПІБ', width: 34 },
    { header: 'Кафедра', width: 34, wrap: true },
    { header: 'Факультет', width: 30, wrap: true },
    { header: 'Бал розділу 3', width: 12 },
  ];
  const ws = sheet(wb, 'Рейтинг розділу 3', cols);
  list.forEach((r, i) =>
    addRow(ws, cols, [
      i + 1,
      r.name,
      r.place + (r.partTimeOnly ? ' (сумісник)' : ''),
      r.faculty ?? '',
      r.s3,
    ])
  );

  const dcols: Col[] = [
    { header: '№', width: 6 },
    { header: 'ПІБ', width: 36 },
    { header: 'Бал розділу 3', width: 14 },
  ];
  const ds = sheet(wb, 'За кафедрами', dcols, false);
  const depts = new Map<string, typeof list>();
  for (const r of list) depts.set(r.place, [...(depts.get(r.place) ?? []), r]);
  const faculties = new Map<string, string[]>();
  for (const [d, people] of depts) {
    const f = people.find((p) => p.faculty)?.faculty ?? 'Без факультету';
    faculties.set(f, [...(faculties.get(f) ?? []), d]);
  }
  for (const f of [...faculties.keys()].sort(uk)) {
    groupRow(ds, dcols.length, f, FACULTY_FILL, 13);
    for (const d of faculties.get(f)!.sort(uk)) {
      const people = depts.get(d)!;
      const sum = people.reduce((t, p) => t + p.s3, 0);
      groupRow(
        ds,
        dcols.length,
        `${d} · НПП: ${people.length} · сума: ${Math.round(sum * 100) / 100} · середній: ${Math.round((sum / people.length) * 100) / 100}`
      );
      people.forEach((p, i) =>
        addRow(ds, dcols, [i + 1, p.name + (p.partTimeOnly ? ' (сумісник)' : ''), p.s3])
      );
    }
  }
  return { wb, list };
}

/** «Відхилено», «Зараховано» or how many of each */
function stateOf(list: PublicationRow[]) {
  const off = list.filter((r) => r.removed).length;
  return off === list.length
    ? 'Відхилено'
    : off === 0
      ? 'Зараховано'
      : `Відхилено ${off} з ${list.length}`;
}

function oldFile(rows: PublicationRow[], verdicts: Record<string, Verdict>, works: Work[]) {
  // Counted or already declined: the list is of who ENTERED them
  const old = rows.filter((r) => verdicts[r.activityId]?.page === 'old');
  const wb = new ExcelJS.Workbook();
  const pcols: Col[] = [
    { header: '№', width: 6 },
    { header: 'ПІБ', width: 34 },
    { header: 'Кафедра', width: 34, wrap: true },
    { header: 'Факультет', width: 30, wrap: true },
    { header: 'Записів до 2025 р.', width: 12 },
    { header: 'Роки', width: 16 },
    { header: 'Бал за них', width: 10 },
    { header: 'Стан', width: 22, wrap: true },
  ];
  const ps = sheet(wb, 'Хто', pcols);
  const people = new Map<string, PublicationRow[]>();
  for (const r of old) people.set(r.staffId, [...(people.get(r.staffId) ?? []), r]);
  const ordered = [...people.values()].sort(
    (a, b) => b.length - a.length || uk(a[0].staffName, b[0].staffName)
  );
  ordered.forEach((list, i) => {
    const years = [...new Set(list.map((r) => verdicts[r.activityId].year))].sort().join(', ');
    addRow(ps, pcols, [
      i + 1,
      list[0].staffName,
      list[0].department,
      list[0].faculty,
      list.length,
      years,
      list.reduce((t, r) => t + r.score, 0),
      stateOf(list),
    ]);
  });
  const ecols: Col[] = [...PUB_COLS, { header: 'Стан', width: 14 }];
  const es = sheet(wb, 'Записи', ecols);
  old
    .sort(byPlace)
    .forEach((r, i) =>
      addRow(es, ecols, [
        ...pubRow(r, verdicts[r.activityId], i + 1),
        r.removed ? 'Відхилено' : 'Зараховано',
      ])
    );

  // Entered with no year, and the search outside found them older than the
  // previous year: not on the list above — the person did not write the year
  const foundOld = works
    .filter(
      (w) => w.stage === 'p3' && w.found?.found && w.found.year !== null && w.found.year < YEAR - 1
    )
    .sort(byFirstPlace);
  if (foundOld.length) {
    const fcols: Col[] = [
      { header: '№', width: 6 },
      { header: 'Автори з університету', width: 32, wrap: true },
      { header: 'Кафедра', width: 30, wrap: true },
      { header: 'Пункт', width: 7 },
      { header: 'Як внесено', width: 60, wrap: true },
      { header: 'Рік за джерелом', width: 10 },
      { header: 'Опис за джерелом', width: 60, wrap: true },
      { header: 'Джерело', width: 30 },
      { header: 'Надійність', width: 12 },
      { header: 'Бал (кожному)', width: 10 },
    ];
    const fs = sheet(wb, 'Рік знайдено в джерелах', fcols);
    const sure = { high: 'надійно', medium: 'імовірно', low: 'сумнівно' } as const;
    foundOld.forEach((w, i) => {
      const f = w.found!;
      addRow(fs, fcols, [
        i + 1,
        w.members.map((m) => m.staffName).join('\n'),
        distinct(w.members.map((m) => m.department)).join('\n'),
        distinct(w.members.map((m) => m.itemNumber)).join(', '),
        oneLine(w.best.bibliography),
        f.year,
        f.fixed ?? '',
        link(f.url ?? (f.doi ? `https://doi.org/${f.doi}` : '')),
        sure[f.confidence],
        distinct(w.members.map((m) => m.score)).join(' / '),
      ]);
    });
  }
  return {
    wb,
    people: ordered,
    entries: old.length,
    declined: old.filter((r) => r.removed).length,
    foundOld,
  };
}

// ---------- the other points of Розділ 3: the year of what was entered ----------

/**
 * Розділ 3's points that are not publications but carry a date, or name an event
 * whose year can be read (owner, 2026-12-05: «check if we didn't skip any»). The
 * year is the «Дата» field where the form has one; otherwise the latest year the
 * text names; otherwise the latest year in the link — the weakest, said so.
 * Not judged: 3.5 (a topic running for years), 3.13 (no date), 3.20 (a contract
 * in force, often signed years ago), and the points a division or the profile fills.
 */
const OTHER_POINTS = ['3.12', '3.14', '3.15', '3.16', '3.21', '3.22', '3.24', '3.27'];
const TEXT_FIELDS = [
  'title',
  'event',
  'topic',
  'candidate',
  'location',
  'organization',
  'basis',
  'registrationNumber',
  'certificateNumber',
];
const YEAR_RE = /(?<!\d)(19[89]\d|20[0-3]\d)(?!\d)/g;
// In an address a year stands alone («/2023/», «-2025»), never glued to letters («tmfv2016@…»)
const LINK_YEAR_RE = /(?<![\p{L}\d])(20[0-3]\d)(?![\p{L}\d])/gu;

type Bucket = 'old' | 'prev' | 'this' | 'future' | 'none';

async function otherPointsFile() {
  const acts = await db.activity.findMany({
    where: {
      year: YEAR,
      status: 'APPROVED',
      activityType: {
        itemNumber: { in: OTHER_POINTS },
        section: { number: 3 },
        template: { year: YEAR },
      },
      staff: { ...ON_ROSTER, ...RATED },
    },
    select: {
      id: true,
      evidence: true,
      score: true,
      createdAt: true,
      activityType: { select: { itemNumber: true, label: true } },
      staff: {
        select: {
          lastName: true,
          firstName: true,
          patronymic: true,
          department: { select: { name: true, faculty: { select: { name: true } } } },
          partTimeDepartments: {
            select: { department: { select: { name: true, faculty: { select: { name: true } } } } },
            take: 1,
          },
        },
      },
    },
  });
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' });
  const kyiv = (d: Date) => d.toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv' });
  const dmy = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.');
  const yearsIn = (s: string) => [...s.matchAll(YEAR_RE)].map((m) => Number(m[1]));
  const linkYears = (s: string) => [...s.matchAll(LINK_YEAR_RE)].map((m) => Number(m[1]));

  const rows = acts.map((a) => {
    const ev = (a.evidence ?? {}) as Record<string, unknown>;
    const str = (k: string) => (typeof ev[k] === 'string' ? (ev[k] as string).trim() : '');
    const what = TEXT_FIELDS.map(str).filter(Boolean).map(oneLine).join(' · ');
    const url = str('link') || str('mentionLink');
    const date = str('date');
    let year: number | null = null;
    let source = '';
    let shown = '';
    if (date) {
      year = Number(date.slice(0, 4));
      source = 'поле «Дата»';
      shown = dmy(date);
    } else if (yearsIn(what).length) {
      year = Math.max(...yearsIn(what));
      source = 'текст запису';
      shown = String(year);
    } else if (linkYears(url).length) {
      year = Math.max(...linkYears(url));
      source = 'лише посилання';
      shown = String(year);
    }
    const bucket: Bucket =
      year === null
        ? 'none'
        : year < YEAR - 1
          ? 'old'
          : year === YEAR - 1
            ? 'prev'
            : year === YEAR
              ? 'this'
              : 'future';
    const why =
      bucket === 'old'
        ? source === 'лише посилання'
          ? `Посилання веде на сторінку ${year} року — схоже, захід до ${YEAR - 1} р.`
          : `Рік ${year} — до ${YEAR - 1} р.`
        : bucket === 'future'
          ? `Рік ${year} — пізніше рейтингового`
          : date && date.slice(0, 10) > today
            ? `Дата ${dmy(date)} ще не настала`
            : '';
    const place = a.staff.department ?? a.staff.partTimeDepartments[0]?.department ?? null;
    return {
      id: a.id,
      name: fullStaffName(a.staff),
      department: place ? place.name + (a.staff.department ? '' : ' (сумісник)') : 'без кафедри',
      faculty: place?.faculty.name ?? '',
      item: a.activityType.itemNumber,
      indicator: a.activityType.label,
      what,
      url,
      year,
      shown,
      source,
      bucket,
      why,
      score: a.score,
      entered: kyiv(a.createdAt),
    };
  });
  const byItem = (a: { item: string }, b: { item: string }) =>
    Number(a.item.split('.')[1]) - Number(b.item.split('.')[1]);
  rows.sort(
    (a, b) =>
      byItem(a, b) ||
      uk(a.faculty, b.faculty) ||
      uk(a.department, b.department) ||
      uk(a.name, b.name)
  );

  const BUCKET_LABEL: Record<Bucket, string> = {
    old: `до ${YEAR - 1}`,
    prev: `${YEAR - 1}`,
    this: `${YEAR}`,
    future: `після ${YEAR}`,
    none: 'рік не вказано',
  };
  const wb = new ExcelJS.Workbook();

  // Overview, per point
  const ocols: Col[] = [
    { header: 'Пункт', width: 7 },
    { header: 'Показник', width: 56, wrap: true },
    { header: 'Записів', width: 9 },
    { header: `До ${YEAR - 1}`, width: 9 },
    { header: `${YEAR - 1}`, width: 9 },
    { header: `${YEAR}`, width: 9 },
    { header: `Після ${YEAR}`, width: 9 },
    { header: 'Рік не вказано', width: 11 },
    { header: 'Звідки рік', width: 30, wrap: true },
  ];
  const os = sheet(wb, 'Огляд', ocols, false);
  const points = [...new Set(rows.map((r) => r.item))].sort((a, b) =>
    byItem({ item: a }, { item: b })
  );
  const overview = points.map((p) => {
    const of = rows.filter((r) => r.item === p);
    const n = (b: Bucket) => of.filter((r) => r.bucket === b).length;
    const sources = distinct(of.map((r) => r.source)).join(', ');
    return [
      p,
      of[0].indicator,
      of.length,
      n('old'),
      n('prev'),
      n('this'),
      n('future'),
      n('none'),
      sources,
    ] as const;
  });
  overview.forEach((o) => addRow(os, ocols, [...o]));
  os.addRow([]);
  const notJudged = [
    'Не перевірялися: 3.5 (ініціативна тематика — триває роками), 3.13 (керівництво — без дати),',
    '3.20 (консультування — договір чинний, часто укладений давно), а також пункти, які вносять відділи або профіль',
    '(3.1–3.4, 3.17–3.19, 3.23, 3.26). Публікації (3.7–3.11) — у файлі 1.',
  ];
  for (const t of notJudged) os.addRow([t]).font = { italic: true, color: { argb: 'FF6B7280' } };

  const cols: Col[] = [
    { header: '№', width: 6 },
    { header: 'ПІБ', width: 30 },
    { header: 'Кафедра', width: 30, wrap: true },
    { header: 'Факультет', width: 24, wrap: true },
    { header: 'Пункт', width: 7 },
    { header: 'Що внесено', width: 70, wrap: true },
    { header: 'Дата / рік', width: 11 },
    { header: 'Звідки рік', width: 15 },
    { header: 'Посилання', width: 30 },
    { header: 'Бал', width: 8 },
    { header: 'Внесено', width: 11 },
    { header: 'Примітка', width: 40, wrap: true },
  ];
  const line = (r: (typeof rows)[number], i: number) => [
    i + 1,
    r.name,
    r.department,
    r.faculty,
    r.item,
    r.what,
    r.shown || '—',
    r.source || '—',
    link(r.url),
    r.score,
    r.entered,
    r.why,
  ];
  const tab = (name: string, list: typeof rows) => {
    const ws = sheet(wb, name, cols);
    list.forEach((r, i) => addRow(ws, cols, line(r, i)));
  };
  const check = rows.filter((r) => r.why);
  tab('Перевірити', check);
  tab(
    `${YEAR - 1} рік`,
    rows.filter((r) => r.bucket === 'prev')
  );
  tab(
    'Рік не вказано',
    rows.filter((r) => r.bucket === 'none')
  );
  const all = sheet(wb, 'Усі записи', [
    ...cols.slice(0, 7),
    { header: 'Рік — група', width: 13 },
    ...cols.slice(7),
  ]);
  rows.forEach((r, i) => {
    const l = line(r, i);
    addRow(
      all,
      [...cols.slice(0, 7), { header: '', width: 0 }, ...cols.slice(7)],
      [...l.slice(0, 7), BUCKET_LABEL[r.bucket], ...l.slice(7)]
    );
  });
  return { wb, rows, check, overview };
}

// ---------- the summary ----------

const esc = (s: string | number) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!
  );

/** «Іваненко Іван Іванович» → «Іваненко І. І.» */
function shortName(full: string) {
  const [last, ...rest] = full.split(/\s+/);
  return [last, ...rest.map((p) => `${p[0]}.`)].join(' ');
}

/** A link drawn as a link; `small` is a grey line under it */
/**
 * What a search outside found for a third-page publication (owner, 2026-12-05:
 * «search for details … check their year and if possible fix the description»).
 * Keyed by the work's first entry. Information only — nothing is written back.
 */
interface Found extends SourceFind {
  key: string;
}

function foundSection(works: Work[]) {
  const p3 = works.filter((w) => w.stage === 'p3').sort(byFirstPlace);
  const hits = p3.filter((w) => w.found?.found);
  const misses = p3.filter((w) => !w.found?.found);
  const byYear = (y: (n: number | null) => boolean) => hits.filter((w) => y(w.found!.year)).length;
  const old = hits.filter((w) => (w.found!.year ?? YEAR) < YEAR - 1);
  const authors = (w: Work) => distinct(w.members.map((m) => shortName(m.staffName))) as string[];
  const typed = (w: Work) => {
    const s = oneLine(w.best.bibliography);
    return s.length > 160 ? `${s.slice(0, 160)}…` : s;
  };
  const sure = { high: 'надійно', medium: 'імовірно', low: 'сумнівно' } as const;
  const linkOf = (f: SourceFind) => f.url ?? (f.doi ? `https://doi.org/${f.doi}` : '');
  return `<h2>7. Публікації без року або з неповним описом: пошук у джерелах</h2>
<p>Кожну з ${p3.length} публікацій третього аркуша шукали в джерелах: спершу за DOI (Crossref, doi.org), потім за назвою — на сайті журналу чи конференції. Збіг приймався, лише коли збігається назва й серед авторів є хтось із тих, хто вніс запис. Опис нижче складено лише з того, що видно в джерелі; чого там немає — не дописано. У базі нічого не змінено: виправлення вносить сам автор або адміністратор.</p>
<div class="cards">
<div class="card"><b>${hits.length}</b>знайдено з ${p3.length}</div>
<div class="card"><b>${byYear((y) => y === YEAR)}</b>насправді ${YEAR} року</div>
<div class="card"><b>${byYear((y) => y === YEAR - 1)}</b>насправді ${YEAR - 1} року</div>
<div class="card warn"><b>${old.length}</b>насправді до ${YEAR - 1} року</div>
</div>
${old.length ? `<div class="note"><b>Вийшли до ${YEAR - 1} року:</b> ${old.map((w) => `${authors(w).join(', ')} — ${w.found!.year}`).join('; ')}. Вони не в основному списку порушень (розділ 2), бо рік у записі не вказано, — а на окремому аркуші «Рік знайдено в джерелах» файлу 5. Вирішіть, чи додавати.</div>` : ''}
<p><b>Знайдено — ${hits.length}:</b></p>
${table(
  ['Автори', 'Рік', 'Виправлений опис', 'Джерело'],
  hits.map((w) => {
    const f = w.found!;
    return [
      authors(w),
      f.year ? String(f.year) : '—',
      { href: '', text: f.fixed ?? '(опис не складено)', small: `Було: ${typed(w)}\n${f.note}` },
      { href: linkOf(f), text: linkOf(f) ? 'відкрити' : '—', small: sure[f.confidence] },
    ];
  }),
  ['16%', '7%', '64%', '13%']
)}
${
  misses.length
    ? `<p><b>Не знайдено — ${misses.length}:</b></p>
${table(
  ['Автори', 'Як внесено', 'Що з’ясовано'],
  misses.map((w) => [authors(w), typed(w), w.found?.note ?? 'не перевірено']),
  ['18%', '50%', '32%']
)}`
    : ''
}`;
}

type Cell = string | number | string[] | { href: string; text: string; small?: string };

/**
 * A table of the report. Text wraps; a number stays on one line, right-aligned;
 * a list is one item per line. `widths` gives a column its share of the page.
 */
function table(head: string[], rows: Cell[][], widths: string[] = []) {
  const td = (c: Cell) =>
    typeof c === 'number'
      ? `<td class="num">${esc(c.toLocaleString('uk-UA', { maximumFractionDigits: 1 }))}</td>`
      : Array.isArray(c)
        ? `<td>${c.map(esc).join('<br>')}</td>`
        : typeof c === 'object'
          ? `<td>${c.href ? `<a href="${esc(c.href)}" target="_blank">${esc(c.text)}</a>` : esc(c.text)}${c.small ? `<div class="small">${esc(c.small)}</div>` : ''}</td>`
          : `<td>${esc(c)}</td>`;
  const cols = widths.length
    ? `<colgroup>${widths.map((w) => `<col style="width:${w}">`).join('')}</colgroup>`
    : '';
  return `<table>${cols}<thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map(td).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

async function main() {
  const verdictsFile = arg('--verdicts');
  const sameFile = arg('--same');
  const out = arg('--out');
  if (!verdictsFile || !sameFile || !out)
    throw new Error('Потрібні --verdicts <файл>, --same <файл> і --out <тека>');
  const verdicts = JSON.parse(readFileSync(verdictsFile, 'utf8')) as Record<string, Verdict>;
  const same = JSON.parse(readFileSync(sameFile, 'utf8')) as SameFile;
  const foundFile = arg('--found');
  const found = foundFile ? (JSON.parse(readFileSync(foundFile, 'utf8')) as Found[]) : [];
  // The ДСТУ check of the descriptions, by entry (biblio-check.json), when it ran
  const dstuFile = arg('--dstu');
  const dstu = dstuFile
    ? (JSON.parse(readFileSync(dstuFile, 'utf8')) as Record<string, DstuCheck>)
    : {};
  mkdirSync(out, { recursive: true });

  const allRows = await listPublicationAudit(YEAR);
  const unjudged = allRows.filter((r) => !verdicts[r.activityId]);
  if (unjudged.length)
    throw new Error(
      `Без вердикту: ${unjudged.length} записів (${unjudged
        .slice(0, 3)
        .map((r) => r.activityId)
        .join(', ')}…) — перевірку треба повторити`
    );

  const rows = allRows.filter((r) => !HIDDEN.has(r.activityId));
  const count = (p: Page) => rows.filter((r) => verdicts[r.activityId].page === p).length;

  // The check file is the app's: every entry, the hidden ones included
  const check = checkFileOf(allRows, verdicts, same, found, dstu);
  // For /admin/publication-check: the app reads this file from its own folder
  const checkOut = arg('--check-file');
  if (checkOut) {
    writeFileSync(checkOut, JSON.stringify(check));
    console.log(`Файл перевірки: ${checkOut}`);
  }
  // An entry before ${YEAR - 1} is one person's mistake: the works are the rest
  const works = groupWorks(checkRows(rows, check, YEAR), check, YEAR).filter(
    (w) => w.stage !== 'old'
  );
  // The third page, for a search outside: every description its co-authors typed
  const dump = arg('--dump-p3');
  if (dump) {
    const p3 = works
      .filter((w) => w.stage === 'p3')
      .map((w) => ({
        key: w.members[0].activityId,
        authors: distinct(w.members.map((m) => m.staffName)),
        item: distinct(w.members.map((m) => m.itemNumber)).join(', '),
        indicator: w.members[0].indicator,
        descriptions: distinct(w.members.map((m) => oneLine(m.bibliography))),
        doi: distinct(w.members.map((m) => m.doi)),
        link: distinct(w.members.map((m) => m.link)),
        problems: w.notes,
      }));
    writeFileSync(dump, JSON.stringify(p3, null, 1));
    console.log(`p3: ${p3.length} → ${dump}`);
    return;
  }
  const worksOn = (p: Stage) => works.filter((w) => w.stage === p).length;
  const coauthored = works.filter((w) => new Set(w.members.map((m) => m.staffId)).size > 1);
  const twice = works.filter(
    (w) => new Set(w.members.map((m) => m.staffId)).size < w.members.length
  );
  const wrongDoi = works.filter((w) => w.notes.some((n) => n.startsWith('Той самий DOI'))).length;
  await publicationsFile(works, verdicts, found.length > 0).xlsx.writeFile(
    path.join(out, '1. Публікації розділу 3.xlsx')
  );
  const catA = await categoryAFile(works);
  await catA.wb.xlsx.writeFile(path.join(out, '2. Категорія А за авторами.xlsx'));
  const proj = await projectsFile();
  await proj.wb.xlsx.writeFile(path.join(out, '3. Міжнародні проєкти за учасниками.xlsx'));
  const rating = await ratingFile();
  await rating.wb.xlsx.writeFile(path.join(out, '4. Рейтинг розділу 3.xlsx'));
  const old = oldFile(
    (await listPublicationAudit(YEAR, { withRemoved: true })).filter(
      (r) => !HIDDEN.has(r.activityId)
    ),
    verdicts,
    works
  );
  await old.wb.xlsx.writeFile(path.join(out, '5. Публікації до 2025 — порушення.xlsx'));
  const other = await otherPointsFile();
  await other.wb.xlsx.writeFile(path.join(out, '6. Інші пункти розділу 3 — рік.xlsx'));

  // per indicator, per page
  const items = [...new Set(rows.map((r) => r.itemNumber))].sort(
    (a, b) => Number(a.split('.')[1]) - Number(b.split('.')[1])
  );
  const perItem = items.map((it) => {
    const of = rows.filter((r) => r.itemNumber === it);
    const n = (p: Page) => of.filter((r) => verdicts[r.activityId].page === p).length;
    // One point may hold two indicators (3.7 UA / EU): name what they share
    const names = [...new Set(of.map((r) => r.indicator))];
    const name = names.length > 1 ? names[0].replace(/\s*\(.*\)\s*$/, '') : names[0];
    return [it, name.slice(0, 70), of.length, n('p1'), n('p2'), n('p3'), n('old')];
  });
  const problems = new Map<string, number>();
  for (const r of rows) {
    const v = verdicts[r.activityId];
    if (v.page !== 'p3') continue;
    const reasons = [
      v.year === null ? 'Немає року в описі або він суперечливий' : '',
      v.bad ? 'Неповний опис (немає джерела, лише назва тощо)' : '',
    ].filter(Boolean);
    for (const k of reasons) problems.set(k, (problems.get(k) ?? 0) + 1);
  }
  const top = rating.list.slice(0, 10).map((r, i) => [i + 1, r.name, r.place, r.s3]);
  const deptTotals = new Map<string, { sum: number; n: number }>();
  for (const r of rating.list) {
    const d = deptTotals.get(r.place) ?? { sum: 0, n: 0 };
    deptTotals.set(r.place, { sum: d.sum + r.s3, n: d.n + 1 });
  }
  const deptTop = [...deptTotals.entries()]
    .sort((a, b) => b[1].sum - a[1].sum)
    .slice(0, 10)
    .map(([d, t], i) => [i + 1, d, t.n, Math.round(t.sum), Math.round((t.sum / t.n) * 10) / 10]);
  const sum3 = rating.list.reduce((t, r) => t + r.s3, 0);
  const zero = rating.list.filter((r) => r.s3 === 0).length;
  const today = new Date().toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv' });

  const html = `<!DOCTYPE html><html lang="uk"><head><meta charset="utf-8"><title>Розділ 3 рейтингу ${YEAR} — звіт</title>
<style>
body{font-family:Segoe UI,Arial,sans-serif;max-width:960px;margin:32px auto;padding:0 24px;color:#1f2937;line-height:1.5}
h1{font-size:26px;margin-bottom:4px}h2{font-size:20px;margin-top:36px;border-bottom:2px solid #4472C4;padding-bottom:4px}
.sub{color:#6b7280;margin-top:0}.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:20px 0}
.card{border:1px solid #e5e7eb;border-radius:10px;padding:12px 14px}.card b{display:block;font-size:26px;color:#4472C4}
.card.warn b{color:#C00000}table{border-collapse:collapse;width:100%;margin:10px 0;font-size:14px}
th,td{border:1px solid #e5e7eb;padding:6px 8px;text-align:left;vertical-align:top}th{background:#eef3fb}
td.num{white-space:nowrap;text-align:right}th{white-space:nowrap}.note{background:#f9fafb;border-left:4px solid #4472C4;padding:10px 14px;margin:12px 0}
.small{color:#6b7280;font-size:12px;margin-top:4px;white-space:pre-line}a{color:#4472C4;word-break:break-all}code{background:#f3f4f6;padding:1px 4px;border-radius:4px}@media print{body{margin:0}}
</style></head><body>
<h1>Розділ 3 рейтингу ${YEAR}: публікації, проєкти, бали</h1>
<p class="sub">Станом на копію бази від ${today}. Враховано лише зараховані записи НПП, які зараз працюють.</p>

<div class="cards">
<div class="card"><b>${works.length}</b>публікацій у розділі 3 (${rows.length - count('old')} записів)</div>
<div class="card"><b>${worksOn('p1')}</b>${YEAR} року</div>
<div class="card"><b>${worksOn('p2')}</b>${YEAR - 1} року</div>
<div class="card warn"><b>${count('old')}</b>до ${YEAR - 1} року — від ${old.people.length} осіб</div>
</div>

<h2>1. Публікації за роком</h2>
<p>Рік береться з бібліографічного опису — там, де його ставлять у виданні (не з назви роботи, не з посилання чи DOI). Кожен опис прочитано ще раз окремо; де дві перевірки розійшлися, рішення прийнято вручну. </p>
<p><b>Кожна публікація — один раз.</b> Співавтори вносять ту саму статтю кожен окремо і пишуть її по-різному: інший стиль, порядок авторів, скорочена назва журналу, описка. Такі записи об’єднано в одну публікацію з усіма авторами — лише коли вони справді збігаються: однаковий текст, або назва, видання, рік, номер і сторінки звірені поелементно (зокрема для записів з однаковим DOI). Схожа назва сама по собі нічого не об’єднує. Із ${rows.length - count('old')} записів вийшло <b>${works.length} публікацій</b>; ${coauthored.length} з них мають кількох авторів з університету.${wrongDoi ? ` У ${wrongDoi} публікацій DOI збігається з DOI іншої статті — це позначено в «Примітці».` : ''}${twice.length ? ` <b>${twice.length} публікацій одна й та сама людина внесла двічі</b> (часто в різні пункти) — бали нараховано кожного разу; теж у «Примітці».` : ''}</p>
<p>Файл <code>1. Публікації розділу 3.xlsx</code>: аркуші «${YEAR}» (${worksOn('p1')}), «${YEAR - 1}» (${worksOn('p2')}), «Без року або неповний опис» (${worksOn('p3')}). Якщо співавтори вказали різні роки, публікація — на третьому аркуші. Таблиця нижче рахує <i>записи</i>.</p>
${table(['Пункт', 'Показник', 'Усього', `${YEAR}`, `${YEAR - 1}`, 'Без року / опис', `До ${YEAR - 1}`], perItem)}
<p><b>Без року або з неповним описом — ${count('p3')}:</b></p>
${table(['Причина', 'Записів'], [...problems.entries()])}
<div class="note">«Неповний опис» — лише серйозні вади: немає журналу чи збірника, лише назва або DOI, немає року, не публікація. Пунктуація та стиль ДСТУ/APA не оцінювалися.</div>

<h2>2. Публікації до ${YEAR - 1} року</h2>
<p>${old.entries} записів від ${old.people.length} осіб, разом ${old.people.flat().reduce((t, r) => t + r.score, 0)} балів. ${old.declined === old.entries ? 'Усі ці записи <b>відхилено</b> — бали знято, автор бачить причину; адміністратор може повернути запис на сторінці «Модерація».' : old.declined ? `Відхилено ${old.declined} з них; решта ще враховується.` : 'Ці записи поки <b>не відхилено</b> — бали ще враховуються.'} Файл <code>5. Публікації до 2025 — порушення.xlsx</code>.</p>
${table(
  ['ПІБ', 'Кафедра', 'Записів', 'Бал за них'],
  old.people.map((l) => [
    l[0].staffName,
    l[0].department,
    l.length,
    l.reduce((t, r) => t + r.score, 0),
  ])
)}

<h2>3. Публікації категорії «А» (Scopus / WoS)</h2>
<p><b>${catA.works} публікацій</b> від ${catA.people} авторів університету (без публікацій до ${YEAR - 1} р.). Співавтори, які внесли ту саму статтю кожен окремо, об’єднані: стаття рахується один раз, з усіма авторами. Разом внесено ${catA.entries} записів; ${catA.shared.length} статей мають кількох авторів з університету. Файл <code>2. Категорія А за авторами.xlsx</code>: аркуш «Публікації» — кожна стаття один раз, аркуш «За авторами» — кожен автор окремо.</p>
${table(
  ['Публікація', 'Автори з університету'],
  catA.shared
    .slice(0, 8)
    .map((w) => [
      w.title.length > 260 ? w.title.slice(0, 260) + '…' : w.title,
      [...new Set(w.authors)].map(shortName),
    ]),
  ['76%', '24%']
)}

<h2>4. Міжнародні проєкти</h2>
<p>Пункти 3.1 (виграний грант), 3.2 (участь у реалізації) і 3.3 (подання заявки на міжнародний грант): ${proj.entries} записів, ${proj.people} учасників, ${proj.projects} різних назв. Файл <code>3. Міжнародні проєкти за учасниками.xlsx</code>.</p>

<h2>5. Бали розділу 3</h2>
<p>${rating.list.length} НПП, сума ${Math.round(sum3).toLocaleString('uk-UA')} балів, середній ${Math.round(sum3 / rating.list.length).toLocaleString('uk-UA')}; без жодного бала — ${zero}. Файл <code>4. Рейтинг розділу 3.xlsx</code>: загальний список і за кафедрами.</p>
<p><b>Перші 10:</b></p>${table(['Місце', 'ПІБ', 'Кафедра', 'Бал'], top)}
<p><b>Кафедри з найбільшою сумою:</b></p>${table(['№', 'Кафедра', 'НПП', 'Сума', 'Середній'], deptTop)}

${OVERRIDES.notes
  .map(
    (n, i) => `<h2>${6 + i}. ${esc(n.title)}</h2>
<p>${esc(n.text)}</p>
`
  )
  .join('')}</body></html>`;
  const otherSection = `<h2>${found.length ? 8 : 7}. Інші пункти розділу 3: рік внесеного</h2>
<p>Усі ${rows.length} зарахованих записів з бібліографічним описом (пункти 3.7–3.11) є в перевірці — жоден не пропущено. Решта пунктів — не публікації, тому рік у них читається інакше: з поля «Дата», якщо воно є; інакше — найпізніший рік, названий у тексті; інакше — рік у посиланні (найслабша ознака). Не перевірялися 3.5, 3.13 і 3.20 (тема чи договір тривають роками або дати немає) та пункти, які вносять відділи. Файл <code>6. Інші пункти розділу 3 — рік.xlsx</code>: огляд, «Перевірити», «${YEAR - 1} рік», «Рік не вказано», усі записи.</p>
${table(
  [
    'Пункт',
    'Показник',
    'Записів',
    `До ${YEAR - 1}`,
    `${YEAR - 1}`,
    `${YEAR}`,
    `Після ${YEAR}`,
    'Без року',
  ],
  other.overview.map((o) => [o[0], o[1].slice(0, 70), o[2], o[3], o[4], o[5], o[6], o[7]])
)}
${
  other.check.length
    ? `<p><b>Перевірити — ${other.check.length}:</b></p>
${table(
  ['ПІБ', 'Пункт', 'Що внесено', 'Чому'],
  other.check.map((r) => [
    shortName(r.name),
    r.item,
    r.url
      ? { href: r.url, text: r.what.length > 200 ? `${r.what.slice(0, 200)}…` : r.what }
      : r.what.slice(0, 200),
    r.why,
  ]),
  ['16%', '7%', '52%', '25%']
)}`
    : ''
}
<div class="note">Записи з роком ${YEAR - 1} (${other.rows.filter((r) => r.bucket === 'prev').length}) не відхилено й не позначено — як і публікації ${YEAR - 1} року, вони на окремому аркуші для рішення. Без року — ${other.rows.filter((r) => r.bucket === 'none').length}, переважно конференції 3.21 / 3.22: щоб їх датувати, треба відкрити посилання.</div>`;
  const withFound = found.length
    ? html.replace('</body>', `${foundSection(works)}\n</body>`)
    : html;
  writeFileSync(
    path.join(out, '0. Звіт.html'),
    withFound.replace('</body>', `${otherSection}\n</body>`)
  );
  console.log(`Готово: ${out}`);
  console.log({
    works: works.length,
    worksP1: worksOn('p1'),
    worksP2: worksOn('p2'),
    worksP3: worksOn('p3'),
    coauthored: coauthored.length,
    twice: twice.length,
    wrongDoi,
    catAWorks: catA.works,
    publications: rows.length,
    p1: count('p1'),
    p2: count('p2'),
    p3: count('p3'),
    old: old.entries,
    catA: catA.entries,
    projects: proj.entries,
    rated: rating.list.length,
  });
}

main().finally(() => db.$disconnect());

/** The main кафедра, or the one a сумісник-only person stands on */
function placeOf(s: {
  department: { name: string } | null;
  partTimeDepartments: { department: { name: string } }[];
}) {
  return (
    s.department?.name ??
    (s.partTimeDepartments[0]
      ? `${s.partTimeDepartments[0].department.name} (сумісник)`
      : 'без кафедри')
  );
}
