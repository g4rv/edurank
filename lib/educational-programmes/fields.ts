import type { EvidenceField } from '@/lib/rating/evidence-fields';
import { LEVEL_FIELD, levelValue, type ProgrammeLevelKey } from './levels';

/**
 * The form with its «Освітня програма» box (`fromProgrammes`, owner 2026-12-18)
 * drawn as a select over the university's programmes, narrowed by the level
 * select — the same runtime expansion `withAssignedDisciplines` does for 5.1.
 * Every place that DRAWS or VALIDATES such a form calls it with the active
 * programmes; anything that only prints an answer does not need to, because
 * the answer is the programme's name.
 *
 * With no programmes the box stays a text box rather than an empty list that
 * could never be answered.
 */
export function withProgrammes(
  fields: readonly EvidenceField[],
  programmes: readonly { level: ProgrammeLevelKey; name: string }[]
): EvidenceField[] {
  if (programmes.length === 0) return [...fields];
  return fields.map((f) =>
    f.kind === 'text' && f.fromProgrammes
      ? {
          kind: 'select' as const,
          name: f.name,
          label: f.label,
          filterBy: LEVEL_FIELD,
          options: programmes.map((p) => ({
            value: p.name,
            label: p.name,
            parent: levelValue(p.level),
          })),
          // What the box asked, the select asks — an optional box stays optional
          ...(f.optional && { optional: true }),
          ...(f.requiredWhen && { requiredWhen: f.requiredWhen }),
          ...(f.span && { span: f.span }),
        }
      : f
  );
}

/** Does the form ask for a programme from the list? */
export function hasProgrammeField(fields: readonly EvidenceField[]): boolean {
  return fields.some((f) => f.kind === 'text' && f.fromProgrammes);
}
