/**
 * The year a work was published, read from its bibliographic description
 * (owner, 2026-12-02). The personal forms behind Рейтинг кафедри's publication
 * lines (6.x, 7.x, 9) ask no date — the year lives only in the ДСТУ / APA text a
 * person typed — so this reads it from there. A heuristic, which is why it says
 * how sure it is and the caller keeps what it cannot tell.
 *
 * Links, DOIs and ISBNs are cut out first: a DOI such as «10.31073/istnauka202603-05»
 * carries digits that are not a year, and a Scopus link carries an id.
 */

export type YearBasis =
  /** a year in brackets, «(2026)» — the APA way, taken as THE year */
  | 'brackets'
  /** exactly one year in the text */
  | 'single'
  /** several different years and none in brackets — cannot tell which */
  | 'several'
  /** no year at all */
  | 'none';

export interface PublicationYear {
  /** The year, or null when the text does not say (basis `several` / `none`) */
  year: number | null;
  /** Every distinct year found, ascending */
  years: number[];
  basis: YearBasis;
}

const URL = /(?:https?:\/\/|www\.)\S+/gi;
const DOI = /\b10\.\d{4,9}\/\S+/gi;
const ISBN = /\bISBN[\s:]*[\d\-–Xx]{10,17}/gi;
// A year may touch a letter («Editorial2026», «2026р.»), never a digit
const YEAR = /(?<!\d)(?:19|20)\d{2}(?!\d)/g;
const BRACKETED = /\(\s*((?:19|20)\d{2})\s*[a-zа-яіїє]?\s*\)/giu;

export function publicationYearOf(text: string): PublicationYear {
  const clean = text.replace(URL, ' ').replace(DOI, ' ').replace(ISBN, ' ');

  const bracketed = [...clean.matchAll(BRACKETED)].map((m) => Number(m[1]));
  const years = [...new Set([...clean.matchAll(YEAR)].map((m) => Number(m[0])))].sort(
    (a, b) => a - b
  );

  if (bracketed.length > 0) {
    // The first bracketed year is the publication's: «(2026)» after the authors.
    // A later «(2019)» may be a cited work's.
    return { year: bracketed[0], years, basis: 'brackets' };
  }
  if (years.length === 1) return { year: years[0], years, basis: 'single' };
  if (years.length === 0) return { year: null, years, basis: 'none' };
  return { year: null, years, basis: 'several' };
}

/** What a script does with a work, given the year it must have been published in */
export type YearVerdict =
  /** published in `target` — leave it */
  | 'keep'
  /** published in another year — take it out */
  | 'old'
  /** the text does not name one year — leave it, and say so */
  | 'unknown';

export function verdictFor(text: string, target: number): YearVerdict {
  const { year, years } = publicationYearOf(text);
  if (year !== null) {
    if (year === target) return 'keep';
    // A year AFTER the target is a typo («2028»), not an old work — a person decides
    return year < target ? 'old' : 'unknown';
  }
  // Several years and none in brackets: when the target is among them the work
  // may well be this year's («2025/2026», a reprint) — never hide it
  return years.length > 0 && years.includes(target) ? 'keep' : 'unknown';
}
