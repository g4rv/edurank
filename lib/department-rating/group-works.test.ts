import { describe, expect, it } from 'vitest';
import { EVIDENCE_FIELDS } from '@/lib/rating/evidence-fields';
import { DERIVATIONS_2026 } from './catalogue-2026';
import {
  authorCount,
  entryKeys,
  groupWorks,
  matchesWhen,
  needsCheckCount,
  type WorkEntry,
} from './group-works';

const article = DERIVATIONS_2026['7.1'].from[0];
const monograph = DERIVATIONS_2026['6.1'].from[0];
const patent = DERIVATIONS_2026['13.2'].from[0];

const keysOf = (source: typeof article, evidence: Record<string, unknown>) =>
  entryKeys(source, EVIDENCE_FIELDS[source.code], evidence);

const entry = (staffId: string, keys: string[], text = `Текст ${staffId}`): WorkEntry => ({
  staffId,
  staffName: `Особа ${staffId}`,
  keys,
  text,
});

describe('matchesWhen', () => {
  it('takes only the options the line names', () => {
    expect(matchesWhen(article, { option: 'q1' })).toBe(true);
    expect(matchesWhen(article, { option: 'q3_4' })).toBe(false);
    expect(matchesWhen(article, {})).toBe(false);
  });

  it('takes everything when the line names no option', () => {
    expect(matchesWhen(patent, {})).toBe(true);
  });
});

describe('entryKeys', () => {
  it('reads one DOI however it was typed', () => {
    const bare = keysOf(article, { doi: '10.1000/ABC123' });
    const asUrl = keysOf(article, { doi: 'https://doi.org/10.1000/abc123' });
    expect(bare).toEqual(['doi:10.1000/abc123']);
    expect(asUrl).toEqual(bare);
  });

  it('reads a DOI pasted into the link box as that DOI', () => {
    expect(keysOf(article, { link: 'https://doi.org/10.1000/abc123' })).toEqual([
      'doi:10.1000/abc123',
    ]);
  });

  it('gives no key for a link that is not a DOI — one page names many articles', () => {
    // A journal issue's page, pasted for two different articles (prod, 2026-11-26)
    expect(
      keysOf(article, { link: 'https://perspectives.pp.ua/index.php/pis/issue/view/437' })
    ).toEqual([]);
  });

  it('folds ISBN-10 and ISBN-13 of one book into one key', () => {
    expect(keysOf(monograph, { isbn: '0-306-40615-2' })).toEqual(['isbn:9780306406157']);
    expect(keysOf(monograph, { isbn: '978-0-306-40615-7' })).toEqual(['isbn:9780306406157']);
  });

  it('gives no key for a DOI with a link glued onto it', () => {
    // Production, 2026-11-26: «10.52058/…-2(60)» with the issue's address pasted
    // straight after it passed as a DOI of its own and kept a co-author's entry
    // of the same article apart — one article counted twice.
    expect(
      keysOf(article, {
        doi: '10.52058/2786-4952-2026-2(60)https://perspectives.pp.ua/index.php/pis/issue/view/449',
      })
    ).toEqual([]);
  });

  it('reads one DOI typed with or without a hyphen as one', () => {
    // Production, 2026-11-26: «…-6(64)-895-907» and «…-6(64)895-907», one article
    expect(keysOf(article, { doi: '10.52058/2786-4952-2026-6(64)895-907' })).toEqual(
      keysOf(article, { doi: '10.52058/2786-4952-2026-6(64)-895-907' })
    );
  });

  it('keeps every letter and digit of a DOI, dropping only hyphens and spaces', () => {
    expect(keysOf(article, { doi: '10.5281/zenodo.14625032' })).toEqual([
      'doi:10.5281/zenodo.14625032',
    ]);
    expect(keysOf(article, { doi: '10.31392/UDU-nc.series15.2026.04(204).20' })).toEqual([
      'doi:10.31392/udunc.series15.2026.04(204).20',
    ]);
  });

  it('reads a Web of Science record link as that record', () => {
    // Its accession number names one article, as a DOI does (prod, 2026-11-26)
    const link = 'https://www.webofscience.com/wos/woscc/full-record/WOS:001698165500011';
    expect(keysOf(article, { link })).toEqual(['wos:001698165500011']);
    expect(
      keysOf(article, { link: 'https://www.webofscience.com/wos/woscc/smart-search' })
    ).toEqual([]);
  });

  it('gives no key for an identifier that is not valid', () => {
    expect(keysOf(monograph, { isbn: '978-0-306-40615-8' })).toEqual([]);
    expect(keysOf(article, { doi: 'немає' })).toEqual([]);
  });

  it('keeps only letters and digits of a number', () => {
    expect(keysOf(patent, { registrationNumber: '№ 123-45' })).toEqual(['number:12345']);
  });
});

