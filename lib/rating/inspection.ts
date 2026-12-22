// «Перегляд рейтингу» (owner, 2026-12-21): somebody who is neither ADMIN nor a
// division editor reads every НПП's entries and scores in the rating sections
// granted to them, in every year, and changes nothing. The first and only one
// is the проректор з наукової роботи, for Розділ 3 — a personal grant
// (`Staff.ratingInspectSections`), not a role: V2 redoes permissions.
//
// Everything here is pure; the reads are in `lib/queries/get-section-inspection.ts`
// and the gate in `lib/rating/inspection-access.ts`.

import { round2, sumScores } from '@/lib/round';

export const RATING_SECTIONS = [1, 2, 3, 4, 5] as const;

/** The sections a viewer inspects: ADMIN every one, anybody else their grant */
export function allowedSections(role: string, grant: readonly number[]): number[] {
  if (role === 'ADMIN') return [...RATING_SECTIONS];
  return [...new Set(grant)]
    .filter((n) => (RATING_SECTIONS as readonly number[]).includes(n))
    .sort((a, b) => a - b);
}

/** The section on screen: the one asked for when it is allowed, else the first */
export function pickSection(allowed: readonly number[], asked: unknown): number | null {
  const n = Number(asked);
  if (allowed.includes(n)) return n;
  return allowed[0] ?? null;
}

/**
 * «3» or «3,4» → [3, 4] for `pnpm db:rating-inspector --sections`. Anything
 * that is not a section number is refused rather than dropped: a typo should
 * stop the script, not quietly grant less.
 */
export function parseSectionList(text: string): number[] | { error: string } {
  const parts = text
    .split(/[,\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { error: 'не вказано жодного розділу' };
  const out: number[] = [];
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isInteger(n) || !(RATING_SECTIONS as readonly number[]).includes(n)) {
      return { error: `«${p}» — не номер розділу (1–5)` };
    }
    if (!out.includes(n)) out.push(n);
  }
  return out.sort((a, b) => a - b);
}

/** «Розділ 3, Розділ 4» — how a grant reads in the audit log and the script */
export function sectionListText(sections: readonly number[]): string {
  return sections.length === 0 ? 'нічого' : sections.map((n) => `Розділ ${n}`).join(', ');
}

/** One line of the section, light: enough to count and sum, no evidence */
export interface LightEntry {
  staffId: string;
  /** The indicator: its `ActivityType.id` in an open year, `itemNumber|label` in a closed one */
  indicatorKey: string;
  score: number;
  /** Counts toward the total — approved, of an active indicator */
  counted: boolean;
  /** A moderator discarded it. Not the same as `!counted`: a switched-off indicator counts nothing either */
  discarded: boolean;
}

export interface InspectionIndicator {
  key: string;
  itemNumber: string;
  label: string;
}

/** The person as the year's ranking has them — see `listRatings` */
export interface RankedPerson {
  id: string;
  name: string;
  department: string | null;
  faculty: string | null;
  partTimeDepartments: string[];
  /** The stored section scores, 1–5 */
  sections: number[];
}

export interface InspectedPerson {
  id: string;
  name: string;
  department: string | null;
  faculty: string | null;
  partTimeDepartments: string[];
  /** Their score in the section — or under the chosen indicator */
  score: number;
  /** Lines that count */
  entries: number;
  /** Lines a moderator discarded: shown, never counted */
  discarded: number;
}

export type InspectionSort = 'score' | 'name' | 'entries';

/**
 * The people column. Without an indicator it is everybody the year ranks, with
 * the section's STORED score — the figure the rating table and the Excel print,
 * so the two screens can never disagree. With one, only those who have a line
 * under it, scored by those lines.
 */
export function inspectedPeople(
  people: readonly RankedPerson[],
  entries: readonly LightEntry[],
  section: number,
  indicatorKey: string | null
): InspectedPerson[] {
  const byPerson = new Map<string, { score: number; entries: number; discarded: number }>();
  for (const e of entries) {
    if (indicatorKey && e.indicatorKey !== indicatorKey) continue;
    const s = byPerson.get(e.staffId) ?? { score: 0, entries: 0, discarded: 0 };
    if (e.counted) {
      s.entries += 1;
      s.score += e.score;
    } else if (e.discarded) s.discarded += 1;
    byPerson.set(e.staffId, s);
  }

  return people.flatMap((p) => {
    const mine = byPerson.get(p.id);
    if (indicatorKey && !mine) return [];
    return [
      {
        id: p.id,
        name: p.name,
        department: p.department,
        faculty: p.faculty,
        partTimeDepartments: p.partTimeDepartments,
        score: indicatorKey ? round2(mine?.score ?? 0) : (p.sections[section - 1] ?? 0),
        entries: mine?.entries ?? 0,
        discarded: mine?.discarded ?? 0,
      },
    ];
  });
}

