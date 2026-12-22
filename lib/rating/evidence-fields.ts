import { SCOPUS_OR_WOS_HOSTS } from '@/lib/link-hosts';
import { decimalText } from '@/lib/decimal-input';
import { LEVEL_FIELD, PROGRAMME_LEVELS } from '@/lib/educational-programmes/levels';

// Evidence field specs — the single source for BOTH the Zod schemas
// (validations/activity-evidence.ts) and the generic evidence form (M2).
// Ukrainian strings here are field labels rendered by form components
// (same precedent as lib/labels.ts).
//
// Contract with the scoring engine (lib/rating/scoring.ts):
// - SELECT / SELECT_MULT types have a select named `option` whose values are
//   exactly the keys of SELECT_OPTION_POINTS[code]
// - MULT types have a number `value`, or `pages` + `coAuthors` for page-based codes
// - SELECT_MULT internships add a number `credits`
// - moodle_course (5.1) scores nothing: «Я лектор» first, and only then the
//   вид роботи, дисципліна, посилання and the матеріали (owner, 2026-10-16)

/**
 * When a box that may otherwise stay empty must be filled. One shape for every
 * kind that can carry it, read by `schemaForFields` (which sees the whole
 * form) and by the renderer:
 *
 * - `in`      — the select named in `field` holds one of these values (a
 *                book's ISBN for a монографія, owner 2026-09-30)
 * - `checked` — the switch named in `field` is on. The box is also HIDDEN
 *                while it is off, and its value dropped on save: 5.1's
 *                «Я лектор» comes before anything else (owner, 2026-10-16)
 * - `empty`   — the box named in `field` is left empty: «DOI or ISSN, at
 *                least one», and «the article's link when there is no DOI».
 *                `alsoEmpty` names more boxes that must be empty too, for
 *                «one of three»: 3.11's DOI, ISBN or ISSN (owner, 2026-11-23)
 *
 * `hide` on `in` or `empty` also HIDES the box while the condition is not met,
 * and drops its value on save, the way `checked` always does: 3.10's article
 * link is not even drawn once a DOI is given (owner, 2026-10-19). Without it
 * the box stays visible and only loses its star — DOI and ISSN must, or each
 * would hide the other.
 *
 * On a CHECKBOX it means «at least one of this `group` must be ticked».
 */
export type FieldCondition =
  | { field: string; in: readonly string[]; hide?: true }
  | { field: string; checked: true }
  | { field: string; empty: true; alsoEmpty?: readonly string[]; hide?: true };

