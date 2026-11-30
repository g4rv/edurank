import { file, type EvidenceField } from '../lib/rating/evidence-fields';

// What `db:rating-3-20-file` does to one 3.20 form — pure, so the tests drive it.

export const CODE = 'org_consulting';
export const PDF_FIELD = 'proofFile';
const LINK_FIELD = 'mentionLink';

export type FormPlan =
  | { kind: 'done' }
  | { kind: 'unexpected'; reason: string }
  | { kind: 'change'; evidenceFields: EvidenceField[] };

/**
 * The link box becomes `legacy` (kept, not drawn — owner: «dont drop URL col for
 * now, maybe we will revert»), and the PDF box is added after it, required.
 */
export function planForm(evidenceFields: unknown): FormPlan {
  const fields = evidenceFields as EvidenceField[];
  if (fields.some((f) => f.name === PDF_FIELD)) return { kind: 'done' };
  const link = fields.find((f) => f.name === LINK_FIELD);
  if (!link || link.kind !== 'url') return { kind: 'unexpected', reason: 'немає поля посилання' };
  const next: EvidenceField[] = fields.flatMap((f) =>
    f.name === LINK_FIELD
      ? [
          { ...link, legacy: true, optional: undefined },
          file(PDF_FIELD, 'Підтвердний документ (PDF)'),
        ]
      : [f]
  );
  // `optional: undefined` would be stored as a missing key — drop it outright
  for (const f of next) if ('optional' in f && f.optional === undefined) delete f.optional;
  return { kind: 'change', evidenceFields: next };
}
