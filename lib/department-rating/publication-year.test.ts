import { describe, expect, it } from 'vitest';
import { publicationYearOf, verdictFor } from './publication-year';

describe('publicationYearOf', () => {
  it('takes the bracketed year of an APA description', () => {
    const text =
      'Kuibida, V., & Kokhanets, P. (2026). Evolutionary and ontogenetic transformations of contractile cells. Regulatory Mechanisms in Biosystems, 17(3), e26065. https://www.scopus.com/pages/publications/105045522290?origin=resultslist · DOI 10.15421/0226065';
    expect(publicationYearOf(text)).toEqual({ year: 2026, years: [2026], basis: 'brackets' });
  });

  it('takes the only year of a ДСТУ description', () => {
    const text =
      'Труськавецька І.Я. ЄВРОПЕЙСЬКА РАМКА GREENCOMP. Moderní aspekty vědy: LXXIV. Česká republika: Mezinárodní Ekonomický Institut s.r.o., 2026.С. 383-397';
    expect(publicationYearOf(text)).toMatchObject({ year: 2026, basis: 'single' });
  });

  it('ignores digits inside a DOI, a link and an ISBN', () => {
    const text =
      'Іваненко І. Назва. Журнал, 2025, № 3. DOI 10.31073/istnauka202603-05 https://x.org/2026/paper ISBN 978-966-2026-12-3';
    expect(publicationYearOf(text)).toMatchObject({ year: 2025, years: [2025], basis: 'single' });
  });

  it('trusts the first bracketed year over a cited one', () => {
    expect(publicationYearOf('Smith J. (2024). On Lokshyn (2019). Journal, 4.')).toMatchObject({
      year: 2024,
      basis: 'brackets',
    });
  });

  it('refuses to guess among several years with none in brackets', () => {
    expect(publicationYearOf('Журнал, 2024–2026, вип. 3')).toMatchObject({
      year: null,
      years: [2024, 2026],
      basis: 'several',
    });
  });

  it('says so when there is no year', () => {
    expect(publicationYearOf('Просто назва без року, с. 12-30')).toEqual({
      year: null,
      years: [],
      basis: 'none',
    });
  });

  it('does not take a page number or an article id for a year', () => {
    expect(publicationYearOf('Назва. Журнал, 17(3), e26065, с. 1990')).toMatchObject({
      years: [1990],
    });
  });
});

describe('verdictFor', () => {
  it('keeps this year’s work and drops another year’s', () => {
    expect(verdictFor('Автор (2026). Назва.', 2026)).toBe('keep');
    expect(verdictFor('Автор (2025). Назва.', 2026)).toBe('old');
    expect(verdictFor('Автор. Назва. Видавець, 2024.', 2026)).toBe('old');
  });

  it('keeps what it cannot read, and a range that reaches this year', () => {
    expect(verdictFor('Назва без року', 2026)).toBe('unknown');
    expect(verdictFor('Журнал, 2025/2026, вип. 3', 2026)).toBe('keep');
    expect(verdictFor('Журнал, 2023, 2024, вип. 3', 2026)).toBe('unknown');
  });
});

describe('publicationYearOf — a year stuck to a letter', () => {
  it('reads «Editorial2026» and «2( 62)2026р.»', () => {
    expect(publicationYearOf('Lengua y Habla Editorial2026').year).toBe(2026);
    expect(publicationYearOf('Освітні обрії, 2( 62)2026р.').year).toBe(2026);
  });
});

describe('verdictFor — a year after the target', () => {
  it('is a typo to look at, never hidden', () => {
    expect(verdictFor('Назва. Випуск 83 2028', 2026)).toBe('unknown');
    expect(verdictFor('Автор (2027). Назва.', 2026)).toBe('unknown');
  });
});
