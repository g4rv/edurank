import { describe, it, expect } from 'vitest';
import {
  buildKharakterystyka,
  removedLineKey,
  type KharakterystykaActivity,
  type KharakterystykaEntry,
} from './build';
import { LICENCE_POSITIONS, REQUIRED_POSITIONS } from './positions';
import { LICENCE_POSITION_LINKS } from '@/lib/rating/db-specs';
import { catalogueType } from '@/lib/rating/db-specs';

const YEAR = 2026;
const NO_PROFILE = { scientificDegree: null, degreeDefenceDate: null };

/**
 * An activity as the query hands it over. `code` picks the real catalogue
 * indicator, so the test exercises the same evidence fields and the same
 * position links the seed writes — not an invented shape that happens to pass.
 */
function activity(
  code: string,
  evidence: Record<string, unknown>,
  overrides: Partial<KharakterystykaActivity> = {}
): KharakterystykaActivity {
  const type = catalogueType(code);
  return {
    year: YEAR,
    status: 'APPROVED',
    evidence,
    activityType: {
      itemNumber: type.specs.itemNumber,
      label: type.def.label,
      isActive: true,
      licencePositions: type.specs.licencePositions,
      evidenceFields: type.specs.evidenceFields,
    },
    ...overrides,
  };
}

function position(result: ReturnType<typeof buildKharakterystyka>, number: number) {
  const found = result.positions.find((p) => p.number === number);
  if (!found) throw new Error(`position ${number} missing`);
  return found;
}

const publication = (n: number) =>
  activity('publication_cat_b', { option: 'solo', bibliography: `Стаття ${n}` });

describe('buildKharakterystyka — shape', () => {
  it('always returns all 20 positions, in order', () => {
    const result = buildKharakterystyka([], NO_PROFILE, YEAR);
    expect(result.positions).toHaveLength(20);
    expect(result.positions.map((p) => p.number)).toEqual(LICENCE_POSITIONS.map((p) => p.number));
  });

  it('covers the five years ending at the given year', () => {
    const result = buildKharakterystyka([], NO_PROFILE, 2026);
    expect(result).toMatchObject({ from: 2022, to: 2026 });
  });

  it('a person with no data meets nothing and does not qualify', () => {
    const result = buildKharakterystyka([], NO_PROFILE, YEAR);
    expect(result.metCount).toBe(0);
    expect(result.qualifies).toBe(false);
    expect(result.positions.every((p) => p.evidence === '')).toBe(true);
  });
});

describe('thresholds', () => {
  it('п.1 needs five publications — four is not enough', () => {
    const four = buildKharakterystyka([1, 2, 3, 4].map(publication), NO_PROFILE, YEAR);
    expect(position(four, 1).met).toBe(false);
    expect(position(four, 1).progress).toEqual({ have: 4, need: 5 });

    const five = buildKharakterystyka([1, 2, 3, 4, 5].map(publication), NO_PROFILE, YEAR);
    expect(position(five, 1).met).toBe(true);
  });

  it('counts Scopus and фахові publications towards the same bar', () => {
    const mixed = [
      activity('publication_cat_a', { option: 'q1', bibliography: 'A1' }),
      activity('publication_cat_a', { option: 'q2', bibliography: 'A2' }),
      publication(1),
      publication(2),
      publication(3),
    ];
    expect(position(buildKharakterystyka(mixed, NO_PROFILE, YEAR), 1).met).toBe(true);
  });

  it('п.4 needs three навчально-методичні праці', () => {
    const two = [
      activity('edition_publication', { option: 'methodical_guide', pages: 100 }),
      activity('edition_publication', { option: 'recommendations', pages: 40 }),
    ];
    expect(position(buildKharakterystyka(two, NO_PROFILE, YEAR), 4).met).toBe(false);

    const three = [
      ...two,
      activity('edition_publication', { option: 'recommendations', pages: 60 }),
    ];
    expect(position(buildKharakterystyka(three, NO_PROFILE, YEAR), 4).met).toBe(true);
  });

  // Linking it to п.4 was a mistake (owner, 2026-10-19)
  it('5.1 feeds no position, however many courses', () => {
    const courses = [1, 2, 3].map((n) =>
      activity('moodle_course', { isLecturer: true, mode: 'development', discipline: `Курс ${n}` })
    );
    const result = buildKharakterystyka(courses, NO_PROFILE, YEAR);
    expect(position(result, 4).met).toBe(false);
    expect(result.positions.every((p) => p.evidence === '')).toBe(true);
  });

  it('a single-entry position needs one entry and shows no counter', () => {
    const none = buildKharakterystyka([], NO_PROFILE, YEAR);
    expect(position(none, 6).met).toBe(false);
    expect(position(none, 6).progress).toBeNull();

    const one = buildKharakterystyka(
      [
        activity('defense_supervision', {
          role: 'supervisor',
          option: 'phd',
          candidate: 'Петренко О.',
          topic: 'Тема',
        }),
      ],
      NO_PROFILE,
      YEAR
    );
    expect(position(one, 6).met).toBe(true);
  });

  it('п.6 is the supervisor’s: a defender entering their own defence does not meet it (owner, 2026-11-30)', () => {
    const defender = buildKharakterystyka(
      [
        activity('defense_supervision', {
          role: 'defender',
          option: 'phd',
          candidate: 'Петренко О.',
          topic: 'Тема',
        }),
      ],
      NO_PROFILE,
      YEAR
    );
    expect(position(defender, 6).met).toBe(false);
    expect(position(defender, 6).entries).toEqual([]);
  });
});

