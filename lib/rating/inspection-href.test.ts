import { describe, expect, it } from 'vitest';
import { inspectionHref, inspectionQuery } from './inspection-href';

describe('inspectionHref', () => {
  it('keeps the view and applies the change', () => {
    expect(inspectionHref({ year: '2025', q: 'Бойко', ind: 'k' }, { person: 'p1' })).toBe(
      '/rating-inspection?year=2025&ind=k&q=%D0%91%D0%BE%D0%B9%D0%BA%D0%BE&person=p1'
    );
  });

  it('removes a parameter set to null or empty', () => {
    expect(inspectionHref({ year: '2025', person: 'p1' }, { person: null })).toBe(
      '/rating-inspection?year=2025'
    );
    expect(inspectionHref({ ind: 'k' }, { ind: '' })).toBe('/rating-inspection');
  });
});

describe('inspectionQuery', () => {
  it('keeps the page’s own string parameters only', () => {
    expect(inspectionQuery({ year: '2026', person: ['a', 'b'], other: 'x', q: '' })).toEqual({
      year: '2026',
    });
  });
});