export type EvidenceField =
  | {
      kind: 'text';
      name: string;
      label: string;
      multiline?: boolean;
      optional?: boolean;
      /**
       * Fields sharing a key print as ONE part, space-separated, in the
       * position of the first — «Коваленко Марія Ігорівна», not
       * «Коваленко · Марія · Ігорівна». For an answer that is one value to a
       * reader and several boxes to whoever types it.
       */
      join?: string;
      /**
       * Grey example text. Used where the SHAPE of the answer matters and the
       * label cannot carry it — a бібліографічний опис is read straight into a
       * licence document, and «Бібліографічний опис» alone tells nobody whether
       * to write the year before the pages or after.
       */
      placeholder?: string;
      /** The one label drawn over a joined set, on its FIRST member */
      joinLabel?: string;
      /** Columns this field takes in a two-column form. Omitted = the kind decides. */
      span?: 1 | 2;
      /**
       * A named extra rule. Named rather than a regex, because these specs are
       * admin-editable JSON and a bad pattern there would be a broken form
       * nobody could fix from the UI.
       *
       * `cyrillicName` — Ukrainian letters, apostrophes and hyphens, at least
       * two characters. For a ПІБ printed into a licence document.
       */
      rule?: 'cyrillicName';
      /**
       * On the FIRST field of a joined ПІБ: the person is CHOSEN from a list,
       * not typed — one select fills every field of the group (owner,
       * 2026-10-07). `aspirants` is the official аспіранти list, narrowed to
       * the ones the person filling it in supervises; the server checks the
       * same. The stored answer is still the joined text fields, so a record
       * typed before keeps reading, keying and printing as it did.
       */
      pickFrom?: 'aspirants';
      /**
       * 5.1's «Дисципліна»: for a person with disciplines assigned to them
       * (`AssignedDiscipline`, owner 2026-11-19) the box becomes a select over
       * their list, always drawn and required — see `withAssignedDisciplines`.
       * Everybody else keeps the text box.
       */
      fromDisciplines?: true;
      /**
       * 2.6 «Оновлення навчального плану»'s «Освітня програма» (owner,
       * 2026-12-18): drawn as a select over the university's освітні програми
       * (`EducationalProgramme`) of the level picked in the `level` select — see
       * `withProgrammes`. The answer is still stored as the programme's NAME,
       * so an entry typed before prints as it did, and nothing printed ever
       * reads the table. Without the expansion it is an ordinary text box.
       */
      fromProgrammes?: true;
      requiredWhen?: FieldCondition;
    }
  | {
      kind: 'number';
      name: string;
      label: string;
      min?: number;
      /** Set it only where a number has a real ceiling — a YEAR does, a count does not */
      max?: number;
      int?: boolean;
      /** Most digits after the point — 1 for a друкований аркуш («1,7», never «1,73») */
      decimals?: number;
      optional?: boolean;
    }
  // `hosts` narrows a URL to a service (see lib/link-hosts.ts); without it any
  // valid URL is accepted, which is right for open links like a video lecture
  | {
      kind: 'url';
      name: string;
      label: string;
      optional?: boolean;
      hosts?: readonly string[];
      hostsError?: string;
      requiredWhen?: FieldCondition;
      /**
       * No longer asked, still printed: not drawn, not required, dropped on save,
       * while saved entries still show their link. Used by no catalogue form today —
       * 3.20 had it for a few hours (owner, 2026-11-30) before its link came back as
       * an optional box; a database the first `db:rating-3-20-file` reached holds
       * it until that script runs again.
       */
      legacy?: boolean;
    }
  /**
   * An uploaded document — PDF only (owner, 2026-11-30, rating 3.20). Stored in
   * the evidence as `{ fileId, fileName }`; the bytes live in R2 as a
   * `RatingFile`, ONE row for the same document whoever uploads it. Before the
   * save the form holds `{ objectKey, fileName }` (just uploaded) or
   * `{ existingFileId, fileName }` (already stored) — see `lib/rating/rating-files.ts`.
   */
  | { kind: 'file'; name: string; label: string; optional?: boolean }
  | {
      kind: 'date';
      name: string;
      label: string;
      optional?: boolean;
      /**
       * `currentYear` — 1 January of the FIRST calendar year of the record's
       * навчальний рік (Kyiv) up to today, never the future (owner,
       * 2026-09-24, widened 2026-10-30): the стаття's «Опубліковано/
       * Проіндексовано», so an old publication is refused at once. Without a
       * рік, the current calendar year. A faked date is ННВ's to catch. See
       * `academicYearBounds`.
       *
       * `ratingYear` — 1 January to 31 December of the RATING year, and never
       * the future (owner, 2026-10-27, 3.11): the rating scores only what
       * happened in its own calendar year. Not `currentYear`, because a year
       * still open in January takes last year's publications. Needs the year
       * (`schemaForFields`'s `ratingYear`); see `ratingYearBounds`.
       */
      rule?: DateRule;
    }
  /**
   * A period, picked as one range rather than typed as two ends.
   *
   * Two independent year boxes let «2019 → 2014» through, and no amount of
   * validation makes that control honest — the person still has to be told
   * afterwards. A range writes its ends in order, so the mistake is not
   * expressible. Stored as `{ from, to }`, both `YYYY-MM-DD`.
   */
  | { kind: 'dateRange'; name: string; label: string; optional?: boolean }
  // Check-digit validated; see lib/isbn.ts for what that does and does not prove
  // `requiredWhen`: the box may stay empty EXCEPT when the select named in
  // `field` holds one of `in` — a book's ISBN is mandatory for a монографія and
  // optional for a посібник (owner, 2026-09-30)
  | {
      kind: 'isbn';
      name: string;
      label: string;
      optional?: boolean;
      requiredWhen?: FieldCondition;
    }
  // Syntax-checked only — a DOI has no check digit; see lib/doi.ts
  | {
      kind: 'doi';
      name: string;
      label: string;
      optional?: boolean;
      requiredWhen?: FieldCondition;
    }
  // A journal's number, check-digit validated; see lib/issn.ts (owner, 2026-10-16)
  | {
      kind: 'issn';
      name: string;
      label: string;
      optional?: boolean;
      requiredWhen?: FieldCondition;
    }
  // `mustBeTrue` makes the box a condition of submitting, not just a flag;
  // `requiredError` explains why, since a generic «Потрібно підтвердити» does
  // not tell an НПП that the item is all-or-nothing
  | {
      kind: 'checkbox';
      name: string;
      label: string;
      mustBeTrue?: boolean;
      requiredError?: string;
      /**
       * CHECK_SUM only: what ticking this box is worth, keyed by the chosen
       * value of the rule's `mode` select. Per-mode rather than a single
       * number because the shares are not proportional — Moodle's «конспекти
       * лекцій» is 50 of 150 when developing a course but 10 of 50 when
       * updating one, so no single multiplier reproduces both columns.
       */
      points?: Record<string, number>;
      /**
       * Renders consecutive boxes sharing this title as one block, under a
       * heading and above a single shared error. For a set that stands or falls
       * together, repeating the same message per box is noise.
       */
      group?: string;
      requiredWhen?: FieldCondition;
      /**
       * What the summary prints while the switch is OFF. Without it an off
       * switch prints nothing — and 5.1 saved by somebody who does not teach
       * would read as an empty line (owner, 2026-10-16: «Не лектор»).
       */
      offLabel?: string;
    }
  // `points` feeds the scoring engine when the type's scoring rule reads this
  // select (the `option`/`mode` conventions) — and the form shows it as a
  // « — N балів» suffix. Absent on purely descriptive selects.
  | {
      kind: 'select';
      name: string;
      label: string;
      /**
       * `parent` — with `filterBy`, the value of the other select this option
       * belongs under (a programme's level).
       */
      options: readonly { value: string; label: string; points?: number; parent?: string }[];
      /**
       * A list narrowed by another select (owner, 2026-12-18): only the options
       * whose `parent` is that select's answer are offered, nothing until it has
       * one, and `schemaForFields` refuses an option of another parent. Values
       * need only be unique under one parent — «Психологія» is a programme of
       * every level.
       */
      filterBy?: string;
      /** A list that may be left unanswered — п.15's «Призове місце» on a jury row */
      optional?: boolean;
      /**
       * Columns this select takes. A list defaults to full width, because its
       * options are usually long sentences and the panel is only as wide as its
       * trigger — but «Етап» and «Призове місце» are four short words each and
       * read better side by side.
       */
      span?: 1 | 2;
      requiredWhen?: FieldCondition;
      /** A short note drawn under the box — what the choice means for the person */
      hint?: string;
    };

// The field constructors below are exported for one other caller: the
// Характеристика's hand-typed rows (`lib/kharakterystyka/position-evidence.ts`).
// Its forms are field specs of exactly this shape, rendered by the same
// component and validated by the same generator — so п.15 asks for a школяр and
// a етап instead of one blank box, and the sentence it prints is built the way
// every rating row's is.
export const text = (
  name: string,
  label: string,
  opts?: {
    multiline?: boolean;
    optional?: boolean;
    placeholder?: string;
    join?: string;
    joinLabel?: string;
    span?: 1 | 2;
    rule?: 'cyrillicName';
    requiredWhen?: FieldCondition;
    fromDisciplines?: true;
    fromProgrammes?: true;
  }
): EvidenceField => ({ kind: 'text', name, label, ...opts });

export const number = (
  name: string,
  label: string,
  opts?: { min?: number; max?: number; int?: boolean; decimals?: number; optional?: boolean }
): EvidenceField => ({ kind: 'number', name, label, ...opts });

