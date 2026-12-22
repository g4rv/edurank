import { describe, expect, it } from 'vitest';
import {
  allowedSections,
  groupEntries,
  indicatorStats,
  inspectedPeople,
  neighbours,
  parseSectionList,
  pickSection,
  sectionRank,
  sortPeople,
  type InspectedEntry,
  type LightEntry,
  type RankedPerson,
} from './inspection';
import { compareItemNumbers } from './achievement-rows';

const person = (id: string, name: string, s3: number): RankedPerson => ({
  id,
  name,
  department: 'Кафедра',
  faculty: 'Факультет',
  partTimeDepartments: [],
  sections: [0, 0, s3, 0, 0],
});

const line = (
  staffId: string,
  indicatorKey: string,
  score: number,
  counted = true,
  discarded = !counted
): LightEntry => ({
  staffId,
  indicatorKey,
  score,
  counted,
  discarded,
});

describe('allowedSections', () => {
  it('gives ADMIN every section whatever the grant says', () => {
    expect(allowedSections('ADMIN', [])).toEqual([1, 2, 3, 4, 5]);
  });

  it('gives anybody else their grant, cleaned and in order', () => {
    expect(allowedSections('USER', [3])).toEqual([3]);
    expect(allowedSections('EDITOR', [4, 3, 3, 9, 0])).toEqual([3, 4]);
    expect(allowedSections('USER', [])).toEqual([]);
  });
});

describe('pickSection', () => {
  it('takes an allowed section and falls back to the first otherwise', () => {
    expect(pickSection([3, 4], '4')).toBe(4);
    expect(pickSection([3], '1')).toBe(3);
    expect(pickSection([3], undefined)).toBe(3);
    expect(pickSection([], '3')).toBeNull();
  });
});

describe('parseSectionList', () => {
  it('reads one or several sections', () => {
    expect(parseSectionList('3')).toEqual([3]);
    expect(parseSectionList('4, 3,3')).toEqual([3, 4]);
  });

  it('refuses a typo instead of granting less', () => {
    expect(parseSectionList('3,6')).toEqual({ error: '«6» — не номер розділу (1–5)' });
    expect(parseSectionList('три')).toHaveProperty('error');
    expect(parseSectionList(' ')).toHaveProperty('error');
  });
});

describe('inspectedPeople', () => {
  const people = [
    person('a', 'Андрієнко', 300),
    person('b', 'Бойко', 120),
    person('c', 'Coval', 0),
  ];
  const entries = [
    line('a', 't1', 200),
    line('a', 't2', 100),
    line('b', 't1', 120),
    line('b', 't1', 80, false),
    line('x', 't1', 50), // somebody the year does not rank
  ];

  it('lists everybody ranked, with the STORED section score', () => {
    const rows = inspectedPeople(people, entries, 3, null);
    expect(rows.map((r) => [r.id, r.score, r.entries, r.discarded])).toEqual([
      ['a', 300, 2, 0],
      ['b', 120, 1, 1],
      ['c', 0, 0, 0],
    ]);
  });

  it('narrows to the people with a line under the indicator, scored by those lines', () => {
    const rows = inspectedPeople(people, entries, 3, 't1');
    expect(rows.map((r) => [r.id, r.score, r.entries, r.discarded])).toEqual([
      ['a', 200, 1, 0],
      ['b', 120, 1, 1],
    ]);
  });

  it('does not call a line of a switched-off indicator discarded', () => {
    const [row] = inspectedPeople(
      [person('a', 'Бойко', 0)],
      [line('a', 't1', 50, false, false)],
      3,
      null
    );
    expect([row.entries, row.discarded]).toEqual([0, 0]);
  });
});

describe('sortPeople', () => {
  const rows = inspectedPeople(
    [person('a', 'Бойко', 100), person('b', 'Андрієнко', 100), person('c', 'Вовк', 300)],
    [line('c', 't', 300), line('a', 't', 50), line('a', 't', 50)],
    3,
    null
  );

  it('ranks by score, ties by name', () => {
    expect(sortPeople(rows, 'score', 'desc').map((r) => r.name)).toEqual([
      'Вовк',
      'Андрієнко',
      'Бойко',
    ]);
  });

  it('sorts by name and by the number of lines', () => {
    expect(sortPeople(rows, 'name', 'asc').map((r) => r.name)).toEqual([
      'Андрієнко',
      'Бойко',
      'Вовк',
    ]);
    expect(sortPeople(rows, 'entries', 'desc').map((r) => r.name)).toEqual([
      'Бойко',
      'Вовк',
      'Андрієнко',
    ]);
  });
});

describe('sectionRank', () => {
  const people = [person('a', 'А', 300), person('b', 'Б', 120), person('c', 'В', 120)];

  it('shares a place between equal scores', () => {
    expect(sectionRank(people, 3, 'a')).toEqual({ place: 1, of: 3 });
    expect(sectionRank(people, 3, 'b')).toEqual({ place: 2, of: 3 });
    expect(sectionRank(people, 3, 'c')).toEqual({ place: 2, of: 3 });
  });

  it('has no place for somebody the year does not rank', () => {
    expect(sectionRank(people, 3, 'x')).toBeNull();
  });
});

describe('neighbours', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('finds who comes before and after', () => {
    expect(neighbours(list, 'b')).toEqual({ prev: { id: 'a' }, next: { id: 'c' }, index: 1 });
    expect(neighbours(list, 'a').prev).toBeNull();
    expect(neighbours(list, 'c').next).toBeNull();
  });

  it('has none for somebody not in the list', () => {
    expect(neighbours(list, 'x')).toEqual({ prev: null, next: null, index: -1 });
    expect(neighbours(list, null).index).toBe(-1);
  });
});

describe('indicatorStats', () => {
  it('counts every indicator, the empty ones too, and only ranked people', () => {
    const stats = indicatorStats(
      [
        { key: 't1', itemNumber: '3.1', label: 'Перший' },
        { key: 't2', itemNumber: '3.2', label: 'Другий' },
      ],
      [line('a', 't1', 100.1), line('a', 't1', 0.2), line('b', 't1', 5, false), line('x', 't1', 9)],
      new Set(['a', 'b'])
    );
    expect(stats.map((s) => [s.key, s.entries, s.people, s.score])).toEqual([
      ['t1', 2, 1, 100.3],
      ['t2', 0, 0, 0],
    ]);
  });
});

describe('groupEntries', () => {
  const entry = (
    id: string,
    key: string,
    itemNumber: string,
    score: number,
    counted = true
  ): InspectedEntry => ({
    id,
    indicatorKey: key,
    itemNumber,
    label: `Показник ${itemNumber}`,
    score,
    counted,
    discarded: !counted,
    statusLabel: '',
    removeReason: null,
    source: null,
    date: null,
    items: [],
    summary: '',
  });

  it('groups by indicator in catalogue order and sums what counts', () => {
    const groups = groupEntries(
      [
        entry('1', 'k10', '3.10', 50),
        entry('2', 'k9', '3.9', 20),
        entry('3', 'k10', '3.10', 30, false),
        entry('4', 'k9', '3.9', 0.1),
      ],
      compareItemNumbers
    );
    expect(groups.map((g) => [g.itemNumber, g.score, g.entries.length])).toEqual([
      ['3.9', 20.1, 2],
      ['3.10', 50, 2],
    ]);
  });
});
