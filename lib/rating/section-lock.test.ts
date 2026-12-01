import { describe, expect, it } from 'vitest';
import { departmentRatingLockProblem, sectionLockProblem } from './section-lock';

const locked = { number: 3, lockedAt: new Date('2026-12-01T10:00:00Z') };
const open = { number: 3, lockedAt: null };

describe('a rating section closed before the year (owner, 2026-12-01)', () => {
  it('refuses everybody but ADMIN, naming the section', () => {
    for (const role of ['USER', 'EDITOR']) {
      expect(sectionLockProblem(role, locked)).toContain('Розділ 3');
    }
    expect(sectionLockProblem('ADMIN', locked)).toBeNull();
  });

  it('lets anybody through an open section', () => {
    expect(sectionLockProblem('USER', open)).toBeNull();
    expect(sectionLockProblem('EDITOR', open)).toBeNull();
  });
});

describe('the department rating closed before the year (owner, 2026-12-01)', () => {
  it('refuses everybody but ADMIN', () => {
    expect(departmentRatingLockProblem('USER', new Date())).not.toBeNull();
    expect(departmentRatingLockProblem('EDITOR', new Date())).not.toBeNull();
    expect(departmentRatingLockProblem('ADMIN', new Date())).toBeNull();
  });

  it('is open while no date is set', () => {
    expect(departmentRatingLockProblem('USER', null)).toBeNull();
  });
});