/**
 * A book's size in друковані аркуші, typed — one decimal at most (owner,
 * 2026-10-16; until then the form asked for pages and divided by 24). The
 * person's share is this divided by the co-authors, see `personalSheets`.
 */
export const bookSheetsField = (): EvidenceField =>
  number('sheets', 'Друкованих аркушів', { min: 0.1, decimals: 1 });

/**
 * A монографія asks the whole book AND the person's own part (owner, 2026-11-29):
 * a chapter in a collective book typed as the whole book failed Характеристика
 * п.3's «≥ 5 sheets». The own part is what is scored — see `personalSheets`.
 */
export const monographSheetsFields = (): EvidenceField[] => [
  number('sheets', 'Обсяг усього видання (друк. арк.)', { min: 0.1, decimals: 1 }),
  number('ownSheets', 'Мій обсяг (друк. арк.)', { min: 0.1, decimals: 1 }),
];

export const url = (
  name: string,
  label: string,
  opts?: {
    optional?: boolean;
    hosts?: readonly string[];
    hostsError?: string;
    requiredWhen?: FieldCondition;
    legacy?: boolean;
  }
): EvidenceField => ({
  kind: 'url',
  name,
  label,
  ...opts,
});

/** An uploaded PDF — see the `file` kind */
export const file = (
  name: string,
  label: string,
  opts?: { optional?: boolean }
): EvidenceField => ({
  kind: 'file',
  name,
  label,
  ...opts,
});

/** A date field's window — see the `date` kind */
export type DateRule = 'currentYear' | 'ratingYear';

export const date = (
  name: string,
  label: string,
  opts?: { optional?: boolean; rule?: DateRule }
): EvidenceField => ({
  kind: 'date',
  name,
  label,
  ...opts,
});

export const dateRange = (
  name: string,
  label: string,
  opts?: { optional?: boolean }
): EvidenceField => ({ kind: 'dateRange', name, label, ...opts });

export const isbn = (
  name: string,
  label: string,
  opts?: { optional?: boolean; requiredWhen?: FieldCondition }
): EvidenceField => ({
  kind: 'isbn',
  name,
  label,
  ...opts,
});

export const doi = (
  name: string,
  label: string,
  opts?: { optional?: boolean; requiredWhen?: FieldCondition }
): EvidenceField => ({
  kind: 'doi',
  name,
  label,
  ...opts,
});

export const issn = (
  name: string,
  label: string,
  opts?: { optional?: boolean; requiredWhen?: FieldCondition }
): EvidenceField => ({
  kind: 'issn',
  name,
  label,
  ...opts,
});

export const checkbox = (
  name: string,
  label: string,
  opts?: {
    mustBeTrue?: boolean;
    requiredError?: string;
    points?: Record<string, number>;
    group?: string;
    requiredWhen?: FieldCondition;
    offLabel?: string;
  }
): EvidenceField => ({
  kind: 'checkbox',
  name,
  label,
  ...opts,
});

export const select = (
  name: string,
  label: string,
  options: readonly { value: string; label: string }[],
  opts?: { optional?: boolean; span?: 1 | 2; requiredWhen?: FieldCondition; hint?: string }
): EvidenceField => ({ kind: 'select', name, label, options, ...opts });

const blankValue = (v: unknown) =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/** Does the form's current state meet this condition? */
export function conditionMet(when: FieldCondition, values: Record<string, unknown>): boolean {
  const answer = values[when.field];
  if ('checked' in when) return answer === true;
  if ('empty' in when) {
    return blankValue(answer) && (when.alsoEmpty ?? []).every((n) => blankValue(values[n]));
  }
  return typeof answer === 'string' && when.in.includes(answer);
}

/**
 * Is this field shown? A `checked` condition always hides its field — a box
 * that waits for a switch is not even drawn until it is on — and the other two
 * do when they carry `hide`. Otherwise they only make a visible box obligatory.
 */
export function fieldShown(f: EvidenceField, values: Record<string, unknown>): boolean {
  if (f.kind === 'url' && f.legacy) return false;
  const when = 'requiredWhen' in f ? f.requiredWhen : undefined;
  if (!when) return true;
  const hides = 'checked' in when || when.hide === true;
  return !hides || conditionMet(when, values);
}

export const opt = (value: string, label: string) => ({ value, label });

/** «Рівень вищої освіти» — the level an освітня програма belongs to (2026-12-18) */
export function levelSelect(): EvidenceField {
  return select(
    LEVEL_FIELD,
    'Рівень вищої освіти',
    PROGRAMME_LEVELS.map((l) => opt(l.value, l.label))
  );
}

// Example бібліографічні описи, in ДСТУ 8302:2015 shape.
//
// This text is not a hint about the form — it is what gets printed in the
// Характеристика's «Дані підтвердження показника» and read against п.38. The
// label «Бібліографічний опис» does not say whether the year goes before the
// pages, whether to abbreviate the journal, or where the DOI belongs, so people
// wrote each one differently and the document read as five different documents
// (owner, 2026-09-01). An example answers all of it at a glance and costs
// nothing to ignore.
//
// Each one opens with «Наприклад:» — the same wording the ISBN and DOI boxes
// use. Grey placeholder text in a full-width textarea reads as a filled-in
// value to somebody scanning the form, and a person who takes it for their own
// record either leaves it or types around it (owner, 2026-09-01).
//
// None of them ends with a DOI or an ISBN, though a real ДСТУ description may:
// every form that shows one of these already has its own box for it, checked
// and formatted, and an example that repeats it invites the same identifier
// twice — once validated, once as free text somebody mistyped (owner,
// 2026-09-01).
// Checked against the standard on 2026-09-22, because three details of these
// examples are ones people get wrong and then copy:
//
// - **No «//» before the journal name.** ДСТУ 8302:2015 as published used it,
//   inherited from ДСТУ ГОСТ 7.1:2006 — and the **2017 official corrections
//   replaced it with a period**. Half the university guides online still print
//   the old form, so a «// Педагогіка вищої школи» here would look
//   authoritative and be eight years out of date.
// - **`№ 3 (42)`, with a space before the bracket.** It read `№ 3(42)` until
//   today. Every example in every source writes `№ 1` or `Т. 21, № 1`, and
//   Ukrainian typography puts a space before an opening bracket.
// - **An EN dash in the page range, `С. 112–124`.** The sources genuinely split
//   here — КПІ, Grafiati and МАУП print an em dash, ЛНУ an en dash, and ДСТУ
//   8302 is inconsistent in its own examples. So there is no right answer to
//   copy, and the tie is broken inside the app: the Характеристика's own
//   header prints «2022–2026». One document, one dash.
//
// Four or more authors take a different shape — title first, then
// `/ І. П. Прізвище та ін.` — and is deliberately not shown. These are grey
// hints somebody skims; a second example doubles the length to cover the rarer
// case.
export const BIB_ARTICLE =
  'Наприклад: Шевченко О. П., Коваленко І. М. Цифрова трансформація закладів вищої освіти. ' +
  'Педагогіка вищої школи. 2025. № 3 (42). С. 112–124.';