describe('п.2 — alternatives', () => {
  const copyright = (n: number) =>
    activity('copyright_registration', { certificateNumber: `${n}`, title: `Твір ${n}` });

  it('one патент на винахід is enough on its own', () => {
    const result = buildKharakterystyka(
      [
        activity('patent_granted', {
          patentKind: 'invention',
          registrationNumber: '1',
          title: 'Пристрій',
        }),
      ],
      NO_PROFILE,
      YEAR
    );
    expect(position(result, 2).met).toBe(true);
  });

  // The bar a деклараційний answers to is five. One of them used to meet п.2
  // outright, because the indicator covers both kinds and nothing said which
  // this row was — a licence claim the law does not allow (owner, 2026-09-01).
  it('one деклараційний патент is not, five are', () => {
    const declarative = (n: number) =>
      activity('patent_granted', {
        patentKind: 'declarative',
        registrationNumber: `${n}`,
        title: `Корисна модель ${n}`,
      });

    const one = buildKharakterystyka([declarative(1)], NO_PROFILE, YEAR);
    expect(position(one, 2).met).toBe(false);

    const five = buildKharakterystyka([1, 2, 3, 4, 5].map(declarative), NO_PROFILE, YEAR);
    expect(position(five, 2).met).toBe(true);
  });

  // Rows written before «Вид патенту» existed. They feed neither bar, on
  // purpose: an unanswered patent is a claim nobody has checked, and counting
  // it against the bar of one is exactly what was wrong. `pnpm db:patent-kind`
  // lists them so somebody can say what they are.
  it('a patent with no kind named counts towards nothing', () => {
    const result = buildKharakterystyka(
      [activity('patent_granted', { registrationNumber: '1', title: 'Пристрій' })],
      NO_PROFILE,
      YEAR
    );
    expect(position(result, 2).met).toBe(false);
  });

  it('five copyright certificates are enough on their own', () => {
    const four = buildKharakterystyka([1, 2, 3, 4].map(copyright), NO_PROFILE, YEAR);
    expect(position(four, 2).met).toBe(false);
    // The closest alternative is the copyright one, not «0 of 1 patents»
    expect(position(four, 2).progress).toEqual({ have: 4, need: 5 });

    const five = buildKharakterystyka([1, 2, 3, 4, 5].map(copyright), NO_PROFILE, YEAR);
    expect(position(five, 2).met).toBe(true);
  });

  it('the two alternatives do not add up — 3 certificates is not 3/1 patents', () => {
    const result = buildKharakterystyka([1, 2, 3].map(copyright), NO_PROFILE, YEAR);
    expect(position(result, 2).met).toBe(false);
  });
});

