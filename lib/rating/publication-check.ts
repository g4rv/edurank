import { createHash } from 'node:crypto';
import type { PublicationRow } from '@/lib/queries/list-publication-audit';

/**
 * The check of Розділ 3's publications (owner, 2026-12-05), read back into the
 * app. The check itself runs outside the app — every description read for its
 * year and completeness, co-authors' entries compared field by field, the ones
 * with no year searched for in Crossref and on the journals' sites — and leaves
 * ONE file (`publication-check.json`, written by `prisma/report-section3.ts
 * --check-file`). This module turns that file plus today's entries into what
 * `/admin/publication-check`, the report and the decline script show: the same
 * stage for an entry everywhere, and one work however many co-authors entered it.
 *
 * Pure — no database, no file system.
 */

/** p1 the rating year · p2 the year before · p3 no year or an unusable description · old before that */
export type Stage = 'p1' | 'p2' | 'p3' | 'old';

/** The ДСТУ 8302:2015 check of one description */
export interface DstuCheck {
  ok: boolean;
  problems: string[];
  suggested: string | null;
  confidence: 'high' | 'medium' | 'low';
  checkedWith: 'crossref' | 'text only';
}

/** What a search outside found for a work with no year (the same for every co-author) */
export interface SourceFind {
  found: boolean;
  confidence: 'high' | 'medium' | 'low';
  year: number | null;
  url: string | null;
  doi: string | null;
  /** The description as the source gives it — only what the source shows */
  fixed: string | null;
  note: string;
}

export interface CheckEntry {
  /** `textHash` of the description the check read: a different text was not checked */
  hash: string;
  year: number | null;
  stage: Stage;
  /** Why no year stands, when none does */
  note: string;
  /** What the description lacks, when it is unusable */
  problems: string[];
  dstu?: DstuCheck;
  found?: SourceFind;
}

export interface FlaggedPair {
  a: string;
  b: string;
  /** a DOI two different articles share, or a pair the comparison could not settle */
  kind: 'wrongDoi' | 'unsure';
  reason: string;
}

export interface CheckFile {
  year: number;
  createdAt: string;
  entries: Record<string, CheckEntry>;
  /** Pairs of entries judged to be ONE work */
  same: [string, string][];
  flagged: FlaggedPair[];
}

/** Whitespace does not make a description another one */
export function textHash(text: string): string {
  return createHash('sha1').update(text.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);
}

/**
 * checked — the description is the one the check read
 * fixed   — it was replaced by the check's corrected text
 * new     — entered after the check
 * changed — edited after the check
 * The last two are read by the automatic year reader alone.
 */
export type CheckState = 'checked' | 'fixed' | 'new' | 'changed';

export interface CheckedRow extends PublicationRow {
  stage: Stage;
  /** The publication year the stage stands on */
  stageYear: number | null;
  state: CheckState;
  /** Why the entry is on p3, in a sentence */
  why: string;
  entry: CheckEntry | null;
}

export function stageOfYear(year: number, ratingYear: number): Stage {
  if (year >= ratingYear) return 'p1';
  return year === ratingYear - 1 ? 'p2' : 'old';
}

const same = (a: string, b: string | null | undefined) =>
  !!b && a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

/** The automatic reader's answer, for an entry the check never read */
function automatic(
  r: PublicationRow,
  ratingYear: number
): Pick<CheckedRow, 'stage' | 'stageYear' | 'why'> {
  if (r.verdict === 'decline') return { stage: 'old', stageYear: r.year, why: '' };
  if (r.verdict === 'keep') return { stage: 'p1', stageYear: r.year ?? ratingYear, why: '' };
  if (r.year === ratingYear - 1) return { stage: 'p2', stageYear: r.year, why: '' };
  return { stage: 'p3', stageYear: null, why: r.reason };
}

function whyOf(e: CheckEntry) {
  return [...new Set([e.year === null ? e.note : '', ...e.problems].filter(Boolean))].join('; ');
}

export function checkRows(
  rows: PublicationRow[],
  file: CheckFile | null,
  ratingYear: number
): CheckedRow[] {
  return rows.map((r) => {
    const entry = file?.entries[r.activityId] ?? null;
    if (!entry) return { ...r, ...automatic(r, ratingYear), state: 'new', entry };
    if (textHash(r.bibliography) === entry.hash) {
      const why = entry.stage === 'p3' ? whyOf(entry) : '';
      return { ...r, stage: entry.stage, stageYear: entry.year, why, state: 'checked', entry };
    }
    // The source's own description put in: its year is the year
    if (entry.found?.found && entry.found.year && same(r.bibliography, entry.found.fixed)) {
      const stage = stageOfYear(entry.found.year, ratingYear);
      return { ...r, stage, stageYear: entry.found.year, why: '', state: 'fixed', entry };
    }
    // Only the form corrected (ДСТУ): the year is read again from the new text
    if (same(r.bibliography, entry.dstu?.suggested)) {
      return { ...r, ...automatic(r, ratingYear), state: 'fixed', entry };
    }
    return { ...r, ...automatic(r, ratingYear), state: 'changed', entry };
  });
}