/** A foreign journal's article — the description keeps the journal's own language */
export const BIB_INTL_ARTICLE =
  'Наприклад: Shevchenko O., Kovalenko I. Digital transformation of higher education ' +
  'institutions. European Journal of Education. 2025. Vol. 60, No. 3. P. 112–124.';

export const BIB_MONOGRAPH =
  'Наприклад: Шевченко О. П. Управління якістю вищої освіти : монографія. ' +
  'Київ : Наукова думка, 2025. 248 с.';

export const BIB_EDITION =
  'Наприклад: Шевченко О. П., Коваленко І. М. Основи педагогічної майстерності : ' +
  'навчальний посібник. Київ : Академвидав, 2025. 312 с.';

// Shared option-label sets (values MUST match SELECT_OPTION_POINTS keys)
const ROLE_OPTION = 'Роль';
const PLACE_OPTIONS = [
  opt('first_place', '1 місце'),
  opt('second_place', '2 місце'),
  opt('third_place', '3 місце'),
];
const CONF_ORG_OPTIONS = [
  opt('head', 'голова оргкомітету'),
  opt('deputy_or_secretary', 'заступник (відповідальний секретар)'),
  opt('member', 'член оргкомітету'),
];
const EDITORIAL_OPTIONS = [
  opt('chief_editor', 'головний редактор'),
  opt('deputy_editor', 'заступник (відповідальний секретар)'),
  opt('board_member', 'член редакційної колегії'),
  opt('technical_secretary', 'технічний секретар'),
];
const INTERNSHIP_FORM_OPTIONS = [opt('in_person', 'очно'), opt('remote', 'дистанційно')];
const GUARANTOR_PERIOD_OPTIONS = [
  opt('current_year', 'на поточний навчальний рік (за умови реалізації ОП)'),
  opt('accreditation_year', 'на рік акредитації'),
  // owner, 2026-11-26 — existing databases get it from `pnpm db:rating-1-7-2-6`
  opt(
    'simplified_accreditation',
    'здійснення акредитації освітньої програми за спрощеною процедурою'
  ),
];

/** The name a stored or staged file value carries, or null */
export function fileNameOf(v: unknown): string | null {
  if (typeof v !== 'object' || v === null) return null;
  const name = (v as { fileName?: unknown }).fileName;
  return typeof name === 'string' && name.trim() !== '' ? name : null;
}

/** The stored file id of a saved file value, or null */
export function fileIdOf(v: unknown): string | null {
  if (typeof v !== 'object' || v === null) return null;
  const id = (v as { fileId?: unknown }).fileId;
  return typeof id === 'string' && id !== '' ? id : null;
}

/** The note under 3.12's «Моя роль» (owner, 2026-11-30) */
export const DEFENSE_ROLE_HINT =
  'Науковий керівник (консультант) — запис іде в рейтинг і в Характеристику (п. 6). Здобувач — ви самі захистилися під чиїмось керівництвом: лише бали рейтингу, без Характеристики.';

/** `2014-09-01` as the document writes it: `01.09.2014` */
function uaDay(isoDay: string): string {
  const [y, m, d] = isoDay.split('-');
  return `${d}.${m}.${y}`;
}

/**
 * Short human-readable line for lists and audit views,
 * e.g. «Квартиль Q1 · Nature 2026 · https://doi.org/…».
 *
 * `maxParts` caps how much is shown, because a table cell has a width. Pass
 * `Infinity` where the text is the deliverable rather than a preview — the
 * Характеристика's «Дані підтвердження показника» column is read against the
 * Ліцензійні умови, and quietly dropping a sixth field there would understate
 * what somebody actually did.
 *
 * `uaDates` prints a `date` as «10.09.2026» instead of as stored. Opt-in:
 * science reads it on screen; the rating and the Характеристика keep what
 * they print until somebody decides otherwise.
 */
