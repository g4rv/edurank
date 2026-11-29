import { describe, expect, it } from 'vitest';
import { ACTIVITY_TYPES_2026 } from '@/lib/rating/activity-types';
import { catalogueType } from '@/lib/rating/db-specs';
import {
  bookSheets,
  computeScore,
  personalSheets,
  roundSheets,
  type ScorableType,
} from './scoring';
import type { EvidenceField } from '@/lib/rating/evidence-fields';

// The engine is driven entirely by an ActivityType row (its scoring spec + its
// evidence field specs). These tests feed it the 2026 catalogue through the
// same conversion the seed uses, plus a hand-built type standing in for one an
// admin creates in the template editor.

/** Score a catalogue code, optionally overriding its coefficient */
function score(code: string, evidence: unknown, coefficient?: number) {
  const type = catalogueType(code);
  return computeScore(coefficient === undefined ? type : { ...type, coefficient }, evidence);
}

const defsByKind = (kind: string) => ACTIVITY_TYPES_2026.filter((t) => t.kind === kind);

/**
 * The CHECK_SUM rule 5.1 used until 2026-10-16, kept as a fixture: 5.1 scores
 * nothing now, but the kind is still the engine's, and an admin may build one.
 */
const MATERIAL_POINTS = [
  ['workProgram', 15, 5],
  ['syllabus', 5, 5],
  ['tests', 20, 10],
  ['lectureNotes', 50, 10],
  ['presentations', 30, 10],
  ['methodicalMaterials', 30, 10],
] as const;
const checkSumMoodle: ScorableType = {
  code: 'moodle_check_sum',
  coefficient: 1,
  scoring: { kind: 'CHECK_SUM' },
  evidenceFields: [
    {
      kind: 'select',
      name: 'mode',
      label: 'Вид роботи',
      options: [
        { value: 'development', label: 'Розроблення', points: 150 },
        { value: 'update', label: 'Оновлення', points: 50 },
      ],
    },
    ...MATERIAL_POINTS.map(
      ([name, development, update]): EvidenceField => ({
        kind: 'checkbox',
        name,
        label: name,
        points: { development, update },
        group: 'Матеріали курсу',
      })
    ),
  ],
};
const sumMoodle = (evidence: unknown) => computeScore(checkSumMoodle, evidence);

const moodleMaterials = checkSumMoodle.evidenceFields.filter(
  (f): f is Extract<EvidenceField, { kind: 'checkbox' }> =>
    f.kind === 'checkbox' && f.points !== undefined
);

function allMoodleMaterials(present = true): Record<string, boolean> {
  return Object.fromEntries(moodleMaterials.map((m) => [m.name, present]));
}

describe('5.1 (moodle_course) scores nothing (owner, 2026-10-16)', () => {
  it('is 0 for a lecturer and for somebody who does not teach', () => {
    expect(score('moodle_course', { isLecturer: false })).toEqual({ computedValue: 1, score: 0 });
    expect(
      score('moodle_course', {
        isLecturer: true,
        mode: 'development',
        discipline: 'Педагогіка',
        link: 'https://moodle.example/1',
        syllabus: true,
      }).score
    ).toBe(0);
  });
});

describe('catalogue ↔ scoring consistency', () => {
  it('SELECT / SELECT_MULT / CHECK_SUM types have coefficient 1 in 2026', () => {
    for (const def of ACTIVITY_TYPES_2026) {
      if (def.kind === 'SELECT' || def.kind === 'SELECT_MULT' || def.kind === 'CHECK_SUM') {
        expect(def.coefficient, def.code).toBe(1);
      }
    }
  });
});

describe('FIXED types', () => {
  it('every FIXED type scores exactly its coefficient (computedValue = 1)', () => {
    for (const def of defsByKind('FIXED')) {
      expect(score(def.code, {}), def.code).toEqual({
        computedValue: 1,
        score: def.coefficient,
      });
    }
  });
});

describe('SELECT types', () => {
  it('every option of every SELECT type returns its own points', () => {
    for (const def of defsByKind('SELECT')) {
      const type = catalogueType(def.code);
      const select = type.evidenceFields.find((f) => f.kind === 'select' && f.name === 'option');
      expect(select?.kind, def.code).toBe('select');
      if (select?.kind !== 'select') continue;

      for (const option of select.options) {
        expect(score(def.code, { option: option.value }), `${def.code}.${option.value}`).toEqual({
          computedValue: option.points,
          score: option.points,
        });
      }
    }
  });

  it('publication_cat_a quartiles: Q1=600, Q2=500, Q3-4/none=400', () => {
    expect(score('publication_cat_a', { option: 'q1' }).score).toBe(600);
    expect(score('publication_cat_a', { option: 'q2' }).score).toBe(500);
    // Two options since 2026-11-17, one price
    expect(score('publication_cat_a', { option: 'q3_4' }).score).toBe(400);
    expect(score('publication_cat_a', { option: 'none' }).score).toBe(400);
  });

  it('coefficient scales option points (admin can rescale a whole item)', () => {
    expect(score('publication_cat_a', { option: 'q1' }, 2).score).toBe(1200);
    expect(score('publication_cat_a', { option: 'q1' }, 0).score).toBe(0);
  });

  it('rejects unknown option', () => {
    expect(() => score('academic_rank', { option: 'rector' })).toThrow('unknown option');
    expect(() => score('academic_rank', {})).toThrow('unknown option');
  });
});

