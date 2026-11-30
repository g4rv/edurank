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
 * The link box and a PDF box after it, BOTH optional (owner, 2026-11-30: «make
 * 3.20 file not mandatory, add link field, also optional»). Takes the old form
 * (a required link) and the one the first version of this script wrote (the link
 * hidden as `legacy`, the PDF required).
 */
export function planForm(evidenceFields: unknown): FormPlan {
  const fields = evidenceFields as EvidenceField[];
  const link = fields.find((f) => f.name === LINK_FIELD);
  if (!link || link.kind !== 'url') return { kind: 'unexpected', reason: 'немає поля посилання' };
  const pdf = fields.find((f) => f.name === PDF_FIELD);
  if (pdf && pdf.kind !== 'file') return { kind: 'unexpected', reason: 'поле PDF іншого виду' };

  const linkDone = link.optional === true && !link.legacy;
  if (pdf && linkDone && pdf.optional === true) return { kind: 'done' };

  // Everything else on the link box stays as it is
  const { legacy: _legacy, ...rest } = link;
  const newLink: EvidenceField = { ...rest, optional: true };
  const newPdf = file(PDF_FIELD, pdf?.label ?? 'Підтвердний документ (PDF)', { optional: true });
  const next = fields
    .filter((f) => f.name !== PDF_FIELD)
    .flatMap((f) => (f.name === LINK_FIELD ? [newLink, newPdf] : [f]));
  return { kind: 'change', evidenceFields: next };
}