export function summarizeEvidence(
  fields: readonly EvidenceField[],
  evidence: unknown,
  maxParts = 5,
  opts?: { uaDates?: boolean }
): string {
  if (typeof evidence !== 'object' || evidence === null) return '';
  const e = evidence as Record<string, unknown>;

  // A grouped checkbox set becomes one part — «<group>: a, b, c» — rather than
  // one part per ticked box. As separate parts, item 5.1's six materials ran
  // into the 5-part cap below and only two ever showed, so a course with five
  // materials read the same as one with two while the score differed by 100.
  // Comma-separated inside the group, since ` · ` already separates parts.
  const groups = new Map<string, string[]>();
  for (const f of fields) {
    if (f.kind !== 'checkbox' || !f.group) continue;
    const ticked = groups.get(f.group) ?? [];
    if (e[f.name] === true) ticked.push(f.label);
    groups.set(f.group, ticked);
  }
  const summarised = new Set<string>();

  const parts: string[] = [];
  for (const f of fields) {
    // Emitted once, in the position of the group's first box
    if (f.kind === 'checkbox' && f.group) {
      if (summarised.has(f.group)) continue;
      summarised.add(f.group);
      const ticked = groups.get(f.group);
      if (ticked && ticked.length > 0) parts.push(`${f.group}: ${ticked.join(', ')}`);
      continue;
    }

    // A joined set is emitted once, where its first member sits — the same
    // shape a grouped checkbox set uses, minus the group label: these are parts
    // of one value, not several answers.
    if (f.kind === 'text' && f.join) {
      if (summarised.has(f.join)) continue;
      summarised.add(f.join);
      const parts_ = fields
        .filter((o) => o.kind === 'text' && o.join === f.join)
        .map((o) => e[o.name])
        .filter((x) => typeof x === 'string' && x.trim() !== '')
        .map((x) => String(x).trim());
      if (parts_.length > 0) parts.push(parts_.join(' '));
      continue;
    }

    const v = e[f.name];
    if (v === undefined || v === null || v === '') continue;
    switch (f.kind) {
      case 'select':
        parts.push(f.options.find((o) => o.value === v)?.label ?? String(v));
        break;
      case 'checkbox':
        if (v === true) parts.push(f.label);
        else if (f.offLabel) parts.push(f.offLabel);
        break;
      case 'number':
        // «4,7», the Ukrainian way — this line is read, and printed into documents
        parts.push(`${f.label}: ${decimalText(v)}`);
        break;
      case 'dateRange': {
        // «з 01.09.2014 до 31.08.2019» — the shape the document already uses for
        // a period, and the one a reader counts five years in.
        const r = v as { from?: string; to?: string };
        if (r?.from && r?.to) parts.push(`з ${uaDay(r.from)} до ${uaDay(r.to)}`);
        break;
      }
      case 'isbn':
        parts.push(`ISBN ${v}`);
        break;
      case 'doi':
        parts.push(`DOI ${v}`);
        break;
      case 'issn':
        parts.push(`ISSN ${v}`);
        break;
      case 'date':
        parts.push(opts?.uaDates ? uaDay(String(v)) : String(v));
        break;
      case 'text':
      case 'url':
        parts.push(String(v));
        break;
      case 'file': {
        const name = fileNameOf(v);
        if (name) parts.push(`PDF: ${name}`);
        break;
      }
    }
  }
  return parts.slice(0, maxParts).join(' · ');
}

/** Empty form default values for a field set (RHF-friendly) */
export function evidenceDefaults(fields: readonly EvidenceField[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    out[f.name] = f.kind === 'checkbox' ? false : '';
  }
  return out;
}

/** 5.1's boxes wait for «Я лектор» */
const LECTURER: FieldCondition = { field: 'isLecturer', checked: true };

