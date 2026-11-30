import { describe, expect, it } from 'vitest';
import {
  date,
  EVIDENCE_FIELDS,
  fieldShown,
  summarizeEvidence,
  text,
  type EvidenceField,
} from './evidence-fields';

describe('fieldShown — 3.10 (owner, 2026-10-19)', () => {
  const fields = EVIDENCE_FIELDS.intl_peer_reviewed_publication;
  const field = (name: string) => fields.find((f) => f.name === name)!;
  const DOI = '10.1038/s41586-021-03819-2';

  it('hides the article link once a DOI is given, and shows it without one', () => {
    expect(fieldShown(field('link'), { doi: DOI })).toBe(false);
    expect(fieldShown(field('link'), { doi: '' })).toBe(true);
    expect(fieldShown(field('link'), {})).toBe(true);
  });

  // Each only loses its star when the other is filled — hiding would leave
  // somebody who typed an ISSN unable to add the DOI as well
  it('never hides DOI or ISSN, whatever the other holds', () => {
    expect(fieldShown(field('doi'), { issn: '0028-0836' })).toBe(true);
    expect(fieldShown(field('issn'), { doi: DOI })).toBe(true);
  });
});

const box = (name: string, label: string, group?: string): EvidenceField => ({
  kind: 'checkbox',
  name,
  label,
  ...(group ? { group } : {}),
});

describe('summarizeEvidence', () => {
  it('lists plain values in field order', () => {
    const fields: EvidenceField[] = [
      { kind: 'text', name: 'title', label: 'Назва' },
      { kind: 'number', name: 'pages', label: 'Сторінок' },
    ];
    expect(summarizeEvidence(fields, { title: 'Монографія', pages: 120 })).toBe(
      'Монографія · Сторінок: 120'
    );
  });

  it('skips empty and unticked values', () => {
    const fields: EvidenceField[] = [
      { kind: 'text', name: 'title', label: 'Назва' },
      box('confirmed', 'Підтверджено'),
    ];
    expect(summarizeEvidence(fields, { title: '', confirmed: false })).toBe('');
    expect(summarizeEvidence(fields, { title: 'Так', confirmed: true })).toBe('Так · Підтверджено');
  });

  // Item 5.1's six materials used to be one part each and hit the 5-part cap,
  // so a course with five materials read identically to one with two.
  describe('a grouped checkbox set becomes one part', () => {
    const fields: EvidenceField[] = [
      { kind: 'text', name: 'discipline', label: 'Дисципліна' },
      box('a', 'Перший', 'Матеріали курсу'),
      box('b', 'Другий', 'Матеріали курсу'),
      box('c', 'Третій', 'Матеріали курсу'),
    ];

    it('lists the ticked labels under the group title', () => {
      expect(summarizeEvidence(fields, { discipline: 'Фізика', a: true, b: false, c: true })).toBe(
        'Фізика · Матеріали курсу: Перший, Третій'
      );
    });

    it('appears once, in the position of the first box', () => {
      const summary = summarizeEvidence(fields, {
        discipline: 'Фізика',
        a: true,
        b: true,
        c: true,
      });
      expect(summary).toBe('Фізика · Матеріали курсу: Перший, Другий, Третій');
      expect(summary.match(/Матеріали курсу/g)).toHaveLength(1);
    });

    it('is omitted entirely when nothing in the group is ticked', () => {
      expect(summarizeEvidence(fields, { discipline: 'Фізика', a: false })).toBe('Фізика');
    });
  });

  it('keeps every ticked material visible for the real 5.1 field set', () => {
    const materials = EVIDENCE_FIELDS.moodle_course.filter(
      (f) => f.kind === 'checkbox' && f.group === 'Матеріали курсу'
    );
    const evidence: Record<string, unknown> = {
      isLecturer: true,
      mode: 'development',
      discipline: 'Алгоритми',
      link: 'https://moodle.example/course/1',
    };
    // Five of six — the case that used to be indistinguishable from two of six
    materials.forEach((m, i) => (evidence[m.name] = i < 5));

    const summary = summarizeEvidence(EVIDENCE_FIELDS.moodle_course, evidence);
    for (const m of materials.slice(0, 5)) expect(summary).toContain(m.label);
    expect(summary).not.toContain(materials[5].label);
  });
});