describe('MULT types (value × coefficient)', () => {
  it('pedagogical experience: 1 point per year', () => {
    expect(score('pedagogical_experience', { value: 24 })).toEqual({
      computedValue: 24,
      score: 24,
    });
  });

  it('teaching load: entered points × 1', () => {
    expect(score('teaching_load', { value: 87 }).score).toBe(87);
  });

  it('citations: h-index × per-base points', () => {
    expect(score('citations_wos', { value: 5 }, 100).score).toBe(500);
    expect(score('citations_scholar', { value: 7 }, 10).score).toBe(70);
    expect(score('citations_scopus', { value: 0 }, 100).score).toBe(0);
  });

  it('rejects missing or negative value', () => {
    expect(() => score('pedagogical_experience', {})).toThrow('"value"');
    expect(() => score('citations_wos', { value: -1 }, 100)).toThrow('"value"');
  });
});

describe('monographs (personal sheets: sheets / coAuthors, to 0,1)', () => {
  it('ukrainian monograph: 5 sheets, 2 co-authors, ×200', () => {
    expect(score('monograph_ua', { sheets: 5, coAuthors: 2 }, 200)).toEqual({
      computedValue: 2.5,
      score: 500,
    });
  });

  it('EU-language monograph: sole author by default, ×300', () => {
    expect(score('monograph_eu', { sheets: 2 }, 300)).toEqual({
      computedValue: 2,
      score: 600,
    });
  });

  it('rounds the personal share to one decimal before scoring', () => {
    // 5,2 / 3 = 1,7333… → 1,7 → 1,7 × 200 = 340
    expect(score('monograph_ua', { sheets: 5.2, coAuthors: 3 }, 200)).toEqual({
      computedValue: 1.7,
      score: 340,
    });
    // 5,3 / 3 = 1,7666… → 1,8
    expect(score('monograph_ua', { sheets: 5.3, coAuthors: 3 }, 200).computedValue).toBe(1.8);
  });

  it('still scores a row saved with pages (pages / 24), rounded the same way', () => {
    // 100 / 24 = 4,1666… → 4,2
    expect(score('monograph_ua', { pages: 100 }, 200)).toEqual({
      computedValue: 4.2,
      score: 840,
    });
  });

  it('rejects zero sheets, zero pages and invalid coAuthors', () => {
    expect(() => score('monograph_ua', { sheets: 0 }, 200)).toThrow('"sheets"');
    expect(() => score('monograph_ua', { pages: 0 }, 200)).toThrow('"pages"');
    expect(() => score('monograph_ua', { sheets: 2, coAuthors: 0 }, 200)).toThrow('"coAuthors"');
    expect(() => score('monograph_ua', { sheets: 2, coAuthors: 1.5 }, 200)).toThrow('"coAuthors"');
  });
});

describe('monographs with the own part typed (ownSheets, owner 2026-11-29)', () => {
  it('scores the own part, not the whole book', () => {
    // a 1,7-sheet chapter in a 12,5-sheet collective book, ×200
    expect(score('monograph_ua', { sheets: 12.5, ownSheets: 1.7 }, 200)).toEqual({
      computedValue: 1.7,
      score: 340,
    });
  });

  it('still scores an old entry by sheets ÷ co-authors', () => {
    expect(score('monograph_ua', { sheets: 3.3, coAuthors: 2 }, 300).computedValue).toBe(1.7);
  });

  it('rejects an own part of zero or above the whole book', () => {
    expect(() => score('monograph_ua', { sheets: 5, ownSheets: 0 }, 200)).toThrow('"ownSheets"');
    expect(() => score('monograph_ua', { sheets: 5, ownSheets: 6 }, 200)).toThrow('"ownSheets"');
  });
});

