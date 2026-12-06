import { describe, expect, it } from 'vitest';
import { auditPublication } from './publication-year-audit';

const audit = (bibliography: string, publishedOn?: string) =>
  auditPublication({ bibliography, publishedOn, ratingYear: 2026 });

describe('auditPublication', () => {
  it('declines a work whose citation year is old', () => {
    const r = audit(
      'Петренко Н. В. Дистанційний формат взаємодії. Педагогічні науки: теорія та практика. 2023. № 2 (46). С. 86–93.'
    );
    expect(r.verdict).toBe('decline');
    expect(r.year).toBe(2023);
  });

  it('declines an APA year in brackets after the authors', () => {
    expect(
      audit('Petrenko, L. (2022). Church dimension of the war. Axis Europae, 6, 73-88.').verdict
    ).toBe('decline');
  });

  it('keeps the rating year', () => {
    expect(audit('Іваненко І. І. Назва. Вісник. 2026. № 1. С. 5–9.').verdict).toBe('keep');
  });

  it('sends the previous year to review, never declines it', () => {
    const r = audit('Іваненко І. І. Назва. Вісник. 2025. № 1. С. 5–9.');
    expect(r.verdict).toBe('review');
    expect(r.year).toBe(2025);
  });

  it('never reads a year from the title', () => {
    const r = audit('Іваненко І. І. Освіта у 2023 році: підсумки. Вісник. Т. 5.');
    expect(r.verdict).toBe('review');
  });

  it('never reads a year from a link or a DOI', () => {
    const r = audit(
      'Іваненко І. І. Назва. Вісник. https://example.org/archive/2021/12 10.1234/abc-2021-5'
    );
    expect(r.verdict).toBe('review');
    expect(r.years).toEqual([]);
  });

  it('sends a conflict to review: old citation year but 2026 elsewhere', () => {
    const r = audit('Іваненко І. І. Назва (звіт 2026). Вісник. 2023. № 2. С. 5–9.');
    expect(r.verdict).toBe('review');
  });

  it('sends to review when the publication date contradicts an old year', () => {
    expect(audit('Іваненко І. І. Назва. Вісник. 2023. № 2. С. 5–9.', '2026-02-24').verdict).toBe(
      'review'
    );
  });

  it('keeps when there is no year in the text but the date is this year', () => {
    expect(audit('Іваненко І. І. Назва. Вісник.', '2026-02-24').verdict).toBe('keep');
  });

  it('keeps a text whose only years are the rating year or later', () => {
    expect(audit('Бондаренко Т. Навчальний посібник. 300 с. 2026 рік').verdict).toBe('keep');
  });

  it('sends a text with no year to review', () => {
    expect(audit('Іваненко І. І. Назва. Вісник.').verdict).toBe('review');
  });

  it('sends a year after the rating year to review (a typo)', () => {
    expect(audit('Іваненко І. І. Назва. Вісник. 2028. № 1. С. 5–9.').verdict).toBe('review');
  });
});

describe('auditPublication — books', () => {
  it('reads the year of a book from «2026. 164 с.» (Cyrillic с, no word boundary)', () => {
    const r = audit(
      'Ткаченко Н.І. Педагогіка партнерства: навчально-методичний посібник. Київ: Мельник В.М., 2026. 164 с., 9,5 др. арк.'
    );
    expect(r.year).toBe(2026);
    expect(r.verdict).toBe('keep');
  });

  it('declines an old book', () => {
    const r = audit(
      'Савченко Н. І. Вікова фізіологія: навчальний посібник. Переяслав, 2023. 223 с.'
    );
    expect(r.verdict).toBe('decline');
  });

  it('reads a Latin «р.» page count', () => {
    expect(
      audit('Moroz Y. L. Training Manual. Pereiaslav: Dombrovska Y. M., 2026. 324 р.').year
    ).toBe(2026);
  });

  it('does not read an approval date as the year', () => {
    expect(
      audit('Навчальний посібник «Менеджмент». 395 с. Затверджено протоколом No8 від 21.03.2025')
        .verdict
    ).toBe('review');
  });
});
