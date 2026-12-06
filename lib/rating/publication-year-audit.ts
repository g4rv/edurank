import { publicationYearOf, type YearBasis } from '@/lib/department-rating/publication-year';

/**
 * Is a rating entry's publication from the rating year? (owner, 2026-12-03.)
 * Used by the decline script and by `/admin/publication-check`, so both judge
 * the same way. A work published before 2025 does not belong in the 2026
 * rating; 2025 is decided by a person, case by case (owner: some were agreed).
 *
 * **Decline only when sure.** The year is read from where a citation puts it
 * (`publicationYearOf`) — never from the title or a link. Anything that
 * disagrees with itself goes to REVIEW: a second year ≥ 2025 anywhere in the
 * text, a `publishedOn` date that contradicts the text, no year at all.
 */

export type AuditVerdict =
  /** clearly published before the previous year — discard */
  | 'decline'
  /** a person decides: 2025, no readable year, or the evidence disagrees */
  | 'review'
  /** the rating year (or later in the text) — leave it */
  | 'keep';

export interface AuditInput {
  bibliography: string;
  /** 3.11's «Дата публікації», `YYYY-MM-DD`, when the form has one */
  publishedOn?: string | null;
  /** The rating year (the template's), e.g. 2026 */
  ratingYear: number;
}

export interface AuditResult {
  verdict: AuditVerdict;
  /** The publication year read from the text, when one stands */
  year: number | null;
  /** Every year found in the text, ascending */
  years: number[];
  basis: YearBasis;
  /** Ukrainian, for the page and the report */
  reason: string;
}

function yearOfDate(value: string | null | undefined): number | null {
  const m = /^(\d{4})-\d{2}-\d{2}/.exec(value ?? '');
  return m ? Number(m[1]) : null;
}

export function auditPublication({
  bibliography,
  publishedOn,
  ratingYear,
}: AuditInput): AuditResult {
  const { year, years, basis } = publicationYearOf(bibliography);
  const dated = yearOfDate(publishedOn);
  const previous = ratingYear - 1;
  const base = { year, years, basis };

  if (year === null) {
    // No single year where a citation puts it. A «Дата публікації» of the
    // rating year still says the work is this year's.
    if (dated !== null && dated >= ratingYear) {
      return { ...base, verdict: 'keep', reason: `Дата публікації ${dated}` };
    }
    // Every year the text names is the rating year or later (an unusual layout:
    // «… 300 с. 2026 рік»): nothing suggests an old work, so nothing to decide
    if (years.length > 0 && Math.min(...years) >= ratingYear) {
      return { ...base, verdict: 'keep', reason: `Лише ${years.join(', ')} в описі` };
    }
    return {
      ...base,
      verdict: 'review',
      reason:
        basis === 'none'
          ? 'В описі немає року'
          : basis === 'several'
            ? `Кілька років в описі (${years.join(', ')})`
            : `Рік не стоїть там, де його пишуть у виданні (${years.join(', ')})`,
    };
  }

  if (year > ratingYear) {
    return { ...base, verdict: 'review', reason: `Рік ${year} — більший за рейтинговий` };
  }
  if (year >= ratingYear) return { ...base, verdict: 'keep', reason: `Рік ${year}` };
  if (year === previous) {
    return { ...base, verdict: 'review', reason: `Рік ${year} — вирішує адміністратор` };
  }

  // year < previous — old. Decline only when nothing else in the entry argues.
  const newer = years.filter((y) => y >= previous);
  if (newer.length > 0) {
    return {
      ...base,
      verdict: 'review',
      reason: `Рік ${year}, але в описі є й ${newer.join(', ')} — перевірте`,
    };
  }
  if (dated !== null && dated >= previous) {
    return {
      ...base,
      verdict: 'review',
      reason: `Рік ${year} в описі, але дата публікації ${dated}`,
    };
  }
  return { ...base, verdict: 'decline', reason: `Опубліковано ${year}` };
}

/** What the script writes as the discard reason, so the НПП knows why */
export function declineReason(year: number | null, ratingYear: number): string {
  return `Публікація ${year ?? ''} року не зараховується до рейтингу ${ratingYear}`.replace(
    '  ',
    ' '
  );
}
