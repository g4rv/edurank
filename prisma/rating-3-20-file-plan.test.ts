import { describe, expect, it } from 'vitest';
import { catalogueType } from '../lib/rating/db-specs';
import { evidenceFieldSpecSchema, specProblems } from '../validations/activity-type-spec';
import { planForm } from './rating-3-20-file-plan';

// The 2026 form as production holds it (before)
const before = [
  { kind: 'text', name: 'organization', label: 'Назва установи / організації' },
  { kind: 'text', name: 'basis', label: 'Договір / підстава', optional: true },
  { kind: 'url', name: 'mentionLink', label: 'Посилання на підтвердження' },
];

describe('planForm (3.20, owner 2026-11-30)', () => {
  it('keeps the link as a legacy box and adds the PDF — the catalogue form', () => {
    const plan = planForm(before);
    if (plan.kind !== 'change') throw new Error(plan.kind);
    expect(plan.evidenceFields).toEqual(catalogueType('org_consulting').evidenceFields);
    expect(evidenceFieldSpecSchema.array().safeParse(plan.evidenceFields).success).toBe(true);
    expect(specProblems(plan.evidenceFields, { kind: 'FIXED' })).toEqual([]);
  });

  it('does nothing the second time', () => {
    const plan = planForm(before);
    if (plan.kind !== 'change') throw new Error(plan.kind);
    expect(planForm(plan.evidenceFields).kind).toBe('done');
  });

  it('leaves a form it does not recognise alone', () => {
    expect(planForm([{ kind: 'text', name: 'x', label: 'x' }]).kind).toBe('unexpected');
  });
});
