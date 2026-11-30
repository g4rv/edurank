import { describe, expect, it } from 'vitest';
import { catalogueType } from '../lib/rating/db-specs';
import { computeScore } from '../lib/specs/scoring';
import { specProblems } from '../validations/activity-type-spec';
import { planEntry, planForm } from './rating-3-7-own-sheets-plan';

// The 2026 form as production holds it (before)
const before = {
  evidenceFields: [
    { kind: 'number', name: 'sheets', label: 'Друкованих аркушів', min: 0.1, decimals: 1 },
    {
      kind: 'number',
      name: 'coAuthors',
      label: 'Кількість співавторів',
      min: 1,
      int: true,
      optional: true,
    },
    { kind: 'isbn', name: 'isbn', label: 'ISBN' },
    { kind: 'text', name: 'bibliography', label: 'Бібліографічний опис', multiline: true },
  ],
  scoring: { kind: 'MULT', pageBased: true, minShare: 1.5 },
  coefficientNote: "балів × друковані аркуші / співавтори; обов'язково ISBN",
};

describe('planForm', () => {
  it('swaps co-authors for the own part, keeps the rest in order, and is coherent', () => {
    const plan = planForm(before);
    if (plan.kind !== 'change') throw new Error(plan.kind);
    expect(plan.evidenceFields.map((f) => f.name)).toEqual([
      'sheets',
      'ownSheets',
      'isbn',
      'bibliography',
    ]);
    expect(plan.evidenceFields[0].label).toBe('Обсяг усього видання (друк. арк.)');
    expect(plan.scoring).toEqual({ kind: 'MULT', pageBased: true, minShare: 1.5, ownShare: true });
    expect(plan.coefficientNote).toBe("балів × мій обсяг (друк. арк.); обов'язково ISBN");
    expect(specProblems(plan.evidenceFields, plan.scoring)).toEqual([]);
    // The same form the catalogue builds for a new year
    expect(plan.evidenceFields.slice(0, 2)).toEqual(
      catalogueType('monograph_ua').evidenceFields.slice(0, 2)
    );
  });

  it('does nothing the second time', () => {
    const plan = planForm(before);
    if (plan.kind !== 'change') throw new Error(plan.kind);
    expect(planForm(plan).kind).toBe('done');
  });

  it('keeps an admin note it does not recognise', () => {
    const plan = planForm({ ...before, coefficientNote: 'своє' });
    expect(plan.kind === 'change' && plan.coefficientNote).toBe('своє');
  });
});

describe('planEntry', () => {
  const type = () => {
    const plan = planForm(before);
    if (plan.kind !== 'change') throw new Error(plan.kind);
    return { code: 'monograph_eu', coefficient: 300, ...plan };
  };

  it('moves a chapter typed as the book: score unchanged', () => {
    const old = { sheets: 3.3, coAuthors: 2, isbn: 'x', bibliography: 'Опис' };
    const plan = planEntry(old, 6.1);
    if (plan.kind !== 'change') throw new Error(plan.kind);
    expect(plan.evidence).toEqual({ sheets: 6.1, ownSheets: 1.7, isbn: 'x', bibliography: 'Опис' });
    expect(computeScore(type(), plan.evidence).score).toBe(computeScore(type(), old).score);
    expect(computeScore(type(), plan.evidence).score).toBe(510);
  });

  it('moves any other entry with the book as typed: same score', () => {
    const old = { sheets: 12.5, coAuthors: 7, isbn: 'x', bibliography: 'Опис' };
    const plan = planEntry(old);
    if (plan.kind !== 'change') throw new Error(plan.kind);
    expect(plan.evidence).toEqual({
      sheets: 12.5,
      ownSheets: 1.8,
      isbn: 'x',
      bibliography: 'Опис',
    });
    expect(computeScore(type(), plan.evidence).score).toBe(computeScore(type(), old).score);
    const sole = planEntry({ sheets: 3.4, bibliography: 'Опис' });
    expect(sole.kind === 'change' && sole.evidence).toEqual({
      sheets: 3.4,
      ownSheets: 3.4,
      bibliography: 'Опис',
    });
  });

  it('skips an entry already moved, and refuses an own part above the book', () => {
    expect(planEntry({ sheets: 12.5, ownSheets: 1.7 }, 12.5).kind).toBe('done');
    expect(planEntry({ sheets: 8 }, 6.1).kind).toBe('unexpected');
  });

  it('gives an accepted chapter already in two boxes its book size — score unchanged', () => {
    // Борисова re-entered her chapter on 27 Nov; the first run moved it as typed
    const moved = { sheets: 1.7, ownSheets: 1.7, bibliography: 'Опис' };
    const plan = planEntry(moved, 21.3);
    if (plan.kind !== 'change') throw new Error(plan.kind);
    expect(plan.evidence).toEqual({ sheets: 21.3, ownSheets: 1.7, bibliography: 'Опис' });
    expect(computeScore(type(), plan.evidence).score).toBe(computeScore(type(), moved).score);
    expect(planEntry({ sheets: 21.3, ownSheets: 1.7 }, 21.3).kind).toBe('done');
  });
});
