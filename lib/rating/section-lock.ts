/**
 * Parts of an open rating year closed before the year itself (owner, 2026-12-01:
 * «section 3 closes sooner», and the department rating on its own date too).
 *
 * - A section: `RatingSection.lockedAt`. Nobody but ADMIN adds, deletes or
 *   discards an entry of it — the НПП, the divisions on «Дані відділу» and the
 *   moderators alike.
 * - Рейтинг кафедри: `RatingTemplate.departmentRatingLockedAt`. Only ADMIN saves
 *   a report.
 *
 * Set on `/admin/rating`. Closing the year closes everything anyway, whatever
 * these say; reopening it leaves them as they were.
 */

export interface LockableSection {
  number: number;
  lockedAt: Date | null;
}

/** `null` when this viewer may change entries of the section; the sentence otherwise */
export function sectionLockProblem(
  role: string | undefined,
  section: LockableSection | null | undefined
): string | null {
  if (!section?.lockedAt || role === 'ADMIN') return null;
  return `Розділ ${section.number} рейтингу закрито для змін. Зверніться до адміністратора.`;
}

/** `null` when this viewer may save a department report; the sentence otherwise */
export function departmentRatingLockProblem(
  role: string | undefined,
  lockedAt: Date | null | undefined
): string | null {
  if (!lockedAt || role === 'ADMIN') return null;
  return 'Рейтинг кафедри закрито для змін. Зверніться до адміністратора.';
}
