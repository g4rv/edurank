import { describe, expect, it } from 'vitest';
import { select, text, type EvidenceField } from '@/lib/rating/evidence-fields';
import { withProgrammes } from './fields';

const level = select('level', 'Рівень вищої освіти', [
  { value: 'bachelor', label: 'Б' },
  { value: 'master', label: 'М' },
]);
const programmes = [
  { level: 'BACHELOR' as const, name: 'Психологія' },
  { level: 'MASTER' as const, name: 'Психологія' },
  { level: 'MASTER' as const, name: 'ОНП Психологія' },
];

describe('withProgrammes', () => {
  it('turns the marked box into a select narrowed by the level', () => {
    const [, programme] = withProgrammes(
      [level, text('specialty', 'Освітня програма', { fromProgrammes: true })],
      programmes
    );
    expect(programme).toEqual({
      kind: 'select',
      name: 'specialty',
      label: 'Освітня програма',
      filterBy: 'level',
      options: [
        { value: 'Психологія', label: 'Психологія', parent: 'bachelor' },
        { value: 'Психологія', label: 'Психологія', parent: 'master' },
        { value: 'ОНП Психологія', label: 'ОНП Психологія', parent: 'master' },
      ],
    });
  });

  // An admin may make the box optional, conditional or wide; the select it
  // becomes must ask the same, or it would demand an answer the form never did
  it('keeps the box’s optional, requiredWhen and span', () => {
    const when = { field: 'level', in: ['master'] } as const;
    const [, programme] = withProgrammes(
      [
        level,
        {
          kind: 'text',
          name: 'specialty',
          label: 'Освітня програма',
          fromProgrammes: true,
          optional: true,
          requiredWhen: when,
          span: 2,
        },
      ],
      programmes
    );
    expect(programme).toMatchObject({
      kind: 'select',
      optional: true,
      requiredWhen: when,
      span: 2,
    });
  });

  it('leaves a form with no marked box as it is', () => {
    const fields: EvidenceField[] = [level, text('specialty', 'Освітня програма')];
    expect(withProgrammes(fields, programmes)).toEqual(fields);
  });

  it('keeps a text box when there is no list at all', () => {
    const fields = [level, text('specialty', 'Освітня програма', { fromProgrammes: true })];
    expect(withProgrammes(fields, [])).toEqual(fields);
  });
});
