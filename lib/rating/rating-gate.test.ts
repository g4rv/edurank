import { describe, expect, it } from 'vitest';
import { uniqueDisciplines } from '@/lib/disciplines/assigned';
import {
  blockedStaff,
  evaluateGate,
  loadFilledGate,
  loadRatingGate,
  nonLecturerIds,
  ratingGate,
  ratingGateDetail,
  type GatingRow,
  type GatingType,
} from './rating-gate';
const m51: GatingType = { id: 't51', itemNumber: '5.1', sectionNumber: 5 };

describe('ratingGate', () => {
  it('is open in a year with no gating indicator', () => {
    expect(ratingGate({ gatingTypes: [], filledTypeIds: new Set() })).toEqual({ open: true });
  });

  it('is closed until the gating indicator has an entry', () => {
    expect(ratingGate({ gatingTypes: [m51], filledTypeIds: new Set() })).toEqual({
      open: false,
      missing: [m51],
    });
    expect(ratingGate({ gatingTypes: [m51], filledTypeIds: new Set(['t51']) })).toEqual({
      open: true,
    });
  });

  it('with several gating indicators needs each of them', () => {
    const other: GatingType = { id: 't52', itemNumber: '5.2', sectionNumber: 5 };
    const gate = ratingGate({ gatingTypes: [m51, other], filledTypeIds: new Set(['t51']) });
    expect(gate).toEqual({ open: false, missing: [other] });
  });
});

describe('ratingGateDetail', () => {
  it('says what happens to the year without the item', () => {
    expect(ratingGateDetail([m51])).toBe(
      'П. 5.1 обов’язковий: якщо не заповнити до закриття рейтингового року, ' +
        'бали за всі інші пункти не буде зараховано.'
    );
  });

  it('names every missing item when several are', () => {
    expect(ratingGateDetail([m51, { id: 'x', itemNumber: '5.2', sectionNumber: 5 }])).toContain(
      'Пункти 5.1, 5.2 обов’язкові'
    );
  });
});

describe('evaluateGate', () => {
  const row: GatingRow = { id: 't51', itemNumber: '5.1', sectionNumber: 5, byDiscipline: true };
  const assigned = uniqueDisciplines(['Фізика', 'Хімія']);
  const entries = (...e: unknown[]) => new Map([['t51', e]]);

  it('without a list one entry opens it, as before', () => {
    expect(
      evaluateGate({ gating: [row], assigned: [], entries: entries({ isLecturer: false }) })
    ).toEqual({ open: true });
    expect(evaluateGate({ gating: [row], assigned: [], entries: entries() }).open).toBe(false);
  });

  it('with a list one entry is not enough — every discipline needs its own', () => {
    const gate = evaluateGate({
      gating: [row],
      assigned,
      entries: entries({ discipline: 'Фізика', isLecturer: true }),
    });
    expect(gate).toMatchObject({ open: false, missingDisciplines: ['Хімія'] });
  });

  it('«Не лектор» on each discipline opens it', () => {
    const gate = evaluateGate({
      gating: [row],
      assigned,
      entries: entries(
        { discipline: 'Фізика', isLecturer: false },
        { discipline: 'Хімія', isLecturer: false }
      ),
    });
    expect(gate).toEqual({ open: true });
  });

  it('a gating indicator that asks for no discipline keeps the one-entry rule even with a list', () => {
    const plain: GatingRow = { ...row, id: 't52', itemNumber: '5.2', byDiscipline: false };
    const gate = evaluateGate({ gating: [plain], assigned, entries: new Map([['t52', [{}]]]) });
    expect(gate).toEqual({ open: true });
  });
});

describe('evaluateGate with a discipline a moderator accepted', () => {
  const gating: GatingRow[] = [
    { id: 't51', itemNumber: '5.1', sectionNumber: 5, byDiscipline: true },
  ];
  const assigned = [
    { name: 'Фізика', nameNormalised: 'фізика', accepted: true },
    { name: 'Хімія', nameNormalised: 'хімія' },
  ];

  it('opens the gate once the other discipline has its entry', () => {
    expect(
      evaluateGate({ gating, assigned, entries: new Map([['t51', [{ discipline: 'Хімія' }]]]) })
    ).toEqual({ open: true });
  });

  it('names only the discipline that still owes one', () => {
    expect(evaluateGate({ gating, assigned, entries: new Map() })).toMatchObject({
      open: false,
      missingDisciplines: ['Хімія'],
    });
  });
});

describe('«не лектор» for the year (owner, 2026-11-30)', () => {
  // One gating indicator (5.1); nobody has an entry
  const fakeTx = (marked: string[]) =>
    ({
      activityType: {
        findMany: async () => [
          { id: 't51', itemNumber: '5.1', evidenceFields: [], section: { number: 5 } },
        ],
      },
      assignedDiscipline: { findMany: async () => [] },
      activity: { findMany: async () => [] },
      staff: { findMany: async () => [] },
      nonLecturer: {
        findMany: async ({ where }: { where: { staffId: { in: string[] }; year: number } }) =>
          where.year === 2026
            ? marked.filter((id) => where.staffId.in.includes(id)).map((staffId) => ({ staffId }))
            : [],
      },
    }) as unknown as Parameters<typeof blockedStaff>[0];

  it('is never blocked at close; the others still are', async () => {
    const blocked = await blockedStaff(fakeTx(['p1']), ['p1', 'p2'], 2026);
    expect([...blocked]).toEqual(['p2']);
  });

  it('only for the year it was given', async () => {
    const blocked = await blockedStaff(fakeTx(['p1']), ['p1'], 2027);
    expect([...blocked]).toEqual(['p1']);
  });

  it('gets no warning', async () => {
    expect((await loadRatingGate(fakeTx(['p1']), 'p1', 2026)).open).toBe(true);
    expect((await loadRatingGate(fakeTx([]), 'p1', 2026)).open).toBe(false);
  });

  // Owner, 2026-12-01: «should have a checkmark so they done the 5.1»
  it('reads as filled — the «Виконано» mark — only in the year given', async () => {
    expect((await loadFilledGate(fakeTx(['p1']), 'p1', 2026)).open).toBe(true);
    expect((await loadFilledGate(fakeTx(['p1']), 'p1', 2027)).open).toBe(false);
    expect((await loadFilledGate(fakeTx([]), 'p1', 2026)).open).toBe(false);
  });

  it('nonLecturerIds names the marked people of the year', async () => {
    expect([...(await nonLecturerIds(fakeTx(['p1']), ['p1', 'p2'], 2026))]).toEqual(['p1']);
    expect([...(await nonLecturerIds(fakeTx(['p1']), ['p1'], 2027))]).toEqual([]);
  });
});
