// Рівні вищої освіти of the university's освітні програми (owner, 2026-12-18).
// No imports on purpose: the rating catalogue, the client form and the import
// script all read it. `value` is what an evidence answer stores; `level` is the
// `ProgrammeLevel` enum of the `EducationalProgramme` table.

export type ProgrammeLevelKey = 'BACHELOR' | 'MASTER' | 'PHD';

export const PROGRAMME_LEVELS: readonly {
  value: string;
  level: ProgrammeLevelKey;
  label: string;
}[] = [
  { value: 'bachelor', level: 'BACHELOR', label: 'Перший (бакалаврський) рівень' },
  { value: 'master', level: 'MASTER', label: 'Другий (магістерський) рівень' },
  { value: 'phd', level: 'PHD', label: 'Третій (освітньо-науковий) рівень' },
];

/** The name of the select a `fromProgrammes` box is narrowed by */
export const LEVEL_FIELD = 'level';

/** The evidence value of a level — 'MASTER' → 'master' */
export function levelValue(level: ProgrammeLevelKey): string {
  return PROGRAMME_LEVELS.find((l) => l.level === level)!.value;
}
