import { describe, expect, it } from 'vitest';
import { catalogueType, dbSpecs } from '../lib/rating/db-specs';
import { ACTIVITY_TYPES_2026 } from '../lib/rating/activity-types';
import { evidenceFieldSpecSchema, specProblems } from '../validations/activity-type-spec';
import { planEntry, planType } from './rating-3-12-role-plan';

// The 2026 form and links as production holds them (before)
const before = {
  evidenceFields: [
    {
      kind: 'select',
      name: 'option',
      label: 'Ступінь',
      options: [
        { label: 'доктор наук', value: 'doctor', points: 500 },
        { label: 'кандидат наук (PhD)', value: 'phd', points: 300 },
      ],
    },
    { kind: 'text', name: 'candidate', label: 'ПІБ здобувача' },
    { kind: 'text', name: 'topic', label: 'Тема дисертації' },
    { kind: 'date', name: 'date', label: 'Дата захисту', optional: true },
  ],
  licencePositions: [{ position: 6 }],
};

describe('planType (3.12, owner 2026-11-30)', () => {
  it('puts «Моя роль» first and links п.6 to the supervisor — the catalogue form', () => {
    const plan = planType(before);
    if (plan.kind !== 'change') throw new Error(plan.kind);
    expect(plan.evidenceFields[0]).toEqual(catalogueType('defense_supervision').evidenceFields[0]);
    expect(plan.evidenceFields.slice(1)).toEqual(before.evidenceFields);
    expect(plan.licencePositions).toEqual(
      dbSpecs(ACTIVITY_TYPES_2026.find((d) => d.code === 'defense_supervision')!).licencePositions
    );
    expect(evidenceFieldSpecSchema.array().safeParse(plan.evidenceFields).success).toBe(true);
    expect(specProblems(plan.evidenceFields, { kind: 'SELECT' })).toEqual([]);
  });

  it('does nothing the second time', () => {
    const plan = planType(before);
    if (plan.kind !== 'change') throw new Error(plan.kind);
    expect(planType(plan).kind).toBe('done');
  });
});

describe('planEntry — who entered whom (owner: «ones who entered themselves are defenders»)', () => {
  it('reads an entry naming the person themselves as the defender', () => {
    expect(planEntry({ candidate: 'Сіропол Володимир Олександрович' }, 'Сіропол')).toEqual({
      kind: 'change',
      role: 'defender',
    });
    expect(planEntry({ candidate: 'сіропол в. о.' }, 'Сіропол')).toEqual({
      kind: 'change',
      role: 'defender',
    });
  });

  it('reads anybody else as the supervisor', () => {
    expect(planEntry({ candidate: 'Петренко О. І.' }, 'Сіропол')).toEqual({
      kind: 'change',
      role: 'supervisor',
    });
  });

  it('leaves an entry that already has a role', () => {
    expect(planEntry({ role: 'defender', candidate: 'Петренко' }, 'Сіропол').kind).toBe('done');
  });
});
