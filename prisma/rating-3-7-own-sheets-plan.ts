import { monographSheetsFields, type EvidenceField } from '../lib/rating/evidence-fields';
import { bookSheets, personalSheets, roundSheets, type ScoringSpec } from '../lib/specs/scoring';

// What `db:rating-3-7-own-sheets` does to one 3.7 form and one entry — pure, so
// the tests drive it. See the script for the why.

export const OWN_SHEETS_CODES = ['monograph_ua', 'monograph_eu'] as const;

/**
 * The 8 chapters the owner accepted (2026-11-29) → the whole book in друк. арк.
 * (pages ÷ 24, the app's rule). Where the bibliography gives no total, the last
 * page of the chapter stands in — a floor, and well over 5 either way.
 */
export const WHOLE_BOOK_SHEETS: Record<string, { who: string; whole: number }> = {
  cmvtg1su6035k01qtmgrxireq: { who: 'Єрічева Т. Ю.', whole: 14.7 }, // ≥ 353 с.
  cmw964wu901wg01n0kv6wovmn: { who: 'Блистів Т. І.', whole: 20.5 }, // 492 с.
  cmvtvqh8j03we01qtalo9wetn: { who: 'Борисова Н. В.', whole: 21.3 }, // 512 с.
  // The same chapter, re-entered by her on 27 Nov 2026 (the id above was deleted)
  cmwyvs0ip021p01q18oryq0p0: { who: 'Борисова Н. В.', whole: 21.3 }, // 512 с.
  cmvgb2yvd00ba01n0b8oibxw6: { who: 'Каменська І. С.', whole: 12.5 }, // 300 с.
  cmwwmo7np00hz01q1whfvdxzj: { who: 'Кузнєцов Є. С.', whole: 26.9 }, // 645 с.
  cmvm9t6yp00hh01qtlc5vo4lm: { who: 'Кузнєцова Т. В.', whole: 6.1 }, // ≥ 147 с.
  cmwyozbdp01hc01q1y971n3mm: { who: 'Литвин А. Ф.', whole: 12.5 }, // 300 с.
  cmwwc5tly00bu01q1uad48kk9: { who: 'Левченко І. М.', whole: 12.5 }, // 300 с.
};

const OLD_NOTE = 'друковані аркуші / співавтори';
const NEW_NOTE = 'мій обсяг (друк. арк.)';

export type FormPlan =
  | { kind: 'done' }
  | { kind: 'unexpected'; reason: string }
  | {
      kind: 'change';
      evidenceFields: EvidenceField[];
      scoring: ScoringSpec;
      coefficientNote: string | null;
    };

/** The form: «Кількість співавторів» → «Мій обсяг», the whole book relabelled */
export function planForm(type: {
  evidenceFields: unknown;
  scoring: unknown;
  coefficientNote: string | null;
}): FormPlan {
  const scoring = type.scoring as ScoringSpec;
  if (scoring.ownShare) return { kind: 'done' };
  if (!scoring.pageBased) return { kind: 'unexpected', reason: 'правило не за аркушами' };
  const fields = type.evidenceFields as EvidenceField[];
  if (!fields.some((f) => f.name === 'sheets')) {
    return { kind: 'unexpected', reason: 'немає поля «sheets»' };
  }
  const [whole, own] = monographSheetsFields();
  const next = fields.flatMap((f) =>
    f.name === 'sheets' ? [whole] : f.name === 'coAuthors' ? [own] : [f]
  );
  // A form without a co-authors box gets the own part right after the whole book
  if (!next.includes(own)) next.splice(next.indexOf(whole) + 1, 0, own);
  return {
    kind: 'change',
    evidenceFields: next,
    scoring: { ...scoring, ownShare: true },
    coefficientNote: type.coefficientNote?.replace(OLD_NOTE, NEW_NOTE) ?? null,
  };
}

export type EntryPlan =
  | { kind: 'done' }
  | { kind: 'unexpected'; reason: string }
  | { kind: 'change'; evidence: Record<string, unknown>; own: number };

/**
 * One entry in the new shape: the whole book in `sheets`, what it scored on in
 * `ownSheets`. `whole` is given for an accepted chapter; any other entry keeps the
 * book as it was typed, so its points and its п.3 answer stay exactly as they were
 * — only the screens now show both numbers instead of a co-authors count the form
 * no longer has.
 */
export function planEntry(evidence: Record<string, unknown>, given?: number): EntryPlan {
  if (evidence.ownSheets !== undefined) {
    // An accepted chapter the first run moved as typed (re-entered under a new id,
    // Борисова 27 Nov): only the whole book grows, the own part and score stay
    const own = Number(evidence.ownSheets);
    if (given === undefined || !(Number(evidence.sheets) < given) || !(own > 0)) {
      return { kind: 'done' };
    }
    return { kind: 'change', evidence: { ...evidence, sheets: given }, own };
  }
  const own = personalSheets(evidence);
  const whole = given ?? bookSheets(evidence);
  if (own === null || whole === null) return { kind: 'unexpected', reason: 'немає обсягу' };
  if (own > whole) return { kind: 'unexpected', reason: `свій обсяг ${own} > ${whole}` };
  const rest = { ...evidence };
  delete rest.coAuthors;
  delete rest.pages;
  return { kind: 'change', evidence: { ...rest, sheets: roundSheets(whole), ownSheets: own }, own };
}