describe('applications never close a position', () => {
  it('a patent application scores nothing towards п.2', () => {
    const result = buildKharakterystyka(
      [activity('patent_application', { title: 'Заявка' })],
      NO_PROFILE,
      YEAR
    );
    expect(position(result, 2).met).toBe(false);
    expect(position(result, 2).entries).toHaveLength(0);
  });

  it('an unwon grant proposal scores nothing towards п.10', () => {
    const result = buildKharakterystyka(
      [activity('intl_grant_application', { title: 'Проєкт' })],
      NO_PROFILE,
      YEAR
    );
    expect(position(result, 10).met).toBe(false);
  });

  it('and the catalogue keeps them unmapped', () => {
    expect(LICENCE_POSITION_LINKS.patent_application).toBeUndefined();
    expect(LICENCE_POSITION_LINKS.intl_grant_application).toBeUndefined();
  });
});

describe('2.2 splits between п.3 and п.4 by the chosen option', () => {
  it('a підручник feeds п.3, not п.4', () => {
    // 150 pages / 24 = 6.25 авт. арк., sole author — over the 5-sheet bar
    const result = buildKharakterystyka(
      [activity('edition_publication', { option: 'textbook', pages: 150 })],
      NO_PROFILE,
      YEAR
    );
    expect(position(result, 3).met).toBe(true);
    expect(position(result, 4).entries).toHaveLength(0);
  });

  it('методичні рекомендації feed п.4, not п.3', () => {
    const result = buildKharakterystyka(
      [activity('edition_publication', { option: 'recommendations', pages: 150 })],
      NO_PROFILE,
      YEAR
    );
    expect(position(result, 3).entries).toHaveLength(0);
    expect(position(result, 4).entries).toHaveLength(1);
  });
});

describe('п.3 — «не менше 5 авторських аркушів»', () => {
  const monograph = (pages: number, coAuthors?: number) =>
    activity('monograph_ua', {
      pages,
      ...(coAuthors ? { coAuthors } : {}),
      isbn: '978-966-00-0000-1',
      bibliography: 'Монографія',
    });

  it('a short monograph does not count', () => {
    // 96 / 24 = 4 sheets — under 5
    const result = buildKharakterystyka([monograph(96)], NO_PROFILE, YEAR);
    expect(position(result, 3).met).toBe(false);
    expect(position(result, 3).entries).toHaveLength(0);
  });

  it('and says why it does not', () => {
    const result = buildKharakterystyka([monograph(96)], NO_PROFILE, YEAR);
    expect(position(result, 3).note).toMatch(/5 авт/);
  });

  it('120 pages is exactly 5 sheets and counts', () => {
    expect(position(buildKharakterystyka([monograph(120)], NO_PROFILE, YEAR), 3).met).toBe(true);
  });

  it('co-authorship must still leave 1.5 sheets each', () => {
    // 240 / 24 = 10 sheets total (over 5), but split 8 ways = 1.25 each
    expect(position(buildKharakterystyka([monograph(240, 8)], NO_PROFILE, YEAR), 3).met).toBe(
      false
    );
    // Split 6 ways = 1.67 each
    expect(position(buildKharakterystyka([monograph(240, 6)], NO_PROFILE, YEAR), 3).met).toBe(true);
  });

  it('a row with no page count fails instead of throwing', () => {
    const result = buildKharakterystyka(
      [activity('monograph_ua', { isbn: '978-966-00-0000-1', bibliography: 'Без сторінок' })],
      NO_PROFILE,
      YEAR
    );
    expect(position(result, 3).met).toBe(false);
  });
});

describe('which entries count at all', () => {
  it('a discarded entry does not', () => {
    const removed = [1, 2, 3, 4, 5].map((n) => ({
      ...publication(n),
      status: 'REMOVED' as const,
    }));
    expect(position(buildKharakterystyka(removed, NO_PROFILE, YEAR), 1).met).toBe(false);
  });

  it('an entry of a deactivated indicator does not', () => {
    const deactivated = [1, 2, 3, 4, 5].map((n) => {
      const a = publication(n);
      return { ...a, activityType: { ...a.activityType, isActive: false } };
    });
    expect(position(buildKharakterystyka(deactivated, NO_PROFILE, YEAR), 1).met).toBe(false);
  });

  it('an entry older than the window does not', () => {
    const old = [1, 2, 3, 4, 5].map((n) => ({ ...publication(n), year: 2021 }));
    // 2021 is outside 2022–2026
    expect(position(buildKharakterystyka(old, NO_PROFILE, 2026), 1).met).toBe(false);
    // …and inside 2021–2025
    expect(position(buildKharakterystyka(old, NO_PROFILE, 2025), 1).met).toBe(true);
  });
});