/** Highest first for figures, A→Я for names; ties always fall back to the name */
export function sortPeople(
  rows: readonly InspectedPerson[],
  sort: InspectionSort,
  dir: 'asc' | 'desc'
): InspectedPerson[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const cmp =
      sort === 'name'
        ? a.name.localeCompare(b.name, 'uk')
        : sort === 'entries'
          ? a.entries - b.entries
          : a.score - b.score;
    return cmp === 0 ? a.name.localeCompare(b.name, 'uk') : sign * cmp;
  });
}

/**
 * The person's place in the section — by score, among everybody the year ranks,
 * whatever the list is filtered or sorted by. Equal scores share a place
 * («3-є із 312» for each of two people on the same points).
 */
export function sectionRank(
  people: readonly RankedPerson[],
  section: number,
  staffId: string
): { place: number; of: number } | null {
  const me = people.find((p) => p.id === staffId);
  if (!me) return null;
  const mine = me.sections[section - 1] ?? 0;
  const above = people.filter((p) => (p.sections[section - 1] ?? 0) > mine).length;
  return { place: above + 1, of: people.length };
}

/** Who comes before and after somebody in the list as it is on screen */
export function neighbours<T extends { id: string }>(
  list: readonly T[],
  id: string | null
): { prev: T | null; next: T | null; index: number } {
  const index = id ? list.findIndex((r) => r.id === id) : -1;
  if (index < 0) return { prev: null, next: null, index: -1 };
  return {
    prev: list[index - 1] ?? null,
    next: list[index + 1] ?? null,
    index,
  };
}

export interface IndicatorStat extends InspectionIndicator {
  /** Lines that count */
  entries: number;
  /** People with at least one line that counts */
  people: number;
  score: number;
}

/**
 * The section, indicator by indicator — what the overview lists before anybody
 * is chosen. Every indicator of the year, the empty ones included: «nobody
 * entered 3.14» is a finding too. Only people the year ranks are counted, so
 * the figures add up to the list beside them.
 */
export function indicatorStats(
  indicators: readonly InspectionIndicator[],
  entries: readonly LightEntry[],
  ranked: ReadonlySet<string>
): IndicatorStat[] {
  return indicators.map((ind) => {
    const mine = entries.filter(
      (e) => e.indicatorKey === ind.key && e.counted && ranked.has(e.staffId)
    );
    return {
      ...ind,
      entries: mine.length,
      people: new Set(mine.map((e) => e.staffId)).size,
      score: sumScores(mine.map((e) => e.score)),
    };
  });
}

/** One line in a person's section, ready to draw */
export interface InspectedEntry {
  id: string;
  indicatorKey: string;
  itemNumber: string;
  label: string;
  score: number;
  counted: boolean;
  /** A moderator discarded it — see `LightEntry` */
  discarded: boolean;
  /** 5.1 and its kind: no points, a mark */
  gating?: boolean;
  statusLabel: string;
  removeReason: string | null;
  /** «НПП», a division's short name, «З профілю» — null in a closed year's snapshot */
  source: string | null;
  /** When it was entered — null in a closed year's snapshot */
  date: string | null;
  /** Field by field; empty for a closed year, which keeps only the summary */
  items: InspectionItem[];
  summary: string;
}

export interface InspectionItem {
  label: string;
  value: string;
  /** An address that leaves the app — a link or a DOI */
  href?: string;
  multiline?: boolean;
  /** A stored document: its name only, never a way to open it */
  file?: boolean;
}

export interface EntryGroup {
  key: string;
  itemNumber: string;
  label: string;
  /** What counts under it */
  score: number;
  /** 5.1 and its kind: a mark, never a number */
  gating?: boolean;
  entries: InspectedEntry[];
}

/** A person's lines grouped by indicator, in the catalogue's order */
export function groupEntries(
  entries: readonly InspectedEntry[],
  compareItems: (a: string, b: string) => number
): EntryGroup[] {
  const groups = new Map<string, EntryGroup>();
  for (const e of entries) {
    const g = groups.get(e.indicatorKey) ?? {
      key: e.indicatorKey,
      itemNumber: e.itemNumber,
      label: e.label,
      score: 0,
      gating: e.gating,
      entries: [],
    };
    g.entries.push(e);
    if (e.counted) g.score = round2(g.score + e.score);
    groups.set(e.indicatorKey, g);
  }
  return [...groups.values()].sort(
    (a, b) => compareItems(a.itemNumber, b.itemNumber) || a.label.localeCompare(b.label, 'uk')
  );
}
