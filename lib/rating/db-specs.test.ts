import { describe, expect, it } from 'vitest';
import { catalogueType, dbSpecs } from './db-specs';
import { ACTIVITY_TYPES_2026 } from './activity-types';
import { EVIDENCE_FIELDS } from './evidence-fields';
import {
  evidenceFieldsSpecSchema,
  scoringSpecSchema,
  specProblems,
} from '@/validations/activity-type-spec';

// The DB-spec pipeline: catalogue def → { evidenceFields, scoring } JSON.
// Everything the seed writes must pass the same validation the admin builder
// will run — otherwise the builder could not round-trip a seeded indicator.

describe('dbSpecs over the whole 2026 catalogue', () => {
  it('converts every def without throwing (option points cover every option)', () => {
    const broken: string[] = [];
    for (const def of ACTIVITY_TYPES_2026) {
      try {
        dbSpecs(def);
      } catch {
        broken.push(def.code);
      }
    }
    expect(broken).toEqual([]);
  });

  it('every converted spec passes shape validation', () => {
    for (const def of ACTIVITY_TYPES_2026) {
      const { evidenceFields, scoring } = dbSpecs(def);
      const fieldsResult = evidenceFieldsSpecSchema.safeParse(evidenceFields);
      const scoringResult = scoringSpecSchema.safeParse(scoring);
      expect(
        fieldsResult.success,
        `${def.code}: ${JSON.stringify(fieldsResult.error?.issues)}`
      ).toBe(true);
      expect(scoringResult.success, def.code).toBe(true);
    }
  });

  it('every converted spec passes the scoring↔fields contract', () => {
    for (const def of ACTIVITY_TYPES_2026) {
      const { evidenceFields, scoring } = dbSpecs(def);
      expect(specProblems(evidenceFields, scoring), def.code).toEqual([]);
    }
  });

  it('embeds points into the scoring select', () => {
    const def = ACTIVITY_TYPES_2026.find((d) => d.code === 'publication_cat_a')!;
    const { evidenceFields } = dbSpecs(def);
    const select = evidenceFields.find((f) => f.kind === 'select' && f.name === 'option');
    expect(select?.kind).toBe('select');
    if (select?.kind === 'select') {
      expect(select.options.find((o) => o.value === 'q1')?.points).toBe(600);
    }
  });

  it('marks page-based codes and only them', () => {
    const pageBased = ACTIVITY_TYPES_2026.filter((d) => dbSpecs(d).scoring.pageBased);
    expect(pageBased.map((d) => d.code).sort()).toEqual([
      'edition_publication',
      'monograph_eu',
      'monograph_ua',
    ]);
  });

  it('itemNumber and maxPerYear survive the conversion', () => {
    const def = ACTIVITY_TYPES_2026.find((d) => d.maxPerYear !== undefined);
    expect(def).toBeDefined();
    const specs = dbSpecs(def!);
    expect(specs.maxPerYear).toBe(def!.maxPerYear);
    expect(specs.itemNumber).toBe(def!.itemNumber);
  });
});

describe('catalogueType', () => {
  it('returns a scorable type with a working evidence schema', () => {
    const type = catalogueType('publication_cat_a');
    expect(type.coefficient).toBe(1);
    expect(type.scoring.kind).toBe('SELECT');
    // The schema is generated from the same fields the engine scores
    expect(type.schema.safeParse({}).success).toBe(false);
  });

  it('every schema rejects an empty object when the type has a required field', () => {
    const withRequired = ACTIVITY_TYPES_2026.filter((t) =>
      (EVIDENCE_FIELDS[t.code] ?? []).some(
        (f) =>
          // A plain switch defaults to off and a conditional box may be empty:
          // neither makes `{}` invalid (5.1 saves with the switch off)
          !('optional' in f && f.optional) &&
          !('requiredWhen' in f && f.requiredWhen) &&
          !(f.kind === 'checkbox' && !f.mustBeTrue)
      )
    );
    expect(withRequired.length).toBeGreaterThan(0);
    for (const def of withRequired) {
      expect(catalogueType(def.code).schema.safeParse({}).success, def.code).toBe(false);
    }
  });

  it('throws a named error for an unknown code', () => {
    expect(() => catalogueType('no_such_indicator')).toThrow(/no_such_indicator/);
  });
});