describe('a switch with an offLabel', () => {
  it('prints «Не лектор» for 5.1 saved with the switch off', () => {
    expect(summarizeEvidence(EVIDENCE_FIELDS.moodle_course, { isLecturer: false })).toBe(
      'Не лектор'
    );
  });
});

describe('joined text fields', () => {
  // «ПІБ школяра» was one box, so one person typed «Коваленко М. І.» and the
  // next «Марія Коваленко». Three boxes fix the order — but the licence
  // document must still read «Коваленко Марія Ігорівна», not
  // «Коваленко · Марія · Ігорівна», which is what one part per field would
  // print.
  const name = [
    text('pupilLast', 'Прізвище', { join: 'pupil', optional: true }),
    text('pupilFirst', 'Ім’я', { join: 'pupil', optional: true }),
    text('pupilMiddle', 'По батькові', { join: 'pupil', optional: true }),
  ];

  it('prints joined fields as one part, space-separated', () => {
    const out = summarizeEvidence(name, {
      pupilLast: 'Коваленко',
      pupilFirst: 'Марія',
      pupilMiddle: 'Ігорівна',
    });
    expect(out).toBe('Коваленко Марія Ігорівна');
  });

  it('skips the blanks instead of leaving gaps', () => {
    const out = summarizeEvidence(name, { pupilLast: 'Коваленко', pupilFirst: 'Марія' });
    expect(out).toBe('Коваленко Марія');
  });

  it('emits nothing when every part is empty', () => {
    expect(summarizeEvidence(name, {})).toBe('');
  });

  it('keeps the group in the position of its first field', () => {
    const fields = [text('before', 'Перед'), ...name, text('after', 'Після')];
    const out = summarizeEvidence(fields, {
      before: 'А',
      pupilLast: 'Коваленко',
      pupilFirst: 'Марія',
      after: 'Б',
    });
    expect(out).toBe('А · Коваленко Марія · Б');
  });
});

describe('summarizeEvidence — `uaDates`', () => {
  const fields = [date('publishedOn', 'Опубліковано/Проіндексовано')];

  it('prints a date the Ukrainian way when asked', () => {
    expect(summarizeEvidence(fields, { publishedOn: '2026-09-10' }, 5, { uaDates: true })).toBe(
      '10.09.2026'
    );
  });

  it('leaves it as stored by default', () => {
    expect(summarizeEvidence(fields, { publishedOn: '2026-09-10' })).toBe('2026-09-10');
  });
});

describe('3.20: a PDF box and the old link kept as legacy (owner, 2026-11-30)', () => {
  const link: EvidenceField = {
    kind: 'url',
    name: 'mentionLink',
    label: 'Посилання на підтвердження',
    legacy: true,
  };
  const pdf: EvidenceField = {
    kind: 'file',
    name: 'proofFile',
    label: 'Підтвердний документ (PDF)',
  };
  const org: EvidenceField = { kind: 'text', name: 'organization', label: 'Установа' };

  it('does not draw the legacy link for a new entry', () => {
    expect(fieldShown(link, {})).toBe(false);
    expect(fieldShown(pdf, {})).toBe(true);
  });

  it('still prints an old entry’s link, and a new entry’s file name', () => {
    expect(
      summarizeEvidence([org, link, pdf], { organization: 'Ліцей', mentionLink: 'https://e.ua/1' })
    ).toBe('Ліцей · https://e.ua/1');
    expect(
      summarizeEvidence([org, link, pdf], {
        organization: 'Ліцей',
        proofFile: { fileId: 'f1', fileName: 'договір.pdf' },
      })
    ).toBe('Ліцей · PDF: договір.pdf');
  });
});
