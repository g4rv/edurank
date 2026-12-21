import { describe, expect, it } from 'vitest';
import { groupShare, memberScore } from './group-split';

describe('groupShare', () => {
  it('divides the points among the group, two decimals', () => {
    expect(groupShare(80, 3)).toBe(26.67);
    expect(groupShare(80, 4)).toBe(20);
  });

  it('gives a person who worked alone the whole points', () => {
    expect(groupShare(50, 1)).toBe(50);
  });

  it('never divides by less than one person', () => {
    expect(groupShare(80, 0)).toBe(80);
  });
});

describe('memberScore', () => {
  it('multiplies the rounded share, so score ÷ multiplier is the share', () => {
    expect(memberScore(80, 3, 2)).toBe(53.34);
    expect(memberScore(80, 3, 1)).toBe(26.67);
  });
});
