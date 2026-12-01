import { describe, expect, it } from 'vitest';
import { MAX_MULTIPLIER, multiplierProblem, multiplied, rescored } from './multiplier';

describe('an entry multiplier (owner, 2026-12-01)', () => {
  it('takes whole numbers from 1 to the maximum only', () => {
    for (const ok of [1, 2, 3, MAX_MULTIPLIER]) expect(multiplierProblem(ok)).toBeNull();
    for (const bad of [0, -1, 1.5, MAX_MULTIPLIER + 1, Number.NaN]) {
      expect(multiplierProblem(bad)).not.toBeNull();
    }
  });

  it('multiplies the base points, to two decimals', () => {
    expect(multiplied(200, 3)).toBe(600);
    expect(multiplied(33.33, 3)).toBe(99.99);
    expect(multiplied(150, 1)).toBe(150);
  });

  it('moves a stored score from one multiplier to another exactly', () => {
    expect(rescored(600, 3, 1)).toBe(200);
    expect(rescored(600, 3, 2)).toBe(400);
    expect(rescored(99.99, 3, 2)).toBe(66.66);
    expect(rescored(150, 1, 4)).toBe(600);
  });
});