describe('groupWorks', () => {
  it('counts a work two co-authors entered once', () => {
    const works = groupWorks([entry('a', ['isbn:1']), entry('b', ['isbn:1'])]);
    expect(works).toHaveLength(1);
    expect(works[0]).toMatchObject({ entryCount: 2, matchedBy: 'isbn' });
    expect(works[0].authors.map((a) => a.staffId)).toEqual(['a', 'b']);
  });

  it('joins through a chain of keys', () => {
    const works = groupWorks([
      entry('a', ['doi:x']),
      entry('b', ['doi:x', 'isbn:y']),
      entry('c', ['isbn:y']),
    ]);
    expect(works).toHaveLength(1);
    expect(works[0].entryCount).toBe(3);
  });

  it('never joins through a shared key two entries whose DOIs differ', () => {
    // Two articles of one збірник: one ISBN, two DOIs
    const works = groupWorks([entry('a', ['doi:x', 'isbn:z']), entry('b', ['doi:y', 'isbn:z'])]);
    expect(works).toHaveLength(2);
  });

  it('keeps two articles apart when one person pasted the same issue page for both', () => {
    // Production, 2026-11-26: four articles of «Перспективи та інновації науки»
    // showed as two, under other articles' titles.
    const issue = 'https://perspectives.pp.ua/index.php/pis/issue/view/437';
    const mk = (staffId: string, evidence: Record<string, unknown>, text: string) =>
      entry(staffId, keysOf(article, { option: 'q1', ...evidence }), text);
    const works = groupWorks([
      mk(
        'bond',
        { doi: '10.52058/2786-4952-2026-1(59)-2319-2330', link: issue },
        'Ефективність програми фітнес-гімнастики'
      ),
      mk(
        'bond',
        { doi: '10.52058/2786-4952-2026-1(59)-2339-2361', link: issue },
        'Оцінка та відновлення функціональних резервів'
      ),
      mk(
        'grin',
        { link: 'https://doi.org/10.52058/2786-4952-2026-1(59)-2319-2330' },
        'Козубенко Ю.Л. та ін. Ефективність програми'
      ),
      mk(
        'grin',
        { link: 'https://doi.org/10.52058/2786-4952-2026-1(59)-2339-2361' },
        'Коцур Н.І. та ін. Оцінка та відновлення'
      ),
    ]);
    expect(works).toHaveLength(2);
    expect(works.map((w) => w.entryCount)).toEqual([2, 2]);
    expect(works.map((w) => w.matchedBy)).toEqual(['doi', 'doi']);
  });

  it('keeps apart two articles with no DOI that share an issue page', () => {
    const issue = 'https://journal.example/issue/12';
    const works = groupWorks([
      entry(
        'a',
        keysOf(article, { option: 'q1', link: issue }),
        'Перша стаття про реабілітацію школярів'
      ),
      entry(
        'b',
        keysOf(article, { option: 'q1', link: issue }),
        'Друга стаття про безпеку праці на виробництві'
      ),
    ]);
    expect(works).toHaveLength(2);
  });

  it('joins by text a co-author whose DOI box holds a glued-on link', () => {
    const issue = 'https://perspectives.pp.ua/index.php/pis/issue/view/449';
    const text =
      'Горденко С.І., Єрічева Т.Ю., Бондарчук В.І., Бондарчук А.Г. Фізична реабілітація працівників як інструмент зниження професійних ризиків та виробничого травматизму. № 2(60) 2026. С. 2108-2120';
    const works = groupWorks([
      entry(
        'bond',
        keysOf(article, {
          option: 'q1',
          doi: '10.52058/2786-4952-2026-2(60)-2108-2119',
          link: issue,
        }),
        text
      ),
      entry(
        'yer',
        keysOf(article, {
          option: 'q1',
          doi: `10.52058/2786-4952-2026-2(60)${issue}`,
          link: issue,
        }),
        text
      ),
    ]);
    expect(works).toHaveLength(1);
    expect(works[0]).toMatchObject({ entryCount: 2, matchedBy: 'title' });
  });

  it('joins an article whose co-authors gave its title in two languages, by its WoS record', () => {
    const record = 'https://www.webofscience.com/wos/woscc/full-record/WOS:001698165500011';
    const works = groupWorks([
      entry(
        'a',
        keysOf(article, { option: 'q1', link: record }),
        'Pedagogical principles for using ICT'
      ),
      entry(
        'b',
        keysOf(article, { option: 'q1', link: record }),
        'Principios pedagógicos para el uso de las TIC'
      ),
    ]);
    expect(works).toHaveLength(1);
    expect(works[0].matchedBy).toBe('wos');
  });

  it('keeps entries with different keys apart', () => {
    expect(groupWorks([entry('a', ['isbn:1']), entry('b', ['isbn:2'])])).toHaveLength(2);
  });

  it('lists each author once when one person entered a work twice', () => {
    const [work] = groupWorks([entry('a', ['doi:x']), entry('a', ['doi:x'])]);
    expect(work.authors).toHaveLength(1);
    expect(work.entryCount).toBe(2);
  });

  it('joins the same title typed with other case, quotes or a dot, with no check needed', () => {
    const works = groupWorks([
      entry('a', [], 'Професійна підготовка майбутніх фахівців в умовах інтернаціоналізації'),
      entry('b', [], '«Професійна підготовка майбутніх фахівців в умовах інтернаціоналізації»;'),
      entry('c', [], 'ПРОФЕСІЙНА ПІДГОТОВКА МАЙБУТНІХ ФАХІВЦІВ В УМОВАХ ІНТЕРНАЦІОНАЛІЗАЦІЇ.'),
    ]);
    expect(works).toHaveLength(1);
    expect(works[0]).toMatchObject({
      entryCount: 3,
      matchedBy: 'title',
      needsCheck: false,
      variants: [],
    });
    expect(works[0].authors.map((a) => a.staffId)).toEqual(['a', 'b', 'c']);
  });

  it('joins alike texts but marks them for a check, keeping every spelling', () => {
    const works = groupWorks([
      entry('a', [], 'Іваненко О. Основи теорії управління освітою. Київ, 2026. 200 с.'),
      entry('b', [], 'Іваненко О.О. Основи теорії управління освітою. Київ, 2026. 200 с.'),
      entry('c', [], 'Петренко П. Методика викладання хімії у школі. Львів, 2025.'),
    ]);
    expect(works).toHaveLength(2);
    expect(works[0]).toMatchObject({ entryCount: 2, matchedBy: 'similar', needsCheck: true });
    expect(works[0].variants).toHaveLength(2);
    expect(works[1].needsCheck).toBe(false);
    expect(needsCheckCount(works)).toBe(1);
  });

  it('never joins by text two entries whose identifiers differ', () => {
    const title = 'Основи теорії управління освітою: монографія';
    const works = groupWorks([entry('a', ['isbn:1'], title), entry('b', ['isbn:2'], title)]);
    expect(works).toHaveLength(2);
  });

  it('joins by text an entry with a key and one without', () => {
    const title = 'Основи теорії управління освітою: монографія';
    const works = groupWorks([entry('a', ['isbn:1'], title), entry('b', [], title)]);
    expect(works).toHaveLength(1);
    expect(works[0].matchedBy).toBe('title');
  });

  it('does not join a part 1 and a part 2', () => {
    const works = groupWorks([
      entry('a', [], 'Методика навчання хімії у закладах освіти. Частина 1'),
      entry('b', [], 'Методика навчання хімії у закладах освіти. Частина 2'),
    ]);
    expect(works).toHaveLength(2);
  });

  it('counts each author once across the works', () => {
    const works = groupWorks([
      entry('a', ['isbn:1']),
      entry('b', ['isbn:1']),
      entry('a', ['isbn:2']),
    ]);
    expect(authorCount(works)).toBe(2);
  });

  it('has no match kind for a work of one entry', () => {
    expect(groupWorks([entry('a', ['isbn:1'])])[0].matchedBy).toBeNull();
  });

  it('is empty for no entries', () => {
    expect(groupWorks([])).toEqual([]);
  });
});
