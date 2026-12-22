import { describe, expect, it } from 'vitest';
import { EVIDENCE_FIELDS } from '../lib/rating/evidence-fields';
import { planGroupSplit } from './rating-2-6-group-plan';

const old = [{ kind: 'text', name: 'specialty', label: 'Спеціальність' }];

describe('planGroupSplit', () => {
  it('moves the old one-box form to the level + programme, splits, and leaves the bulk dialog', () => {
    const plan = planGroupSplit({
      code: 'curriculum_update',
      evidenceFields: old,
      splitsAmongGroup: false,
      entityFirstEntry: true,
    });
    expect(plan).toEqual({
      kind: 'update',
      data: {
        evidenceFields: EVIDENCE_FIELDS.curriculum_update,
        splitsAmongGroup: true,
        entityFirstEntry: false,
      },
      formChanged: true,
    });
  });

  it('is done when the row already reads as the catalogue', () => {
    expect(
      planGroupSplit({
        code: 'curriculum_development',
        evidenceFields: EVIDENCE_FIELDS.curriculum_development,
        splitsAmongGroup: true,
        entityFirstEntry: false,
      })
    ).toEqual({ kind: 'done' });
  });

  it('is done when the database gave the keys back in its own order (jsonb)', () => {
    const reorder = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(reorder)
        : v && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v as Record<string, unknown>)
                .reverse()
                .map(([k, x]) => [k, reorder(x)])
            )
          : v;
    expect(
      planGroupSplit({
        code: 'curriculum_update',
        evidenceFields: reorder(EVIDENCE_FIELDS.curriculum_update),
        splitsAmongGroup: true,
        entityFirstEntry: false,
      })
    ).toEqual({ kind: 'done' });
  });

  it('refuses a form an admin reshaped, rather than overwrite it', () => {
    const plan = planGroupSplit({
      code: 'curriculum_update',
      evidenceFields: [...old, { kind: 'url', name: 'link', label: 'Посилання' }],
      splitsAmongGroup: false,
      entityFirstEntry: true,
    });
    expect(plan.kind).toBe('unexpected');
  });
});
