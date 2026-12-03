import { describe, expect, it } from 'vitest';
import { publicationYearOf, verdictFor } from './publication-year';

describe('publicationYearOf', () => {
  it('takes the bracketed year of an APA description', () => {
    const text =
      'Kuibida, V., & Kokhanets, P. (2026). Evolutionary and ontogenetic transformations of contractile cells. Regulatory Mechanisms in Biosystems, 17(3), e26065. https://www.scopus.com/pages/publications/105045522290?origin=resultslist · DOI 10.15421/0226065';
    expect(publicationYearOf(text)).toEqual({ year: 2026, years: [2026], basis: 'brackets' });
  });

  it('takes the year that stands before the pages in a ДСТУ description', () => {
    const text =
      'Труськавецька І.Я. ЄВРОПЕЙСЬКА РАМКА GREENCOMP. Moderní aspekty vědy: LXXIV. Česká republika: Mezinárodní Ekonomický Institut s.r.o., 2026.С. 383-397';
    expect(publicationYearOf(text)).toMatchObject({ year: 2026, basis: 'citation' });
  });

  it('ignores digits inside a DOI, a link and an ISBN', () => {
    const text =
      'Іваненко І. Назва. Журнал, 2025, № 3. DOI 10.31073/istnauka202603-05 https://x.org/2026/paper ISBN 978-966-2026-12-3';
    expect(publicationYearOf(text)).toMatchObject({ year: 2025, years: [2025], basis: 'citation' });
  });

  it('trusts the first bracketed year over a cited one', () => {
    expect(publicationYearOf('Smith J. (2024). On Lokshyn (2019). Journal, 4.')).toMatchObject({
      year: 2024,
      basis: 'brackets',
    });
  });

  it('refuses to guess among several publication years', () => {
    expect(publicationYearOf('Журнал. 2024. № 3. Передрук. 2026. С. 4-9')).toMatchObject({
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

  it('reads «Editorial2026», «2( 62)2026р.» and a year before the volume', () => {
    expect(publicationYearOf('Lengua y Habla Editorial2026').year).toBe(2026);
    expect(publicationYearOf('Освітні обрії, 2( 62)2026р.').year).toBe(2026);
    expect(publicationYearOf('Спортивний вісник. 2025 №2. С. 132-139.').year).toBe(2025);
    expect(publicationYearOf('Наукові записки. 2025. Вип. 27. С. 85-102.').year).toBe(2025);
  });
});

describe('publicationYearOf — a year that is only in the title', () => {
  it('does not take a year inside the title for the publication year', () => {
    for (const text of [
      'Іваненко І. Відбудова шкіл Київщини у 2025 році: досвід громад. Наукові записки.',
      'Петренко П. Дослідження 1990-х років. Вісник університету.',
      'Сидоренко С. Освіта України в умовах війни (2022). Вісник.',
      'Коваль К. Партизанський рух у 1943 році та його наслідки. Збірник.',
    ]) {
      expect(publicationYearOf(text).year).toBeNull();
    }
  });

  it('does not take an approval date for the publication year', () => {
    const text =
      'Навчальний посібник «Менеджмент». 395 с. Затверджено протоколом No6 ВР УГСП від 30.01.2025.';
    expect(publicationYearOf(text).year).toBeNull();
  });

  it('does not treat a bracketed year deep in the text as the publication year', () => {
    const text =
      'Коваленко К., Мельник М., Шевчук Ш., Бондар Б. Освіта України під час повномасштабної війни: виклики та перспективи вищої школи України (2022). Вісник.';
    expect(publicationYearOf(text).year).toBeNull();
  });

  it('keeps the real year when a title year is there too', () => {
    const text = 'Іваненко І. Відбудова шкіл у 2022 році. Наукові записки. 2025. № 3. С. 10-15.';
    expect(publicationYearOf(text)).toMatchObject({ year: 2025, basis: 'citation' });
  });
});

describe('verdictFor', () => {
  it('keeps this year’s work and drops another year’s', () => {
    expect(verdictFor('Автор А. (2026). Назва.', 2026)).toBe('keep');
    expect(verdictFor('Автор А. (2025). Назва.', 2026)).toBe('old');
    expect(verdictFor('Автор. Назва. Видавець, 2024. С. 3-9.', 2026)).toBe('old');
  });

  it('never hides a work whose only year is in its title', () => {
    expect(verdictFor('Автор А. Відбудова шкіл у 2025 році. Вісник.', 2026)).toBe('unknown');
    expect(verdictFor('Автор А. Дослідження 1990-х років. Вісник.', 2026)).toBe('unknown');
  });

  it('keeps what it cannot read, and a range that reaches this year', () => {
    expect(verdictFor('Назва без року', 2026)).toBe('unknown');
    expect(verdictFor('Журнал, 2025/2026, вип. 3', 2026)).toBe('keep');
    expect(verdictFor('Журнал. 2023. № 3. Передрук. 2024. С. 4-9', 2026)).toBe('unknown');
  });

  it('is a typo to look at, never hidden, when the year is after the target', () => {
    expect(verdictFor('Назва. Випуск 83 2028', 2026)).toBe('unknown');
    expect(verdictFor('Автор А. (2027). Назва.', 2026)).toBe('unknown');
  });
});
