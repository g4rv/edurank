import { describe, expect, it } from 'vitest';
import { EVIDENCE_FIELDS } from '../lib/rating/evidence-fields';
import { CODES_2_4, planProgrammeForm } from './rating-2-4-programmes-plan';

// Key order as jsonb may give it back
const old = [{ name: 'program', label: 'Освітня програма', kind: 'text' }];

describe('planProgrammeForm', () => {
  it.each(CODES_2_4)('gives %s the catalogue form, and is done the second time', (code) => {
    expect(planProgrammeForm({ code, evidenceFields: old })).toEqual({
      kind: 'update',
      evidenceFields: EVIDENCE_FIELDS[code],
    });
    expect(planProgrammeForm({ code, evidenceFields: EVIDENCE_FIELDS[code] })).toEqual({
      kind: 'done',
    });
  });

  it('refuses a form an admin reshaped, and a code that is not 2.4', () => {
    const reshaped = [...old, { kind: 'url', name: 'link', label: 'Посилання' }];
    expect(planProgrammeForm({ code: CODES_2_4[0], evidenceFields: reshaped }).kind).toBe(
      'unexpected'
    );
    expect(planProgrammeForm({ code: 'curriculum_update', evidenceFields: old }).kind).toBe(
      'unexpected'
    );
  });
});