// ---------- one work, however many co-authors entered it ----------

export interface Work {
  /** The first member's activity id */
  key: string;
  members: CheckedRow[];
  stage: Stage;
  year: number | null;
  notes: string[];
  /** What a search outside found, when it ran for this work */
  found: SourceFind | null;
  /** The description to show: a usable one, the fullest of them */
  best: CheckedRow;
}

const uk = (a: string, b: string) => a.localeCompare(b, 'uk');

export function byPlace(a: PublicationRow, b: PublicationRow) {
  return (
    uk(a.faculty, b.faculty) ||
    uk(a.department, b.department) ||
    uk(a.staffName, b.staffName) ||
    uk(a.itemNumber, b.itemNumber)
  );
}

function worksOf(ids: string[], pairs: [string, string][]): string[][] {
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (id: string): string => (parent.get(id) === id ? id : find(parent.get(id)!));
  for (const [a, b] of pairs) {
    if (!parent.has(a) || !parent.has(b)) continue;
    parent.set(find(b), find(a));
  }
  const groups = new Map<string, string[]>();
  for (const id of ids) groups.set(find(id), [...(groups.get(find(id)) ?? []), id]);
  return [...groups.values()];
}

function bestOf(members: CheckedRow[]) {
  const usable = members.filter((m) => m.stage !== 'p3');
  return [...(usable.length ? usable : members)].sort(
    (a, b) => b.bibliography.length - a.bibliography.length
  )[0];
}

/**
 * Which entries are ONE work (owner, 2026-12-05: «count as one job, combine
 * authors — only if they truly are the same»). Not decided here: the pairs come
 * from the check, each one either word-for-word the same text or compared field
 * by field and judged the same. A similar title alone never joins two entries.
 *
 * An entry of a year before the previous one stays alone: it is one person's
 * mistake, judged per person.
 */
export function groupWorks(
  rows: CheckedRow[],
  file: Pick<CheckFile, 'same' | 'flagged'> | null,
  ratingYear: number
): Work[] {
  const old = rows.filter((r) => r.stage === 'old');
  const live = rows.filter((r) => r.stage !== 'old');
  const byId = new Map(live.map((r) => [r.activityId, r]));

  const works: Work[] = worksOf(
    live.map((r) => r.activityId),
    file?.same ?? []
  ).map((ids) => {
    const members = ids.map((id) => byId.get(id)!).sort(byPlace);
    const good = members.filter((m) => m.stage === 'p1' || m.stage === 'p2');
    const years = [...new Set(good.map((m) => m.stageYear as number))].sort();
    const notes: string[] = [];
    let stage: Stage = 'p3';
    let year: number | null = null;
    if (years.length === 1) {
      year = years[0];
      stage = stageOfYear(year, ratingYear);
    } else if (years.length > 1) {
      notes.push(`Співавтори вказали різні роки: ${years.join(', ')}`);
    }
    for (const m of members) {
      if (m.stage === 'p3' && m.why)
        notes.push(members.length > 1 ? `${m.staffName}: ${m.why}` : m.why);
    }
    const items = [...new Set(members.map((m) => m.itemNumber))];
    if (items.length > 1) notes.push(`Співавтори внесли в різні пункти: ${items.join(', ')}`);
    // One person, the same work twice: paid twice
    const per = new Map<string, CheckedRow[]>();
    for (const m of members) per.set(m.staffId, [...(per.get(m.staffId) ?? []), m]);
    for (const own of per.values()) {
      if (own.length > 1) {
        notes.push(
          `${own[0].staffName} вніс(-ла) цю роботу ${own.length} рази (п. ${own.map((m) => m.itemNumber).join(', ')}) — бали нараховано кожного разу`
        );
      }
    }
    const found = members.map((m) => m.entry?.found).find(Boolean) ?? null;
    return {
      key: members[0].activityId,
      members,
      stage,
      year,
      notes,
      found,
      best: bestOf(members),
    };
  });

  // What a person should still look at: a DOI two different articles share, a pair the comparison could not settle
  const workOf = new Map(works.flatMap((w) => w.members.map((m) => [m.activityId, w] as const)));
  for (const f of file?.flagged ?? []) {
    const a = workOf.get(f.a);
    const b = workOf.get(f.b);
    if (!a || !b || a === b) continue;
    const other = (w: Work) => w.members.map((m) => m.staffName).join(', ');
    const text =
      f.kind === 'wrongDoi'
        ? (w: Work) => `Той самий DOI, що в іншої статті (${other(w)}) — перевірте DOI`
        : (w: Work) => `Можливо, та сама робота, що й у ${other(w)} — перевірте`;
    a.notes.push(text(b));
    b.notes.push(text(a));
  }
  for (const w of works) w.notes = [...new Set(w.notes)];

  const alone: Work[] = old.map((r) => ({
    key: r.activityId,
    members: [r],
    stage: 'old',
    year: r.stageYear,
    notes: [],
    found: r.entry?.found ?? null,
    best: r,
  }));
  return [...works, ...alone].sort((a, b) => byPlace(a.members[0], b.members[0]));
}
