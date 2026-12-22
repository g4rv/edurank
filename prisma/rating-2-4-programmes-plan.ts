import { EVIDENCE_FIELDS } from '../lib/rating/evidence-fields';
import { same } from './rating-2-6-group-plan';

// What one 2.4 row becomes under `pnpm db:rating-2-4-programmes` (owner,
// 2026-12-22): the one «Освітня програма» text box takes the catalogue's form,
// level first. Anything an admin reshaped is refused, never overwritten. The
// field keeps its name `program`, so every saved entry keeps its text.

export const CODES_2_4 = [
  'accreditation_self_analysis',
  'edu_program_development',
  'edu_program_update',
];

export type ProgrammeFormPlan =
  | { kind: 'done' }
  | { kind: 'update'; evidenceFields: readonly unknown[] }
  | { kind: 'unexpected'; reason: string };

const OLD_FORM = [{ kind: 'text', name: 'program', label: 'Освітня програма' }];

export function planProgrammeForm(row: {
  code: string;
  evidenceFields: unknown;
}): ProgrammeFormPlan {
  const target = CODES_2_4.includes(row.code) ? EVIDENCE_FIELDS[row.code] : undefined;
  if (!target) return { kind: 'unexpected', reason: `невідомий код ${row.code}` };
  if (same(row.evidenceFields, target)) return { kind: 'done' };
  if (!same(row.evidenceFields, OLD_FORM)) {
    return {
      kind: 'unexpected',
      reason: 'форму змінено вручну — перевірте її на /admin/rating і перенесіть самі',
    };
  }
  return { kind: 'update', evidenceFields: target };
}
