import { describe, expect, it } from 'vitest';
import { EXPECTED_IN_RATING, expectedInRating, isNewcomer } from './newcomer';

describe('isNewcomer', () => {
  it('is somebody with 0 years of стаж', () => {
    expect(isNewcomer({ pedagogicalExperience: 0 })).toBe(true);
  });

  it('is not somebody with стаж, nor somebody whose стаж is not filled in', () => {
    expect(isNewcomer({ pedagogicalExperience: 1 })).toBe(false);
    expect(isNewcomer({ pedagogicalExperience: null })).toBe(false);
    expect(isNewcomer({})).toBe(false);
  });
});

describe('expectedInRating', () => {
  it('keeps an empty стаж — a query `not: 0` would drop it', () => {
    expect(EXPECTED_IN_RATING).toEqual({
      OR: [{ pedagogicalExperience: null }, { pedagogicalExperience: { gt: 0 } }],
    });
  });

  it('wraps a where, so an OR already in it is not overwritten', () => {
    const where = { OR: [{ departmentId: 'd1' }] };
    expect(expectedInRating(where)).toEqual({ AND: [where, EXPECTED_IN_RATING] });
  });
});