describe('evidence text', () => {
  it('reads «summary (year)», newest first, separated by a blank line', () => {
    const result = buildKharakterystyka(
      [
        { ...publication(1), year: 2024 },
        { ...publication(2), year: 2026 },
      ],
      NO_PROFILE,
      YEAR
    );
    const lines = position(result, 1).evidence.split('\n\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/\(2026\)$/);
    expect(lines[1]).toMatch(/\(2024\)$/);
  });

  it('lists every entry, not just the first five', () => {
    const many = Array.from({ length: 12 }, (_, i) => publication(i + 1));
    expect(position(buildKharakterystyka(many, NO_PROFILE, YEAR), 1).entries).toHaveLength(12);
  });
});

describe('п.5 — the defence date', () => {
  it('is met when the defence falls inside the window', () => {
    const result = buildKharakterystyka(
      [],
      { scientificDegree: 'DOCTOR', degreeDefenceDate: new Date('2024-05-20') },
      2026
    );
    expect(position(result, 5).met).toBe(true);
  });

  it('names the degree, topic and diploma the date belongs to', () => {
    const result = buildKharakterystyka(
      [],
      {
        scientificDegree: 'CANDIDATE',
        degreeDefenceDate: new Date('2023-06-27'),
        diplomas: [
          {
            position: 0,
            degree: 'basic_education',
            defenceDate: new Date('2005-06-01'),
          },
          {
            position: 1,
            degree: 'phd',
            specialty: 'Історія',
            topic: 'Мовна політика',
            defenceDate: new Date('2023-06-27'),
            issuedBy: 'ХНУ',
            series: 'ДК',
            number: '123',
          },
        ],
      },
      2026
    );
    const summary = position(result, 5).entries[0].summary;
    expect(summary).toContain('27.06.2023');
    expect(summary).toContain('тема: «Мовна політика»');
    expect(summary).toContain('Видав ХНУ · серія ДК № 123');
  });

  it('is not met when it falls before it', () => {
    const result = buildKharakterystyka(
      [],
      { scientificDegree: 'DOCTOR', degreeDefenceDate: new Date('2015-05-20') },
      2026
    );
    expect(position(result, 5).met).toBe(false);
  });

  it('says so when a degree is recorded but the date is missing', () => {
    const result = buildKharakterystyka(
      [],
      { scientificDegree: 'CANDIDATE', degreeDefenceDate: null },
      2026
    );
    expect(position(result, 5).note).toMatch(/дату захисту/);
  });
});

describe('positions nobody derives', () => {
  it('п.15 and п.20 are manual and carry a reason', () => {
    const result = buildKharakterystyka([], NO_PROFILE, YEAR);
    for (const n of [15, 20]) {
      expect(position(result, n).fill).toBe('MANUAL');
      expect(position(result, n).note).toBeTruthy();
    }
  });

  it('п.16–18 are military and never apply here', () => {
    const result = buildKharakterystyka([], NO_PROFILE, YEAR);
    for (const n of [16, 17, 18]) {
      expect(position(result, n).fill).toBe('NOT_APPLICABLE');
      expect(position(result, n).met).toBe(false);
    }
  });
});

describe('Кнпп — «at least four of twenty»', () => {
  it('three positions do not qualify, four do', () => {
    const three = [
      activity('patent_granted', { patentKind: 'invention', title: 'Патент' }), // п.2
      activity('defense_supervision', { role: 'supervisor', option: 'phd', student: 'П.' }), // п.6
      activity('org_consulting', { organization: 'Ліцей', mentionLink: 'https://e.ua/1' }), // п.11
    ];
    const result3 = buildKharakterystyka(three, NO_PROFILE, YEAR);
    expect(result3.metCount).toBe(3);
    expect(result3.qualifies).toBe(false);

    const four = [...three, activity('prof_associations', { title: 'Спілка' })]; // п.19
    const result4 = buildKharakterystyka(four, NO_PROFILE, YEAR);
    expect(result4.metCount).toBe(REQUIRED_POSITIONS);
    expect(result4.qualifies).toBe(true);
  });

  it('one entry may close two positions without being counted twice', () => {
    // A won international grant is both «наукова тема» (п.8) and «міжнародний
    // проєкт» (п.10) — two facts about one project, not double counting.
    const result = buildKharakterystyka(
      [
        activity('intl_grant_won', { option: 'project_leader', title: 'Проєкт' }),
        activity('ndr_execution', { option: 'leader', title: 'НДР' }),
      ],
      NO_PROFILE,
      YEAR
    );
    expect(position(result, 8).met).toBe(true);
    expect(position(result, 10).met).toBe(true);
    expect(position(result, 8).entries).toHaveLength(1);
  });
});

// ─── KharakterystykaEntry — evidence that is not a rating activity ───────────
//
// Two sources, one table: п.15 and п.20 typed by hand, because the rating holds
// neither and the catalogue only moves by a вчена рада vote; and 2022–2024,
// carried in from the university's own files for years the app never had a
// rating for.

function entry(
  position: number,
  overrides: Partial<KharakterystykaEntry> = {}
): KharakterystykaEntry {
  return {
    position,
    group: null,
    year: YEAR,
    text: 'Внесений вручну запис',
    itemNumber: null,
    ...overrides,
  };
}

describe('buildKharakterystyka — manual and imported entries', () => {
  // The regression this table exists for. п.15 and п.20 have no indicator and
  // rendered as rows nobody could fill, on a document the university is
  // licensed against.
  it('fills п.15, which no indicator can reach', () => {
    const before = buildKharakterystyka([], NO_PROFILE, YEAR);
    expect(position(before, 15).met).toBe(false);

    const after = buildKharakterystyka([], NO_PROFILE, YEAR, [
      entry(15, { text: 'Журі ІІІ етапу Всеукраїнської олімпіади з біології' }),
    ]);
    const p15 = position(after, 15);
    expect(p15.met).toBe(true);
    expect(p15.entries).toHaveLength(1);
    expect(p15.evidence).toContain('олімпіади з біології');
  });

  it('fills п.20 the same way', () => {
    const result = buildKharakterystyka([], NO_PROFILE, YEAR, [entry(20)]);
    expect(position(result, 20).met).toBe(true);
  });

  // Military positions. A row here would assert something the licence
  // conditions do not let this university claim, so there is nothing to type.
  it('never fills п.16–18, whatever is passed', () => {
    const result = buildKharakterystyka([], NO_PROFILE, YEAR, [entry(16), entry(17), entry(18)]);
    for (const n of [16, 17, 18]) {
      expect(position(result, n).met).toBe(false);
      expect(position(result, n).entries).toHaveLength(0);
    }
  });

  it('counts towards a derived position beside the rating own entries', () => {
    // п.1 needs five publications: three from the rating, two imported
    const result = buildKharakterystyka(
      [publication(1), publication(2), publication(3)],
      NO_PROFILE,
      YEAR,
      [entry(1, { year: 2023 }), entry(1, { year: 2022 })]
    );
    const p1 = position(result, 1);
    expect(p1.progress).toEqual({ have: 5, need: 5 });
    expect(p1.met).toBe(true);
    expect(p1.entries).toHaveLength(5);
  });

  // One row is one item (owner, 2026-09-01). A row claiming to stand for five
  // was evidence of nothing checkable — there is one реєстраційний номер in it,
  // not five — so a bar of five now needs five rows and prints five lines.
  it('counts one row as one item, so a bar of five needs five rows', () => {
    const four = buildKharakterystyka(
      [],
      NO_PROFILE,
      YEAR,
      [1, 2, 3, 4].map((n) => entry(1, { text: `Публікація ${n}` }))
    );
    expect(position(four, 1).met).toBe(false);
    expect(position(four, 1).progress).toEqual({ have: 4, need: 5 });

    const five = buildKharakterystyka(
      [],
      NO_PROFILE,
      YEAR,
      [1, 2, 3, 4, 5].map((n) => entry(1, { text: `Публікація ${n}` }))
    );
    expect(position(five, 1).met).toBe(true);
    expect(position(five, 1).entries).toHaveLength(5);
  });

  // The whole reason the row carries a year: 2022 rows drop out by themselves
  // once the document is built for 2027, with nobody deleting anything.
  it('applies the five-year window to entries', () => {
    const outside = buildKharakterystyka([], NO_PROFILE, YEAR, [entry(15, { year: 2021 })]);
    expect(position(outside, 15).met).toBe(false);

    const inside = buildKharakterystyka([], NO_PROFILE, YEAR, [entry(15, { year: 2022 })]);
    expect(position(inside, 15).met).toBe(true);
  });

  // п.2 is one патент на винахід OR five деклараційних OR five свідоцтв —
  // three bars over three groups, and the law's own order.
  it('routes an entry to the alternative it names', () => {
    const patent = buildKharakterystyka([], NO_PROFILE, YEAR, [entry(2, { group: 'patent' })]);
    expect(position(patent, 2).met).toBe(true);

    const oneCertificate = buildKharakterystyka([], NO_PROFILE, YEAR, [
      entry(2, { group: 'copyright' }),
    ]);
    expect(position(oneCertificate, 2).met).toBe(false);

    const fiveCertificates = buildKharakterystyka(
      [],
      NO_PROFILE,
      YEAR,
      [1, 2, 3, 4, 5].map((n) => entry(2, { group: 'copyright', text: `Свідоцтво ${n}` }))
    );
    expect(position(fiveCertificates, 2).met).toBe(true);
  });

  // A met position with several bars proves itself with the bar it reached
  // (owner, 2026-11-03): the three деклараційних beside five свідоцтв stay on
  // the screen's `entries`, but are not `provenEntries`, which the Excel prints.
  it('proves п.2 with the alternative that reached its bar, not the ones short of it', () => {
    const doc = buildKharakterystyka([], NO_PROFILE, YEAR, [
      ...[1, 2, 3, 4, 5].map((n) => entry(2, { group: 'copyright', text: `Свідоцтво ${n}` })),
      ...[1, 2, 3].map((n) => entry(2, { group: 'declarative', text: `Патент ${n}` })),
    ]);
    const p2 = position(doc, 2);
    expect(p2.met).toBe(true);
    expect(p2.entries).toHaveLength(8);
    expect(p2.provenEntries).toHaveLength(5);
    expect(p2.provenEntries!.every((e) => e.summary.startsWith('Свідоцтво'))).toBe(true);
  });

  it('has no provenEntries on a position with one bar', () => {
    const doc = buildKharakterystyka([], NO_PROFILE, YEAR, [entry(15)]);
    expect(position(doc, 15).provenEntries).toBeUndefined();
  });

  // The bar a деклараційний патент answers to is five, not the one а патент на
  // винахід answers to. Nothing in the rating feeds this group — no indicator
  // names it — so it exists to be typed.
  it('asks five for деклараційні патенти, not one', () => {
    const one = buildKharakterystyka([], NO_PROFILE, YEAR, [entry(2, { group: 'declarative' })]);
    expect(position(one, 2).met).toBe(false);

    const five = buildKharakterystyka(
      [],
      NO_PROFILE,
      YEAR,
      [1, 2, 3, 4, 5].map((n) => entry(2, { group: 'declarative', text: `Патент ${n}` }))
    );
    expect(position(five, 2).met).toBe(true);
  });

  // Naming no group lands on the position's FIRST alternative — for п.2 that is
  // the patent, which the law names first.
  it('lands on the first alternative when no group is named', () => {
    const result = buildKharakterystyka([], NO_PROFILE, YEAR, [entry(2)]);
    expect(position(result, 2).met).toBe(true);
  });

  it('counts towards Кнпп like any other met position', () => {
    const entries = [entry(15), entry(20), entry(6), entry(7)];
    const result = buildKharakterystyka([], NO_PROFILE, YEAR, entries);
    expect(result.metCount).toBe(REQUIRED_POSITIONS);
    expect(result.qualifies).toBe(true);
  });

  it('changes nothing when none are passed', () => {
    const activities = [publication(1), publication(2)];
    const withNone = buildKharakterystyka(activities, NO_PROFILE, YEAR);
    const withEmpty = buildKharakterystyka(activities, NO_PROFILE, YEAR, []);
    expect(withEmpty).toEqual(withNone);
  });
});

// ─── legacy evidence, made readable ─────────────────────────────────────────
//
// The university's files store several facts in one cell with no separator —
// «Дисципліна:КиївщинознавствоПосилання:https://…» is exactly how the source
// has it, through both the 2025 rating import and the 2022–2024 one. In a
// document the licence is read against, that looks like the university cannot
// format a sentence.

// A line taken out of the document (owner, 2026-10-06) neither prints nor counts
// there — and only there: the activity still scores in the rating, and still
// feeds any other position it reaches.
describe('removed lines', () => {
  const five = [1, 2, 3, 4, 5].map((n) => ({ ...publication(n), id: `act-${n}` }));

  it('names every rating line by its activity and position', () => {
    expect(position(buildKharakterystyka(five, NO_PROFILE, YEAR), 1).entries[0]?.ref).toEqual({
      kind: 'activity',
      activityId: expect.stringMatching(/^act-/),
      position: 1,
    });
  });

  it('drops a removed rating line from its position, and the count with it', () => {
    const result = buildKharakterystyka(
      five,
      NO_PROFILE,
      YEAR,
      [],
      new Set([removedLineKey('act-3', 1)])
    );
    expect(position(result, 1).entries).toHaveLength(4);
    expect(position(result, 1).met).toBe(false);
    expect(position(result, 1).progress).toEqual({ have: 4, need: 5 });
  });

  it('keeps the line where it was removed from another position only', () => {
    const result = buildKharakterystyka(
      five,
      NO_PROFILE,
      YEAR,
      [],
      new Set([removedLineKey('act-3', 12)])
    );
    expect(position(result, 1).entries).toHaveLength(5);
  });

  // Removing an OPEN year's line deletes it from the rating, which an НПП may do
  // only to their own entry — so the line says who entered it.
  it('says who entered an open year’s line, and nothing for a closed year', () => {
    const open = (role: 'NPP' | 'DIVISION') => ({
      ...publication(1),
      id: 'act-1',
      submittedByRole: role,
      activityType: { ...publication(1).activityType, template: { status: 'OPEN' as const } },
    });
    const refOf = (a: KharakterystykaActivity) =>
      position(buildKharakterystyka([a], NO_PROFILE, YEAR), 1).entries[0]?.ref;

    expect(refOf(open('DIVISION'))).toMatchObject({ openYearBy: 'DIVISION' });
    expect(refOf(open('NPP'))).toMatchObject({ openYearBy: 'NPP' });
    const closed = {
      ...open('NPP'),
      activityType: { ...open('NPP').activityType, template: { status: 'CLOSED' as const } },
    };
    expect(refOf(closed)).not.toHaveProperty('openYearBy');
  });

  it('names a stored row by its id', () => {
    const entry = {
      id: 'e-1',
      position: 15,
      group: null,
      year: 2024,
      text: 'Олімпіада',
      itemNumber: null,
    };
    expect(
      position(buildKharakterystyka([], NO_PROFILE, YEAR, [entry]), 15).entries[0]?.ref
    ).toEqual({ kind: 'entry', entryId: 'e-1' });
  });
});

describe('buildKharakterystyka — printed evidence', () => {
  const textOf = (result: ReturnType<typeof buildKharakterystyka>, n: number) =>
    position(result, n).entries[0]?.summary ?? '';

  it('separates facts the source ran together', () => {
    const result = buildKharakterystyka([], NO_PROFILE, YEAR, [
      entry(15, {
        text: 'Дисципліна:КиївщинознавствоПосилання:https://moodle.uhsp.edu.ua/course/view.php?id=1749',
      }),
    ]);
    expect(textOf(result, 15)).toBe(
      'Дисципліна: Київщинознавство · Посилання: https://moodle.uhsp.edu.ua/course/view.php?id=1749'
    );
  });

  // Only whitespace may be touched. A document that quietly rewrote its own
  // evidence would be worth less than an ugly one.
  it.each([
    'Назва: ТОВ «Легіон-МК»; Номер договору: 09.09.2019 р.',
    'DOI - https://doi.org/10.52058/2786-5274-2025-1(41)-820-833',
    'Реєстраційний номер: 0125U003812 (виконавець)',
  ])('leaves «%s» exactly as it is', (text) => {
    const result = buildKharakterystyka([], NO_PROFILE, YEAR, [entry(15, { text })]);
    expect(textOf(result, 15)).toBe(text);
  });
});