export const EVIDENCE_FIELDS: Record<string, readonly EvidenceField[]> = {
  // ── Розділ 1 ────────────────────────────────────────────────────────────────
  pedagogical_experience: [number('value', 'Стаж (років)', { min: 0, int: true })],
  academic_rank: [
    select('option', 'Вчене звання', [
      opt('professor', 'професор'),
      opt('docent', 'доцент'),
      opt('senior_lecturer', 'старший викладач'),
      opt('lecturer', 'викладач'),
    ]),
  ],
  scientific_degree: [
    select('option', 'Науковий ступінь', [
      opt('doctor_dept_match', 'доктор наук за спеціальністю кафедри'),
      opt('doctor', 'доктор наук'),
      opt('phd_dept_match', 'кандидат наук (PhD) за спеціальністю кафедри'),
      opt('phd', 'кандидат наук (PhD)'),
    ]),
  ],
  honors_awards: [
    select('option', 'Тип відзнаки', [
      opt('merited_worker', 'Заслужений працівник'),
      opt('education_excellence', 'Відмінник освіти України'),
      opt('state_departmental_award', 'Інші державні та відомчі нагороди (за звітний рік)'),
      opt(
        'regional_university_award',
        'Відзнаки обласного, регіонального та університетського рівня (за звітний рік)'
      ),
    ]),
    text('title', 'Назва відзнаки'),
  ],
  mon_nazyavo_councils: [
    select('option', 'Вид участі', [
      opt(
        'mon_nazyavo_commission_member',
        'Член комісій МОН України / галузевих експертних рад НАЗЯВО'
      ),
      opt('nfdu_state_commission_member', 'Член комісій НФДУ та інших державних комісій'),
      opt('expert_group_participant', 'Участь у складі експертних груп та комісій'),
    ]),
    text('basis', 'Наказ / підстава'),
  ],
  admin_position: [
    select('option', 'Посада', [
      opt('vice_rector', 'проректор'),
      opt('dean', 'декан'),
      opt(
        'vice_dean_or_secretary',
        'заступник декана / вчений секретар / відп. секретар приймальної комісії'
      ),
      opt('department_or_unit_head', 'завідувач кафедри / керівник відділу'),
      opt('deputy_department_head', 'заступник завідувача кафедри'),
      opt('deputy_admission_secretary', 'заступник відповідального секретаря приймальної комісії'),
      opt('lab_or_center_head', 'завідувач лабораторії / керівник центру'),
    ]),
  ],
  program_guarantor: [
    select('option', 'Період', GUARANTOR_PERIOD_OPTIONS),
    text('program', 'Освітня програма'),
  ],
  program_group_member: [
    select('option', 'Період', GUARANTOR_PERIOD_OPTIONS),
    text('program', 'Освітня програма'),
  ],
  university_councils: [
    select('option', ROLE_OPTION, [
      opt('head', 'голова'),
      opt('secretary', 'секретар'),
      opt('member', 'член ради'),
    ]),
    text('council', 'Назва ради / комісії'),
  ],
  basic_education_match: [
    checkbox('confirmed', 'Базова освіта відповідає спеціальності кафедри', { mustBeTrue: true }),
    text('specialty', 'Спеціальність за дипломом'),
  ],
  prof_associations: [text('title', "Назва об'єднання")],
  second_higher_education: [text('specialty', 'Спеціальність / заклад освіти')],
  intl_internship: [
    select('option', 'Форма', INTERNSHIP_FORM_OPTIONS),
    number('credits', 'Кількість кредитів', { min: 1 }),
    text('title', 'Назва стажування / заклад'),
  ],
  ukr_internship: [
    select('option', 'Форма', INTERNSHIP_FORM_OPTIONS),
    number('credits', 'Кількість кредитів', { min: 1 }),
    text('title', 'Назва стажування / заклад'),
  ],
  qualification_mentoring: [text('title', 'ПІБ працівника та заклад освіти')],

  // ── Розділ 2 ────────────────────────────────────────────────────────────────
  teaching_load: [number('value', 'Бали за навантаження', { min: 0 })],
  edition_publication: [
    select('option', 'Тип видання', [
      opt('textbook', 'підручник'),
      opt('study_guide', 'навчальний посібник'),
      opt('methodical_guide', 'навчально-методичний посібник'),
      opt('recommendations', 'методичні рекомендації (словник, довідник)'),
    ]),
    bookSheetsField(),
    number('coAuthors', 'Кількість співавторів', { min: 1, int: true, optional: true }),
    text('bibliography', 'Бібліографічний опис', {
      multiline: true,
      placeholder: BIB_EDITION,
    }),
  ],
  foreign_language_teaching: [
    text('program', 'Освітня програма'),
    text('discipline', 'Дисципліна'),
  ],
  // 2.4 asks the programme the way 2.6 does (owner, 2026-12-22): picked from the
  // university's list, except on «Розробка» — a new programme is not on it yet.
  accreditation_self_analysis: [
    levelSelect(),
    text('program', 'Освітня програма', { fromProgrammes: true }),
  ],
  edu_program_development: [levelSelect(), text('program', 'Освітня програма')],
  edu_program_update: [
    levelSelect(),
    text('program', 'Освітня програма', { fromProgrammes: true }),
  ],
  accreditation_expert_meeting: [
    text('program', 'Освітня програма'),
    date('date', 'Дата зустрічі', { optional: true }),
  ],
  // «Спеціальність» became «Освітня програма», with its level (owner, 2026-12-18).
  // A new curriculum may be for a programme not on any list yet, so «Розробка»
  // types it; «Оновлення» picks it from the university's list.
  curriculum_development: [levelSelect(), text('specialty', 'Освітня програма')],
  curriculum_update: [
    levelSelect(),
    text('specialty', 'Освітня програма', { fromProgrammes: true }),
  ],
  subject_committee: [
    select('option', ROLE_OPTION, [opt('head', 'голова'), opt('member', 'член комісії')]),
    text('committee', 'Назва комісії'),
  ],
  group_curator: [text('group', 'Індекс групи')],
  video_lectures: [text('discipline', 'Дисципліна'), url('link', 'Посилання на відеолекцію')],
  unit_website_responsible: [text('unit', 'Структурний підрозділ')],
  unit_social_media_responsible: [text('unit', 'Структурний підрозділ')],

  // ── Розділ 3 ────────────────────────────────────────────────────────────────
  intl_grant_won: [
    select('option', ROLE_OPTION, [
      opt('project_leader', 'керівник / координатор проєкту'),
      opt('manager_or_group_lead', 'менеджер, керівник академічної (робочої) групи'),
      opt('academic_group_participant', 'учасник академічної групи / виконавець (тренер)'),
      opt('technical_staff', 'виконавець (технічний та адміністративний персонал)'),
    ]),
    text('title', 'Назва проєкту / гранту'),
  ],
  intl_program_participation: [
    select('option', ROLE_OPTION, [
      opt('leader_coordinator', 'керівник / координатор'),
      opt('manager', 'менеджер'),
      opt('executor', 'виконавець'),
      opt('participant', 'учасник'),
    ]),
    text('title', 'Назва програми / проєкту'),
  ],
  intl_grant_application: [text('title', 'Назва конкурсу / програми')],
  ukr_grant_application: [text('title', 'Назва конкурсу / програми')],
  ndr_execution: [
    select('option', ROLE_OPTION, [opt('leader', 'керівник'), opt('executor', 'виконавець')]),
    text('title', 'Тема НДР'),
  ],
  initiative_topic: [
    select('option', ROLE_OPTION, [opt('leader', 'керівник'), opt('executor', 'виконавець')]),
    text('title', 'Назва тематики'),
  ],
  intl_open_lectures: [
    text('title', 'Тема лекції'),
    date('date', 'Дата', { optional: true }),
    url('link', 'Посилання', { optional: true }),
  ],
  monograph_ua: [
    ...monographSheetsFields(),
    // Required: the 2026 form marks this item «обов'язково ISBN»
    isbn('isbn', 'ISBN'),
    text('bibliography', 'Бібліографічний опис', {
      multiline: true,
      placeholder: BIB_MONOGRAPH,
    }),
  ],
  monograph_eu: [
    ...monographSheetsFields(),
    // Optional: the form does not demand it here, so a missing ISBN must not
    // block a genuine submission — but it is still checked when filled in
    isbn('isbn', 'ISBN', { optional: true }),
    text('bibliography', 'Бібліографічний опис', {
      multiline: true,
      placeholder: BIB_MONOGRAPH,
    }),
  ],
  publication_cat_a: [
    select('option', 'Квартиль', [
      opt('q1', 'Квартиль Q1'),
      opt('q2', 'Квартиль Q2'),
      // One option until 2026-11-17, «Q3-4 / відсутній»; split so Рейтинг кафедри
      // 7.2 can count Q3-Q4 alone. Same points (owner). Existing rows:
      // `pnpm db:cat-a-quartile`.
      opt('q3_4', 'Квартиль Q3-4'),
      opt('none', 'Квартиль відсутній'),
    ]),
    text('bibliography', 'Бібліографічний опис', {
      multiline: true,
      placeholder: BIB_ARTICLE,
    }),
    // The form asks for «посилання Scopus або WOS», so this stays a link rather
    // than becoming a DOI field — but it must actually BE one of those two.
    // The DOI sits beside it, optional; it is what the future
    // Crossref/OpenAlex checker will query.
    url('link', 'Посилання Scopus / WoS', {
      hosts: SCOPUS_OR_WOS_HOSTS,
      hostsError: 'Очікується посилання на Scopus або Web of Science',
    }),
    doi('doi', 'DOI', { optional: true }),
  ],
  publication_cat_b: [
    select('option', 'Авторство', [opt('solo', 'одноосібно'), opt('coauthored', 'співавторство')]),
    text('bibliography', 'Бібліографічний опис', {
      multiline: true,
      placeholder: BIB_ARTICLE,
    }),
    url('link', 'Посилання', { optional: true }),
    doi('doi', 'DOI', { optional: true }),
  ],
  // 3.10 (owner, 2026-10-16): DOI or ISSN, at least one; without a DOI the
  // article's own page; and always the publisher's page that names the
  // reviewing — the «рецензованому» is what this item pays for.
  intl_peer_reviewed_publication: [
    text('bibliography', 'Бібліографічний опис', {
      multiline: true,
      placeholder: BIB_INTL_ARTICLE,
    }),
    doi('doi', 'DOI', { requiredWhen: { field: 'issn', empty: true } }),
    issn('issn', 'ISSN', { requiredWhen: { field: 'doi', empty: true } }),
    // Not even drawn once a DOI is given — the DOI already leads to the article
    url('link', 'Посилання на статтю', {
      requiredWhen: { field: 'doi', empty: true, hide: true },
    }),
    url('reviewsLink', 'Посилання на офіційну сторінку видавництва з відомостями про рецензії'),
  ],
  // 3.11 (owner, 2026-10-27): no link box. DOI or ISBN, at least one (owner,
  // 2026-11-17; the DOI alone was mandatory until then). The order of the
  // options is the owner's: the two articles first, the conference last.
  doi_publication: [
    select('option', 'Вид', [
      opt('solo', 'стаття одноосібно'),
      opt('coauthored', 'стаття у співавторстві'),
      opt('conference', 'конференція'),
    ]),
    text('bibliography', 'Бібліографічний опис', {
      multiline: true,
      placeholder: BIB_ARTICLE,
    }),
    // DOI, ISBN or ISSN — at least one (owner, 2026-11-23; ISSN added)
    doi('doi', 'DOI', { requiredWhen: { field: 'isbn', empty: true, alsoEmpty: ['issn'] } }),
    isbn('isbn', 'ISBN', { requiredWhen: { field: 'doi', empty: true, alsoEmpty: ['issn'] } }),
    issn('issn', 'ISSN', { requiredWhen: { field: 'doi', empty: true, alsoEmpty: ['isbn'] } }),
    date('publishedOn', 'Дата публікації', { rule: 'ratingYear' }),
  ],
  defense_supervision: [
    // Who is entering it (owner, 2026-11-30): only the supervisor counts for
    // Характеристика п.6; a defender gets the rating points alone. Existing
    // databases: `pnpm db:rating-3-12-role`.
    select(
      'role',
      'Моя роль',
      [
        opt('supervisor', 'науковий керівник (консультант)'),
        opt('defender', 'здобувач — захист моєї дисертації'),
      ],
      {
        hint: DEFENSE_ROLE_HINT,
      }
    ),
    select('option', 'Ступінь', [opt('doctor', 'доктор наук'), opt('phd', 'кандидат наук (PhD)')]),
    text('candidate', 'ПІБ здобувача'),
    text('topic', 'Тема дисертації'),
    date('date', 'Дата захисту', { optional: true }),
  ],
  scientific_supervision: [
    select('option', 'Вид', [
      opt('doctoral_candidate', 'докторант'),
      opt('phd_student', 'аспірант / здобувач'),
      opt('master_student', 'здобувач другого (магістерського) рівня'),
      opt('bachelor_student', 'здобувач першого (бакалаврського) рівня'),
    ]),
    text('candidate', 'ПІБ'),
  ],
  intl_olympiad_winners: [
    select('option', 'Місце', PLACE_OPTIONS),
    text('candidate', 'ПІБ здобувача'),
    text('event', 'Назва заходу'),
    date('date', 'Дата', { optional: true }),
  ],
  ukr_olympiad_winners: [
    select('option', 'Місце', PLACE_OPTIONS),
    text('candidate', 'ПІБ здобувача'),
    text('event', 'Назва заходу'),
    date('date', 'Дата', { optional: true }),
  ],
  olympiad_jury: [text('event', 'Назва заходу'), text('basis', 'Номер наказу', { optional: true })],
  // `title` keeps its name from when this was the школа alone, so the entries
  // saved then stay valid.
  scientific_school: [
    select('option', 'Вид керівництва', [
      opt('school', 'наукова школа'),
      opt('circle', 'постійно діючий студентський науковий гурток / проблемна група'),
    ]),
    text('title', 'Назва наукової школи / гуртка / проблемної групи'),
    text('basis', 'Номер наказу', { optional: true }),
  ],
  // The mention link (3.16–3.18, decided 2026-08-07): the public page of the
  // council / editorial board that names this person. Proof of the role that
  // does not depend on anyone's word, and cheap to check.
  specialized_council: [
    select('option', ROLE_OPTION, [
      opt('head', 'голова'),
      opt('deputy_or_secretary', 'заступник / відповідальний секретар / вчений секретар'),
      opt('member', 'член ради'),
    ]),
    text('council', 'Назва / шифр ради'),
    url('mentionLink', 'Посилання на склад ради'),
    // Informational only — same points as a permanent council (decision 2026-07-07)
    checkbox('oneTime', 'Разова рада (одноразовий захист)'),
  ],
  journal_editorial_a: [
    select('option', ROLE_OPTION, EDITORIAL_OPTIONS),
    text('journal', 'Назва видання'),
    url('mentionLink', 'Посилання на редколегію'),
  ],
  journal_editorial_b: [
    select('option', ROLE_OPTION, EDITORIAL_OPTIONS),
    text('journal', 'Назва видання'),
    url('mentionLink', 'Посилання на редколегію'),
  ],
  // Same checkable-link field, but this indicator is about maintaining the site
  // rather than being named on it, so the label asks for what actually applies.
  journal_website_support: [
    text('journal', 'Назва видання'),
    url('mentionLink', 'Посилання на сайт збірника'),
  ],
  org_consulting: [
    text('organization', 'Назва установи / організації'),
    text('basis', 'Договір / підстава', { optional: true }),
    // A link, a PDF, both or neither (owner, 2026-11-30: «make 3.20 file not
    // mandatory, add link field, also optional»)
    url('mentionLink', 'Посилання на підтвердження', { optional: true }),
    file('proofFile', 'Підтвердний документ (PDF)', { optional: true }),
  ],
  conf_abroad: [
    select('option', 'Форма участі', [
      opt('in_person', 'очна'),
      opt('remote', 'заочна (дистанційна)'),
    ]),
    text('title', 'Назва конференції'),
    text('location', 'Країна / місто', { optional: true }),
    url('link', 'Посилання', { optional: true }),
  ],
  conf_ukraine: [text('title', 'Назва конференції'), url('link', 'Посилання', { optional: true })],
  edu_exhibitions: [text('title', 'Назва виставки')],
  dissertation_opponent: [
    select('option', 'Ступінь', [
      opt('doctor', 'доктора наук'),
      opt('phd', 'кандидата наук (PhD)'),
    ]),
    text('candidate', 'ПІБ здобувача'),
    text('topic', 'Тема дисертації'),
    date('date', 'Дата', { optional: true }),
  ],
  mon_textbook_expertise: [text('title', 'Назва підручника')],
  citations_wos: [number('value', 'h-індекс (WoS)', { min: 0, int: true })],
  citations_scopus: [number('value', 'h-індекс (Scopus)', { min: 0, int: true })],
  citations_scholar: [number('value', 'h-індекс (Google Scholar)', { min: 0, int: true })],
  // `patentKind` is not scored — the indicator is FIXED and pays 50 for either
  // kind. It exists for п.38 позиція 2, which does NOT treat them alike: one
  // патент на винахід meets it, and деклараційних it wants five. Without the
  // field every patent fed the bar of one, so a single патент на корисну модель
  // printed as «Виконано» on a licence document (owner, 2026-09-01). The routing
  // is in `LICENCE_POSITIONS_2026`, the same way 2.2 routes п.3 against п.4.
  patent_granted: [
    select('patentKind', 'Вид патенту', [
      opt('invention', 'Патент на винахід'),
      opt('declarative', 'Деклараційний патент на винахід чи корисну модель'),
    ]),
    date('date', 'Дата реєстрації'),
    text('registrationNumber', 'Реєстраційний номер'),
    text('title', 'Назва'),
  ],
  patent_application: [
    text('title', 'Назва заявки'),
    date('date', 'Дата подання', { optional: true }),
  ],
  copyright_registration: [
    text('certificateNumber', 'Номер свідоцтва'),
    text('title', 'Назва'),
    date('date', 'Дата реєстрації', { optional: true }),
  ],

  // ── Розділ 4 ────────────────────────────────────────────────────────────────
  intl_conf_organization: [
    select('option', ROLE_OPTION, CONF_ORG_OPTIONS),
    text('title', 'Назва заходу'),
    text('basis', 'Номер наказу', { optional: true }),
    date('date', 'Дата', { optional: true }),
  ],
  ukr_conf_organization: [
    select('option', ROLE_OPTION, CONF_ORG_OPTIONS),
    text('title', 'Назва заходу'),
    text('basis', 'Номер наказу', { optional: true }),
    date('date', 'Дата', { optional: true }),
  ],
  cultural_sport_events: [
    select('option', 'Рівень заходу', [
      opt('international', 'міжнародний рівень'),
      opt('national', 'всеукраїнський рівень'),
      opt('regional', 'регіональний рівень'),
      opt('university', 'університетський рівень'),
      opt('faculty', 'факультетський рівень'),
      opt('one_day_competition', 'одноденні змагання'),
    ]),
    text('title', 'Назва заходу'),
    text('basis', 'Номер наказу', { optional: true }),
    date('date', 'Дата', { optional: true }),
  ],
  educational_events: [
    select('option', 'Рівень заходу', [
      opt('university_wide', 'загальноуніверситетський'),
      opt('faculty', 'факультетський'),
    ]),
    text('title', 'Назва заходу'),
    date('date', 'Дата', { optional: true }),
  ],

  // ── Розділ 5 ────────────────────────────────────────────────────────────────
  // Item 5.1 pays per material present. Each box carries its own share of the
  // mode's maximum (150 розроблення / 50 оновлення) and only ticked boxes count,
  // so a course missing one material scores the other five rather than zero.
  // The columns come from docs/rating-2026-catalogue.md and each sums to its
  // mode's maximum — `specProblems` enforces that, so a typo cannot go unnoticed.
  // No points at all (owner, 2026-10-16). The switch comes first and nothing
  // else is drawn until it is on; on, every box is required and at least one
  // матеріал must be ticked. Without an entry of it either way, the year counts
  // 0 when it closes (`ActivityType.gatesRating`, owner 2026-10-19).
  moodle_course: [
    checkbox('isLecturer', 'Я лектор', { offLabel: 'Не лектор' }),
    select('mode', 'Вид роботи', [opt('development', 'Розроблення'), opt('update', 'Оновлення')], {
      requiredWhen: LECTURER,
    }),
    // A person with assigned disciplines gets a select over them instead, drawn
    // whether or not «Я лектор» is on (`withAssignedDisciplines`, 2026-11-19)
    text('discipline', 'Дисципліна (освітній компонент)', {
      requiredWhen: LECTURER,
      fromDisciplines: true,
    }),
    url('link', 'Посилання на курс', { requiredWhen: LECTURER }),
    ...(
      [
        ['workProgram', 'Робоча програма'],
        ['syllabus', 'Силабус'],
        ['tests', 'Тестові завдання (питання до тестів)'],
        ['lectureNotes', 'Конспекти лекцій'],
        ['presentations', 'Презентації'],
        ['methodicalMaterials', 'Методичні матеріали для практичних робіт'],
      ] as const
    ).map(([name, label]) =>
      checkbox(name, label, { group: 'Матеріали курсу', requiredWhen: LECTURER })
    ),
  ],
};
