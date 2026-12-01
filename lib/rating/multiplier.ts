/**
 * ADMIN's multiplier on ONE rating entry (owner, 2026-12-01): «instead of
 * duplicating the same article details, link, name, position we would just set
 * a multiplier». ADMIN sets ×3 on Мисан's 3.19 «Б» entry, and only that entry
 * pays three times — not the indicator, not the person's other entries.
 *
 * `Activity.multiplier` (whole number, default 1) and `Activity.score` holds the
 * MULTIPLIED points, so every total, ranking, chart, Excel and closed-year
 * snapshot that adds up `score` follows with nothing else to change. The base
 * is `score ÷ multiplier` — exact, because the base has two decimals and the
 * multiplier is a whole number.
 *
 * Not on a profile-derived row (the sync rewrites those). Only ADMIN sees it.
 */

export const MAX_MULTIPLIER = 20;

/** `null` for a whole number from 1 to MAX_MULTIPLIER; the sentence otherwise */
export function multiplierProblem(n: number): string | null {
  if (!Number.isInteger(n) || n < 1 || n > MAX_MULTIPLIER) {
    return `Множник — ціле число від 1 до ${MAX_MULTIPLIER}`;
  }
  return null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Base points × multiplier, as stored in `score` */
export function multiplied(base: number, multiplier: number): number {
  return round2(base * multiplier);
}

/** A stored score moved from one multiplier to another */
export function rescored(score: number, from: number, to: number): number {
  return multiplied(round2(score / from), to);
}
