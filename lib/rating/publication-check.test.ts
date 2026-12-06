import { describe, expect, it } from 'vitest';
import type { PublicationRow } from '@/lib/queries/list-publication-audit';
import {
  checkRows,
  groupWorks,
  textHash,
  type CheckEntry,
  type CheckFile,
} from './publication-check';

const Y = 2026;

function row(id: string, over: Partial<PublicationRow> = {}): PublicationRow {
  return {
    activityId: id,
    staffId: `s-${id}`,
    staffName: `Особа ${id}`,
    department: 'Кафедра',
    faculty: 'Факультет',
    itemNumber: '3.11',
    indicator: 'Публікація',
    bibliography: `Стаття ${id}. Журнал. 2026. № 1. С. 1–5.`,
    link: '',
    doi: '',
    publishedOn: null,
    score: 100,
    createdAt: new Date('2026-11-01'),
    verified: false,
    verdict: 'keep',
    year: 2026,
    years: [2026],
    basis: 'cited',
    reason: '',
    ...over,
  } as PublicationRow;
}

function entry(r: PublicationRow, over: Partial<CheckEntry> = {}): CheckEntry {
  return {
    hash: textHash(r.bibliography),
    year: 2026,
    stage: 'p1',
    note: '',
    problems: [],
    ...over,
  };
}

function file(entries: Record<string, CheckEntry>, over: Partial<CheckFile> = {}): CheckFile {
  return { year: Y, createdAt: '2026-12-05T00:00:00Z', entries, same: [], flagged: [], ...over };
}

describe('checkRows', () => {
  it('takes the check’s stage while the text is the one it read', () => {
    const r = row('a', { verdict: 'review', year: null });
    const [c] = checkRows([r], file({ a: entry(r, { year: 2024, stage: 'old' }) }), Y);
    expect(c).toMatchObject({ state: 'checked', stage: 'old', stageYear: 2024 });
  });

  it('ignores whitespace when matching the text', () => {
    const r = row('a');
    const [c] = checkRows(
      [{ ...r, bibliography: `  ${r.bibliography.replace(/ /g, '  ')} ` }],
      file({ a: entry(r) }),
      Y
    );
    expect(c.state).toBe('checked');
  });

  it('falls back to the automatic reader for a new or edited entry', () => {
    const fresh = row('n', { verdict: 'decline', year: 2023 });
    const edited = row('e', { verdict: 'review', year: 2025 });
    const out = checkRows(
      [fresh, edited],
      file({ e: entry(row('e', { bibliography: 'інший текст' }), { stage: 'p3', year: null }) }),
      Y
    );
    expect(out[0]).toMatchObject({ state: 'new', stage: 'old', stageYear: 2023 });
    expect(out[1]).toMatchObject({ state: 'changed', stage: 'p2', stageYear: 2025 });
  });

  it('moves a work to the source’s year once its description is put in', () => {
    const before = row('a', { verdict: 'review', year: null, bibliography: 'Назва без джерела' });
    const fixed = 'Назва. Журнал. 2024. № 2. С. 3–9.';
    const found = {
      found: true,
      confidence: 'high' as const,
      year: 2024,
      url: null,
      doi: null,
      fixed,
      note: '',
    };
    const f = file({ a: entry(before, { stage: 'p3', year: null, note: 'немає року', found }) });
    const [c] = checkRows([{ ...before, bibliography: fixed }], f, Y);
    expect(c).toMatchObject({ state: 'fixed', stage: 'old', stageYear: 2024 });
  });

  it('gives the reason a p3 entry is there', () => {
    const r = row('a', { verdict: 'review', year: null });
    const [c] = checkRows(
      [r],
      file({
        a: entry(r, { stage: 'p3', year: null, note: 'немає року', problems: ['немає джерела'] }),
      }),
      Y
    );
    expect(c.why).toBe('немає року; немає джерела');
  });
});

describe('groupWorks', () => {
  const rowsOf = (rs: PublicationRow[], f: CheckFile) => checkRows(rs, f, Y);

  it('joins the co-authors’ entries of one work and shows the fullest usable text', () => {
    const a = row('a', { bibliography: 'Коротко 2026' });
    const b = row('b');
    const f = file(
      { a: entry(a, { stage: 'p3', year: null, note: 'неповний' }), b: entry(b) },
      { same: [['a', 'b']] }
    );
    const works = groupWorks(rowsOf([a, b], f), f, Y);
    expect(works).toHaveLength(1);
    expect(works[0]).toMatchObject({ stage: 'p1', year: 2026 });
    expect(works[0].best.activityId).toBe('b');
    expect(works[0].notes).toEqual(['Особа a: неповний']);
  });

  it('sends a work whose co-authors name different years to p3', () => {
    const a = row('a');
    const b = row('b');
    const f = file(
      { a: entry(a), b: entry(b, { year: 2025, stage: 'p2' }) },
      { same: [['a', 'b']] }
    );
    const [w] = groupWorks(rowsOf([a, b], f), f, Y);
    expect(w.stage).toBe('p3');
    expect(w.notes).toContain('Співавтори вказали різні роки: 2025, 2026');
  });

  it('keeps an entry before the previous year alone', () => {
    const a = row('a');
    const b = row('b');
    const f = file(
      { a: entry(a), b: entry(b, { year: 2023, stage: 'old' }) },
      { same: [['a', 'b']] }
    );
    const works = groupWorks(rowsOf([a, b], f), f, Y);
    expect(works.map((w) => [w.stage, w.members.length])).toEqual(
      expect.arrayContaining([
        ['p1', 1],
        ['old', 1],
      ])
    );
  });

  it('notes one person entering the same work twice, and a shared DOI', () => {
    const a = row('a');
    const b = row('b', { staffId: 's-a', staffName: 'Особа a', itemNumber: '3.9' });
    const c = row('c');
    const f = file(
      { a: entry(a), b: entry(b), c: entry(c) },
      { same: [['a', 'b']], flagged: [{ a: 'a', b: 'c', kind: 'wrongDoi', reason: '' }] }
    );
    const works = groupWorks(rowsOf([a, b, c], f), f, Y);
    const ab = works.find((w) => w.members.length === 2)!;
    expect(ab.notes).toContain(
      'Особа a вніс(-ла) цю роботу 2 рази (п. 3.11, 3.9) — бали нараховано кожного разу'
    );
    expect(ab.notes).toContain('Співавтори внесли в різні пункти: 3.11, 3.9');
    expect(ab.notes).toContain('Той самий DOI, що в іншої статті (Особа c) — перевірте DOI');
  });

  it('works without a check file, one entry a work', () => {
    const works = groupWorks(checkRows([row('a'), row('b')], null, Y), null, Y);
    expect(works).toHaveLength(2);
    expect(works.every((w) => w.stage === 'p1' && w.members[0].state === 'new')).toBe(true);
  });
});