describe('personalSheets / bookSheets', () => {
  it('reads sheets first, pages as the fallback', () => {
    expect(bookSheets({ sheets: 3.5, pages: 999 })).toBe(3.5);
    expect(bookSheets({ pages: 48 })).toBe(2);
    expect(bookSheets({})).toBeNull();
  });

  it('divides by co-authors only when there are more than one', () => {
    expect(personalSheets({ sheets: 3 })).toBe(3);
    expect(personalSheets({ sheets: 3, coAuthors: 1 })).toBe(3);
    expect(personalSheets({ sheets: 3, coAuthors: 2 })).toBe(1.5);
  });

  it('takes the typed own part over any division', () => {
    expect(personalSheets({ sheets: 12.5, ownSheets: 1.7 })).toBe(1.7);
    expect(personalSheets({ sheets: 12.5, ownSheets: 1.7, coAuthors: 3 })).toBe(1.7);
    expect(personalSheets({ sheets: 12.5, ownSheets: '' })).toBe(12.5);
  });

  it('rounds half up to 0,1 and is not fooled by binary floats', () => {
    expect(roundSheets(3.54645)).toBe(3.5);
    expect(roundSheets(3.5634536)).toBe(3.6);
    expect(roundSheets(1.05)).toBe(1.1);
  });
});

describe('SELECT_MULT types', () => {
  it('editions: type points × author sheets', () => {
    // textbook: 200 × (10 / 3 = 3,33… → 3,3) = 660
    expect(score('edition_publication', { option: 'textbook', sheets: 10, coAuthors: 3 })).toEqual({
      computedValue: 660,
      score: 660,
    });
    // recommendations: 80 × 1 = 80
    expect(score('edition_publication', { option: 'recommendations', sheets: 1 }).score).toBe(80);
  });

  it('internships: per-credit points × credits', () => {
    expect(score('intl_internship', { option: 'in_person', credits: 3 }).score).toBe(300);
    expect(score('intl_internship', { option: 'remote', credits: 2 }).score).toBe(40);
    expect(score('ukr_internship', { option: 'in_person', credits: 2 }).score).toBe(100);
    expect(score('ukr_internship', { option: 'remote', credits: 1 }).score).toBe(10);
  });

  it('rejects missing credits', () => {
    expect(() => score('intl_internship', { option: 'in_person' })).toThrow('"credits"');
    expect(() => score('intl_internship', { option: 'in_person', credits: 0 })).toThrow(
      '"credits"'
    );
  });

  // The floor belongs to the field, not to SELECT_MULT. 2026's стажування
  // declares min 1 and still refuses 0 (above); an indicator whose quantity is
  // a share — the 2025 template prices a monograph by друковані аркуші — says
  // min 0 and must be allowed to mean it.
  it('honours a min the field spec declares, rather than always demanding 1', () => {
    const base = catalogueType('intl_internship');
    const shareable: ScorableType = {
      ...base,
      evidenceFields: base.evidenceFields.map((f) =>
        f.kind === 'number' && f.name === 'credits' ? { ...f, min: 0 } : f
      ),
    };
    expect(computeScore(shareable, { option: 'in_person', credits: 0.5 }).score).toBe(50);
    expect(computeScore(shareable, { option: 'in_person', credits: 0 }).score).toBe(0);
    // …while the catalogue's own min 1 refuses the same half credit
    expect(() => score('intl_internship', { option: 'in_person', credits: 0.5 })).toThrow(
      '"credits"'
    );
  });
});

describe('CHECK_SUM (sum of ticked materials, flat evidence)', () => {
  it('development with ALL six materials = 150', () => {
    expect(sumMoodle({ mode: 'development', ...allMoodleMaterials() })).toEqual({
      computedValue: 150,
      score: 150,
    });
  });

  it('update with ALL six materials = 50', () => {
    expect(sumMoodle({ mode: 'update', ...allMoodleMaterials() }).score).toBe(50);
  });

  it('a missing material costs exactly its own share, not the whole score', () => {
    expect(moodleMaterials).toHaveLength(6);
    for (const material of moodleMaterials) {
      for (const mode of ['development', 'update'] as const) {
        const full = mode === 'development' ? 150 : 50;
        const share = material.points?.[mode] ?? 0;
        expect(share, `${material.name} has no ${mode} points`).toBeGreaterThan(0);
        expect(
          sumMoodle({ mode, ...allMoodleMaterials(), [material.name]: false }).score,
          `${mode} without ${material.name}`
        ).toBe(full - share);
      }
    }
  });

  // The regression this rule replaced: five of six materials used to score 0.
  it('five of six materials scores the five', () => {
    expect(
      sumMoodle({
        mode: 'development',
        ...allMoodleMaterials(),
        presentations: false,
      }).score
    ).toBe(120);
  });

  it('no materials at all scores 0', () => {
    expect(sumMoodle({ mode: 'development', ...allMoodleMaterials(false) }).score).toBe(0);
  });

  it('the material shares add up to their mode maximum', () => {
    for (const [mode, max] of [
      ['development', 150],
      ['update', 50],
    ] as const) {
      const total = moodleMaterials.reduce((sum, m) => sum + (m.points?.[mode] ?? 0), 0);
      expect(total, mode).toBe(max);
    }
  });

  it('rejects an unknown mode even when nothing is ticked', () => {
    expect(() => sumMoodle({ mode: 'elective', ...allMoodleMaterials() })).toThrow(
      'unknown option'
    );
    expect(() => sumMoodle({ mode: 'elective', ...allMoodleMaterials(false) })).toThrow(
      'unknown option'
    );
  });
});

