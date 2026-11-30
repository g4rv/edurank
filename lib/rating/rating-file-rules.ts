import type { EvidenceField } from './evidence-fields';

/**
 * Rules for rating evidence files — 3.20's PDF (owner, 2026-11-30). Pure, no
 * database: the actions read the rows and ask these.
 *
 * One document is stored ONCE, whoever uploads it: colleagues on one contract
 * connect their entries to the same row (owner, 2026-11-28: «some people might use
 * same doc, so we need to reuse it»). What is refused is ONE person putting one
 * document on two entries of the same indicator row — the science plan's rule for
 * shared conference files. Another year is another indicator row, so a contract
 * that runs three years can prove each year's entry.
 */

/** An entry already holding the file */
export interface FileHolder {
  staffId: string;
  activityTypeId: string;
}

export type RatingFileProblem = 'SAME_PERSON';

export function ratingFileProblem(input: {
  staffId: string;
  activityTypeId: string;
  holders: readonly FileHolder[];
}): RatingFileProblem | null {
  const mine = input.holders.some(
    (h) => h.staffId === input.staffId && h.activityTypeId === input.activityTypeId
  );
  return mine ? 'SAME_PERSON' : null;
}

/**
 * Who opens the PDF (owner, 2026-11-30): a person whose entry holds it, ADMIN,
 * and a moderating division (ННВ). A head or a science deputy who reads the rating
 * sees the file name only — like diploma scans.
 */
export function mayOpenRatingFile(
  viewer: { staffId: string | null; isAdmin: boolean; moderates: boolean },
  holderStaffIds: readonly string[]
): boolean {
  if (viewer.isAdmin || viewer.moderates) return true;
  return viewer.staffId !== null && holderStaffIds.includes(viewer.staffId);
}

/** The file boxes of a form */
export function fileFieldsOf(fields: readonly EvidenceField[]) {
  return fields.filter((f): f is Extract<EvidenceField, { kind: 'file' }> => f.kind === 'file');
}

/** The message every refusal of a reused file gives — it names nobody else's entry */
export const SAME_FILE_MESSAGE =
  'Цей документ уже додано до іншого вашого запису за цим показником';