// Which indicators offer the bulk entity-first dialog on /division-data is a
// column on the row now, fed from the catalogue by dbSpecs. It used to be a
// list of codes in lib/rating/entity-entry.ts, which an admin-built indicator
// of the same shape could never join.
describe('entityFirstEntry', () => {
  it('is carried from the catalogue def into the DB specs', () => {
    expect(dbSpecs(defOf('ndr_execution')).entityFirstEntry).toBe(true);
    expect(dbSpecs(defOf('pedagogical_experience')).entityFirstEntry).toBe(false);
  });

  it('marks exactly the division-managed group-entered indicators', () => {
    const flagged = ACTIVITY_TYPES_2026.filter((d) => dbSpecs(d).entityFirstEntry);
    // 16 until 2026-12-18, when both 2.6 rows moved to the split group entry
    expect(flagged).toHaveLength(14);
    // A person is never entered as a group of one: every flagged indicator is
    // one a division fills in on behalf of several НПП at once.
    for (const def of flagged) {
      expect(def.inputSource, def.code).toBe('DIVISION_MANAGED');
    }
  });
});

describe('splitsAmongGroup (owner, 2026-12-18)', () => {
  it('splits exactly the two 2.6 rows, and they leave the bulk dialog', () => {
    const split = ACTIVITY_TYPES_2026.filter((d) => dbSpecs(d).splitsAmongGroup).map((d) => d.code);
    expect(split).toEqual(['curriculum_development', 'curriculum_update']);
    for (const code of split) expect(dbSpecs(defOf(code)).entityFirstEntry).toBe(false);
  });

  it('asks the level, and the programme from the list only on «Оновлення»', () => {
    const dev = catalogueType('curriculum_development').evidenceFields;
    const upd = catalogueType('curriculum_update').evidenceFields;
    expect(dev.map((f) => f.name)).toEqual(['level', 'specialty']);
    expect(upd.map((f) => f.name)).toEqual(['level', 'specialty']);
    expect(dev[1]).toMatchObject({ kind: 'text', label: 'Освітня програма' });
    expect(dev[1]).not.toHaveProperty('fromProgrammes');
    expect(upd[1]).toMatchObject({ kind: 'text', label: 'Освітня програма', fromProgrammes: true });
  });
});

it('2.4 asks the programme like 2.6, still in the bulk dialog and not split (owner, 2026-12-22)', () => {
  const picked = {
    accreditation_self_analysis: true,
    edu_program_development: false,
    edu_program_update: true,
  };
  for (const [code, fromList] of Object.entries(picked)) {
    const fields = catalogueType(code).evidenceFields;
    expect(
      fields.map((f) => f.name),
      code
    ).toEqual(['level', 'program']);
    expect('fromProgrammes' in fields[1], code).toBe(fromList);
    expect(dbSpecs(defOf(code)), code).toMatchObject({
      entityFirstEntry: true,
      splitsAmongGroup: false,
    });
  }
});

function defOf(code: string) {
  const def = ACTIVITY_TYPES_2026.find((d) => d.code === code);
  if (!def) throw new Error(`no catalogue def for ${code}`);
  return def;
}

describe('3.7 asks the whole book and the own part (owner, 2026-11-29)', () => {
  it.each(['monograph_ua', 'monograph_eu'])('%s', (code) => {
    const t = catalogueType(code);
    const names = t.evidenceFields.map((f) => f.name);
    expect(names).toContain('sheets');
    expect(names).toContain('ownSheets');
    expect(names).not.toContain('coAuthors');
    expect(t.scoring).toMatchObject({ pageBased: true, ownShare: true, minShare: 1.5 });
  });

  it('leaves 2.2 with its co-authors box', () => {
    const names = catalogueType('edition_publication').evidenceFields.map((f) => f.name);
    expect(names).toContain('coAuthors');
    expect(names).not.toContain('ownSheets');
  });
});

describe('3.12: supervisor or defender (owner, 2026-11-30)', () => {
  const t = catalogueType('defense_supervision');

  it('asks the role first, required, with a note under it', () => {
    const role = t.evidenceFields[0];
    expect(role).toMatchObject({ kind: 'select', name: 'role' });
    expect(role.kind === 'select' && role.options.map((o) => o.value)).toEqual([
      'supervisor',
      'defender',
    ]);
    expect(role.kind === 'select' && role.hint).toContain('Характеристик');
    expect(
      t.schema.safeParse({ option: 'phd', candidate: 'Іваненко І. І.', topic: 'Тема' }).success
    ).toBe(false);
  });

  it('scores both roles the same, by the degree', () => {
    expect(t.scoring).toEqual({ kind: 'SELECT' });
  });

  it('links п.6 for the supervisor only', () => {
    expect(
      dbSpecs(ACTIVITY_TYPES_2026.find((d) => d.code === 'defense_supervision')!).licencePositions
    ).toEqual([{ position: 6, when: { field: 'role', in: ['supervisor'] } }]);
  });
});
