import { describe, expect, it } from 'vitest';
import { fileFieldsOf, mayOpenRatingFile, ratingFileProblem } from './rating-file-rules';
import type { EvidenceField } from './evidence-fields';

// 3.20's PDF (owner, 2026-11-30): one document stored once, reused by colleagues.

describe('ratingFileProblem — may this person put this stored file on this entry?', () => {
  it('lets a colleague reuse a document another person uploaded', () => {
    expect(
      ratingFileProblem({
        staffId: 'b',
        activityTypeId: 't2026',
        holders: [{ staffId: 'a', activityTypeId: 't2026' }],
      })
    ).toBeNull();
  });

  it('refuses the same person putting one document on two entries of one indicator', () => {
    expect(
      ratingFileProblem({
        staffId: 'a',
        activityTypeId: 't2026',
        holders: [{ staffId: 'a', activityTypeId: 't2026' }],
      })
    ).toBe('SAME_PERSON');
  });

  it('lets the same person use it again in another year (another indicator row)', () => {
    expect(
      ratingFileProblem({
        staffId: 'a',
        activityTypeId: 't2027',
        holders: [{ staffId: 'a', activityTypeId: 't2026' }],
      })
    ).toBeNull();
  });
});

describe('mayOpenRatingFile — owner, ADMIN, ННВ only (owner, 2026-11-30)', () => {
  const holders = ['a', 'b'];

  it('opens for a person whose entry holds it', () => {
    expect(mayOpenRatingFile({ staffId: 'b', isAdmin: false, moderates: false }, holders)).toBe(
      true
    );
  });

  it('opens for ADMIN and for a moderating division', () => {
    expect(mayOpenRatingFile({ staffId: 'z', isAdmin: true, moderates: false }, holders)).toBe(
      true
    );
    expect(mayOpenRatingFile({ staffId: 'z', isAdmin: false, moderates: true }, holders)).toBe(
      true
    );
  });

  it('stays closed for anybody else — a head, a deputy', () => {
    expect(mayOpenRatingFile({ staffId: 'z', isAdmin: false, moderates: false }, holders)).toBe(
      false
    );
    expect(mayOpenRatingFile({ staffId: null, isAdmin: false, moderates: false }, holders)).toBe(
      false
    );
  });
});

describe('fileFieldsOf', () => {
  it('names the file boxes of a form', () => {
    const fields: EvidenceField[] = [
      { kind: 'text', name: 'organization', label: 'x' },
      { kind: 'file', name: 'proofFile', label: 'PDF' },
    ];
    expect(fileFieldsOf(fields).map((f) => f.name)).toEqual(['proofFile']);
  });
});
