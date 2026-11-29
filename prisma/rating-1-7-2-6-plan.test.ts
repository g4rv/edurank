import { describe, expect, it } from 'vitest';
import { SIMPLIFIED, planOption } from './rating-1-7-2-6-plan';

// A 1.7 row as production stores it before the change
function stored(code: string, overrides: Record<string, unknown> = {}) {
  const points =
    code === 'program_guarantor'
      ? { current: 100, accreditation: 1000 }
      : { current: 60, accreditation: 500 };
  return {
    code,
    coefficientNote:
      code === 'program_guarantor'
        ? 'на поточний навчальний рік (за умови реалізації ОП) — 100, на рік акредитації — 1000'
        : 'на поточний навчальний рік (за умови реалізації ОП) — 60, на рік акредитації — 500',
    scoring: { kind: 'SELECT' },
    evidenceFields: [
      {
        kind: 'select',
        name: 'option',
        label: 'Період',
        options: [
          {
            value: 'current_year',
            label: 'на поточний навчальний рік (за умови реалізації ОП)',
            points: points.current,
          },
          {
            value: 'accreditation_year',
            label: 'на рік акредитації',
            points: points.accreditation,
          },
        ],
      },
      { kind: 'text', name: 'program', label: 'Освітня програма' },
    ],
    ...overrides,
  };
}

type Field = { name: string; options?: { value: string; label: string; points: number }[] };
const optionsOf = (fields: unknown) =>
  (fields as Field[]).find((f) => f.name === 'option')!.options!;

describe('planOption', () => {
  it('gives the guarantor the simplified accreditation at 300, keeping the other options', () => {
    const plan = planOption(stored('program_guarantor'));
    expect(plan.kind).toBe('add');
    if (plan.kind !== 'add') return;
    const options = optionsOf(plan.data.evidenceFields);
    expect(options.map((o) => o.value)).toEqual(['current_year', 'accreditation_year', SIMPLIFIED]);
    expect(options[2]).toEqual({
      value: SIMPLIFIED,
      label: 'здійснення акредитації освітньої програми за спрощеною процедурою',
      points: 300,
    });
    expect(plan.points).toBe(300);
  });

  it('gives a group member 200', () => {
    const plan = planOption(stored('program_group_member'));
    expect(plan.kind === 'add' && plan.points).toBe(200);
  });

  it('keeps points an admin changed on the existing options', () => {
    const row = stored('program_guarantor');
    (row.evidenceFields[0] as { options: { points: number }[] }).options[1].points = 1200;
    const plan = planOption(row);
    expect(plan.kind === 'add' && optionsOf(plan.data.evidenceFields)[1].points).toBe(1200);
  });

  it('replaces the catalogue note but keeps one an admin wrote', () => {
    const fresh = planOption(stored('program_guarantor'));
    expect(fresh.kind === 'add' && fresh.data.coefficientNote).toContain(
      'спрощеною процедурою — 300'
    );

    const own = planOption(stored('program_guarantor', { coefficientNote: 'моя підказка' }));
    expect(own.kind === 'add' && own.data.coefficientNote).toBe('моя підказка');
    expect(own.kind === 'add' && own.keptNote).toBe(true);
  });

  it('does nothing to a row that already has the option', () => {
    const once = planOption(stored('program_guarantor'));
    if (once.kind !== 'add') throw new Error('expected add');
    expect(planOption(stored('program_guarantor', { ...once.data })).kind).toBe('done');
  });

  it('refuses a row whose form it does not recognise', () => {
    const plan = planOption(stored('program_guarantor', { scoring: { kind: 'FIXED' } }));
    expect(plan.kind).toBe('unexpected');
    const noSelect = planOption(stored('program_guarantor', { evidenceFields: [] }));
    expect(noSelect.kind).toBe('unexpected');
  });
});
