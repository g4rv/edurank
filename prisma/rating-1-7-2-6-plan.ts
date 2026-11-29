import { ACTIVITY_TYPES_2026 } from '../lib/rating/activity-types';
import { dbSpecs } from '../lib/rating/db-specs';
import type { EvidenceField } from '../lib/rating/evidence-fields';
import { evidenceFieldsSpecSchema, specProblems } from '../validations/activity-type-spec';

// The pure half of `db:rating-1-7-2-6` — what one stored 1.7 row becomes. No
// database here, so it is tested on its own.
//
// Rating 1.7 (both rows: гарант, член групи) gains a third «Період»: «здійснення
// акредитації освітньої програми за спрощеною процедурою» — 300 for the гарант,
// 200 for a member (owner, 2026-11-26). The two options already there keep their
// stored points, an admin may have changed them. The words and points of the new
// one come from the catalogue, the one source both a seeded database and this
// script read.

export const SIMPLIFIED = 'simplified_accreditation';
export const OPTION_CODES = ['program_guarantor', 'program_group_member'] as const;

/** The catalogue's notes before this change — replaced only while still exactly these */
const OLD_NOTES: Record<string, string> = {
  program_guarantor:
    'на поточний навчальний рік (за умови реалізації ОП) — 100, на рік акредитації — 1000',
  program_group_member:
    'на поточний навчальний рік (за умови реалізації ОП) — 60, на рік акредитації — 500',
};

export interface StoredType {
  code: string;
  coefficientNote: string | null;
  evidenceFields: unknown;
  scoring: unknown;
}

export interface Addition {
  coefficientNote: string | null;
  evidenceFields: EvidenceField[];
}

export type Plan =
  | { kind: 'done' }
  | { kind: 'unexpected'; reason: string }
  | { kind: 'add'; points: number; keptNote: boolean; data: Addition };

function catalogueOption(code: string) {
  const def = ACTIVITY_TYPES_2026.find((d) => d.code === code);
  if (!def) throw new Error(`${code}: not in the catalogue`);
  const specs = dbSpecs(def);
  const select = specs.evidenceFields.find((f) => f.name === 'option');
  const option =
    select?.kind === 'select' ? select.options.find((o) => o.value === SIMPLIFIED) : null;
  if (!option || option.points === undefined) {
    throw new Error(`${code}: the catalogue has no ${SIMPLIFIED} with points`);
  }
  return { option, note: def.coefficientNote ?? null };
}

export function planOption(row: StoredType): Plan {
  const scoringKind = (row.scoring as { kind?: unknown } | null)?.kind;
  if (scoringKind !== 'SELECT') {
    return { kind: 'unexpected', reason: `правило «${String(scoringKind)}», очікувалось SELECT` };
  }
  const parsed = evidenceFieldsSpecSchema.safeParse(row.evidenceFields);
  if (!parsed.success) return { kind: 'unexpected', reason: 'форма не читається' };
  const fields = parsed.data;
  const select = fields.find((f) => f.name === 'option');
  if (select?.kind !== 'select') return { kind: 'unexpected', reason: 'немає вибору «Період»' };
  if (select.options.some((o) => o.value === SIMPLIFIED)) return { kind: 'done' };

  const { option, note } = catalogueOption(row.code);
  const evidenceFields = fields.map((f) =>
    f === select ? { ...select, options: [...select.options, option] } : f
  );
  const problems = specProblems(evidenceFields, { kind: 'SELECT' });
  if (problems.length > 0) return { kind: 'unexpected', reason: problems.join('; ') };

  const keptNote = row.coefficientNote !== OLD_NOTES[row.code];
  return {
    kind: 'add',
    points: option.points!,
    keptNote,
    data: { coefficientNote: keptNote ? row.coefficientNote : note, evidenceFields },
  };
}
