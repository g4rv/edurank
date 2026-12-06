/**
 * The year a work was published, read from its bibliographic description
 * (owner, 2026-12-02). The personal forms behind Рейтинг кафедри's publication
 * lines (6.x, 7.x, 9) ask no date — the year lives only in the ДСТУ / APA text a
 * person typed — so this reads it from there. A heuristic, which is why it says
 * how sure it is and the caller keeps what it cannot tell.
 *
 * Links, DOIs and ISBNs are cut out first: a DOI such as «10.31073/istnauka202603-05»
 * carries digits that are not a year, and a Scopus link carries an id.
 *
 * A year counts only where a publication's year STANDS (owner, 2026-12-03: the
 * first version hid works that merely had a year in the title): in brackets right
 * after the authors, or followed by the issue, volume, pages or the end of the
 * description. «…у 2025 році», «(2014–2024)» and «від 30.01.2025» are not one.
 */

export type YearBasis =
  /** a year in brackets right after the authors, «(2026)» — the APA way */
  | 'brackets'
  /** exactly one year standing where a publication's year stands («2025. № 3», «2025. С. 12») */
  | 'citation'
  /** years in the text, but none where a publication's year stands */
  | 'uncited'
  /** several publication years — cannot tell which */
  | 'several'
  /** no year at all */
  | 'none';

export interface PublicationYear {
  /** The year, or null when the text does not say */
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
// APA puts «(2026)» right after the authors; further in it is part of a title
const AUTHOR_BLOCK = 120;
// …and stands right after the last author's initials: «Kokhanets, P. (2026)», «Дуброва С.В. (2025)»
// (or after the issue number: «№ 16 (2025)»)
const AFTER_AUTHOR = /(?:\p{Lu}\p{Ll}?\.|№\s*\d+)\s*[,.]?\s*$/u;
// What follows a publication's year in a citation: the issue, volume, pages, the
// end of the description… A year in a TITLE is followed by none of these.
const CITED_AFTER =
  /^(?:\s*р\.?)?[\s.,;:–—-]*(?:№|No\b|Вип|Т\.|Том|Vol|С\.|C\.|P\.|pp\b|Section|Частина|Ч\.|Part\b|Issue|Категорія|Серія|журнал|EID|\d+\s*\(|\d+\s*(?:p|с|р)(?!\p{L})|[\s·.,;]*$)/iu;
// «від 30.01.2025» — an approval or protocol date, not the publication's year
const DATE_BEFORE = /\d{1,2}[./]\d{1,2}[./]$/;

export function publicationYearOf(text: string): PublicationYear {
  const clean = text.replace(URL, ' ').replace(DOI, ' ').replace(ISBN, ' ');

  const matches = [...clean.matchAll(YEAR)];
  const years = [...new Set(matches.map((m) => Number(m[0])))].sort((x, y) => x - y);

  const bracketed = [...clean.matchAll(BRACKETED)].filter(
    (m) => m.index < AUTHOR_BLOCK && AFTER_AUTHOR.test(clean.slice(0, m.index))
  );
  if (bracketed.length > 0) return { year: Number(bracketed[0][1]), years, basis: 'brackets' };

  const cited = [
    ...new Set(
      matches
        .filter(
          (m) =>
            !DATE_BEFORE.test(clean.slice(0, m.index)) && CITED_AFTER.test(clean.slice(m.index + 4))
        )
        .map((m) => Number(m[0]))
    ),
  ];
  if (cited.length === 1) return { year: cited[0], years, basis: 'citation' };
  if (years.length === 0) return { year: null, years, basis: 'none' };
  return { year: null, years, basis: cited.length === 0 ? 'uncited' : 'several' };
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
  // No single publication year: when the target is among the years the work may well
  // be this year's («2025/2026», a reprint) — never hide it
  return years.includes(target) ? 'keep' : 'unknown';
}