// The point of moving specs into the DB: an indicator nobody wrote code for
// still scores. These types exist only here — no catalogue entry, no constant.
describe('admin-defined types (specs the engine has never seen)', () => {
  const jury: ScorableType = {
    code: 'startup_jury',
    coefficient: 1,
    scoring: { kind: 'SELECT' },
    evidenceFields: [
      {
        kind: 'select',
        name: 'option',
        label: 'Роль',
        options: [
          { value: 'head', label: 'голова журі', points: 50 },
          { value: 'member', label: 'член журі', points: 20 },
        ],
      },
      { kind: 'url', name: 'link', label: 'Підтвердження' },
    ],
  };

  it('scores a select type built entirely from its own specs', () => {
    expect(computeScore(jury, { option: 'head', link: 'https://example.com' }).score).toBe(50);
    expect(computeScore(jury, { option: 'member', link: 'https://example.com' }).score).toBe(20);
  });

  it('applies the coefficient to an admin-defined item', () => {
    expect(computeScore({ ...jury, coefficient: 3 }, { option: 'member' }).score).toBe(60);
  });

  it('supports a check-sum type with its own scored checkboxes', () => {
    const portfolio: ScorableType = {
      code: 'portfolio',
      coefficient: 1,
      scoring: { kind: 'CHECK_SUM' },
      evidenceFields: [
        {
          kind: 'select',
          name: 'mode',
          label: 'Вид',
          options: [{ value: 'full', label: 'повне', points: 90 }],
        },
        { kind: 'checkbox', name: 'plan', label: 'План', points: { full: 60 } },
        { kind: 'checkbox', name: 'report', label: 'Звіт', points: { full: 30 } },
        // No points — an ordinary flag must contribute nothing either way
        { kind: 'checkbox', name: 'extra', label: 'Додатково' },
      ],
    };

    expect(computeScore(portfolio, { mode: 'full', plan: true, report: true }).score).toBe(90);
    expect(computeScore(portfolio, { mode: 'full', plan: true, report: false }).score).toBe(60);
    expect(computeScore(portfolio, { mode: 'full', plan: false, report: false }).score).toBe(0);
    expect(
      computeScore(portfolio, { mode: 'full', plan: true, report: true, extra: true }).score
    ).toBe(90);
  });

  // A row written by an older build still says GATE. Throwing beats returning
  // NaN, which would look like a real score all the way into the totals.
  it('refuses a retired scoring kind rather than scoring it as NaN', () => {
    const legacy = {
      code: 'moodle_course',
      coefficient: 1,
      scoring: { kind: 'GATE' },
      evidenceFields: [
        {
          kind: 'select' as const,
          name: 'mode',
          label: 'Вид',
          options: [{ value: 'full', label: 'повне', points: 90 }],
        },
      ],
    } as unknown as ScorableType;
    expect(() => computeScore(legacy, { mode: 'full' })).toThrow('unknown scoring kind');
  });

  it('refuses a select option that carries no points', () => {
    const broken: ScorableType = {
      ...jury,
      evidenceFields: [
        {
          kind: 'select',
          name: 'option',
          label: 'Роль',
          options: [{ value: 'head', label: 'голова журі' }],
        },
      ],
    };
    expect(() => computeScore(broken, { option: 'head' })).toThrow('has no points');
  });

  it('refuses a scoring rule whose select is missing from the fields', () => {
    const broken: ScorableType = { ...jury, evidenceFields: [] };
    expect(() => computeScore(broken, { option: 'head' })).toThrow('no "option" select');
  });
});

describe('guards', () => {
  it('rejects unknown activity type code (incl. items removed in 2026)', () => {
    expect(() => score('nope', {})).toThrow('Unknown activity type code');
    // removed in 2026 — must not exist
    expect(() => score('article_other_editions', { pages: 7, authors: 2 })).toThrow(
      'Unknown activity type code'
    );
  });

  it('rejects invalid coefficient and non-object evidence', () => {
    expect(() => score('basic_education_match', {}, Number.NaN)).toThrow('coefficient');
    expect(() => score('basic_education_match', {}, -1)).toThrow('coefficient');
    expect(() => score('academic_rank', null)).toThrow('evidence must be an object');
  });
});
