import { describe, expect, it } from 'vitest';
import { withParams } from './url-params';

describe('withParams', () => {
  it('sets a value and keeps the others', () => {
    expect(withParams('/staff', 'role=NPP', { q: 'Петренко' })).toBe(
      '/staff?role=NPP&q=%D0%9F%D0%B5%D1%82%D1%80%D0%B5%D0%BD%D0%BA%D0%BE'
    );
  });

  it('removes a key whose value is empty', () => {
    expect(withParams('/staff', 'q=x&role=NPP', { q: '' })).toBe('/staff?role=NPP');
    expect(withParams('/staff', 'q=x', { q: undefined })).toBe('/staff');
  });

  it('goes back to page one when a filter changes', () => {
    expect(withParams('/staff', 'page=7&role=NPP', { role: 'ADMIN' })).toBe('/staff?role=ADMIN');
  });

  it('keeps the page when the change is the page', () => {
    expect(withParams('/staff', 'page=2&role=NPP', { page: '3' })).toBe('/staff?page=3&role=NPP');
  });

  it('keeps the page when asked to', () => {
    expect(withParams('/rating', 'page=2', { year: '2025' }, { keepPage: true })).toBe(
      '/rating?page=2&year=2025'
    );
  });

  it('returns the bare path when nothing is left', () => {
    expect(withParams('/audit', null, {})).toBe('/audit');
  });
});
