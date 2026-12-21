'use client';

import {
  Controller,
  useWatch,
  type Control,
  type FieldErrors,
  type FieldValues,
  type UseFormRegister,
  type UseFormSetValue,
} from 'react-hook-form';
import { TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { doiHint } from '@/lib/doi';
import { Button } from '@/components/aurora/ui/button';
import { decimalText, limitDecimals } from '@/lib/decimal-input';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { FormField } from '@/components/ui/form-field';
import { DateInput } from '@/components/aurora/ui/date-input';
import { DateRangeInput } from '@/components/aurora/ui/date-range-input';
import { Input } from '@/components/aurora/ui/input';
import { DoiInput } from '@/components/aurora/ui/doi-input';
import { IsbnInput } from '@/components/aurora/ui/isbn-input';
import { IssnInput } from '@/components/aurora/ui/issn-input';
import { issnState } from '@/lib/issn';
import { PersonPick } from '@/components/rating/person-pick';
import type { PersonOption } from '@/lib/aspirants/pick';
import { usePickLists } from '@/components/rating/pick-lists';
import { Textarea } from '@/components/aurora/ui/textarea';
import { Switch } from '@/components/aurora/ui/switch';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/aurora/ui/combobox';
import { useEffect } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/aurora/ui/select';
import { conditionMet, fieldShown, type EvidenceField } from '@/lib/rating/evidence-fields';
import {
  EvidenceFileField,
  type FileUploader,
  type StagedValue,
} from '@/components/science/evidence-file-field';

/** A rating `file` box takes a PDF only (3.20, owner 2026-11-30) */
const PDF_ONLY = {
  type: 'application/pdf',
  accept: 'application/pdf',
  message: 'Потрібен файл PDF',
};
import {
  academicYearBounds,
  MIN_EVIDENCE_YEAR,
  ratingYearBounds,
} from '@/validations/activity-evidence';

const DATE_MIN = `${MIN_EVIDENCE_YEAR}-01-01`;
const DATE_MAX = `${new Date().getFullYear() + 1}-12-31`;

interface EvidenceFieldsProps {
  fields: readonly EvidenceField[];
  register: UseFormRegister<FieldValues>;
  control: Control<FieldValues>;
  errors: FieldErrors<FieldValues>;
  disabled?: boolean;
  /**
   * The container's own classes — one stacked column by default.
   *
   * The Характеристика's dialog passes `contents`, which drops this wrapper out
   * of the layout so each field becomes a cell of the dialog's own two-column
   * grid. Its forms are short-answer (a рік, a посада, a місце) and one field
   * per row left half the dialog empty beside every one of them.
   */
  className?: string;
  /**
   * What the numbers beside a select option or a checkbox ARE.
   *
   * The rating scores in балах and this renderer was written for it, so
   * «балів» was a literal in three places. Планування наукової роботи reuses
   * the same forms over the same field specs to price the same work in
   * ГОДИНАХ (D3 — two measuring systems over one world), and the literal came
   * with them: «Кількість сторінок» was offered as «В інших виданнях — 5
   * балів» on a form whose own total said «Робота варта 15 год».
   *
   * The engine is unit-blind on purpose (`computeScore` returns a number and
   * neither subsystem tells it what of). This is the one place a unit is
   * spoken aloud, so it is the one place that takes it as a prop.
   */
  unitLabel?: string;
  /**
   * Who a `pickFrom` ПІБ may name (owner, 2026-10-07): for `aspirants`, the
   * аспіранти this person supervises — `listMyAspirants`. A form showing no
   * such field passes nothing.
   */
  pick?: { aspirants?: readonly PersonOption[] };
  /** The rating year a `ratingYear` date is picked in — the template's. */
  ratingYear?: number;
  /** The навчальний рік a `currentYear` date is picked in — the science template's. */
  academicYear?: string;
  /**
   * Turns on the DOI box's hints (owner, 2026-10-27): a warning when the
   * description or the link names a different DOI, and «Підставити» when the
   * box is empty and one is found. The rating form passes its `setValue`; the
   * science forms, which share this renderer, pass nothing and stay as they are.
   */
  doiHints?: UseFormSetValue<FieldValues>;
  /**
   * How a `file` box uploads (3.20's PDF, owner 2026-11-30) — the add form binds
   * it to its indicator. Without one the box is drawn disabled: no other form here
   * can store a rating file.
   */
  fileUploader?: FileUploader;
  /** A file is being prepared — the form holds its Save until it is done */
  onFileBusy?: (busy: boolean) => void;
}

export type RenderItem =
  | { kind: 'single'; field: EvidenceField }
  | { kind: 'group'; title: string; fields: EvidenceField[] }
  | { kind: 'joined'; title: string; fields: EvidenceField[] };

/**
 * Folds two kinds of run into one block.
 *
 * - consecutive **checkboxes** sharing a `group` title — п.5.1's матеріали
 * - consecutive **text fields** sharing a `join` key — п.15's ПІБ школяра
 *
 * They look alike and mean different things. A checkbox group is several
 * answers under one heading; a joined set is ONE answer someone types in
 * pieces, so it gets one label and prints as one string (`summarizeEvidence`).
 */
export function toRenderItems(fields: readonly EvidenceField[]): RenderItem[] {
  const items: RenderItem[] = [];

  for (const field of fields) {
    const join = field.kind === 'text' ? field.join : undefined;
    if (join) {
      const last = items.at(-1);
      if (last?.kind === 'joined' && last.title === join) last.fields.push(field);
      else items.push({ kind: 'joined', title: join, fields: [field] });
      continue;
    }

    const group = field.kind === 'checkbox' ? field.group : undefined;
    if (!group) {
      items.push({ kind: 'single', field });
      continue;
    }
    const last = items.at(-1);
    if (last?.kind === 'group' && last.title === group) last.fields.push(field);
    else items.push({ kind: 'group', title: group, fields: [field] });
  }

  return items;
}

/** Renders one activity type's evidence inputs from its field specs */

/**
 * **Every form that renders these must carry `noValidate`.**
 *
 * Some of the inputs below set NATIVE constraints — `min` on a number,
 * `type="url"` on a link — and the browser checks those before React Hook Form
 * ever runs. It then reports them in ENGLISH, in a floating bubble: «Value must
 * be greater than or equal to 1.», «Please enter a URL.» That is the wrong
 * language for this app and the wrong shape for this form, where every other
 * message is an inline red line under its field.
 *
 * It also quietly undid a deliberate kindness: `withProtocol` accepts a pasted
 * `www.scopus.com/…` and adds the scheme, and `type="url"` rejected exactly
 * that before the schema could be generous about it.
 *
 * The attributes stay — they still give a phone the right keyboard and a number
 * field its spinner bounds. `noValidate` only stops the browser ANSWERING.
 * `validations/activity-evidence.ts` is the single voice.
 */
export function EvidenceFields({
  fields,
  register,
  control,
  errors,
  disabled,
  className = 'space-y-4',
  unitLabel = 'балів',
  pick: pickProp,
  ratingYear,
  academicYear,
  doiHints,
  fileUploader,
  onFileBusy,
}: EvidenceFieldsProps) {
  // The page provides the lists once (`PickListsProvider`); a prop overrides it
  const fromPage = usePickLists();
  const pick = pickProp ?? fromPage;
  // A CHECK_SUM checkbox is worth a different amount per mode, so the « — N
  // балів» suffix has to follow the mode the person has actually chosen. Any
  // other rule has no `mode` field and this stays undefined, costing nothing.
  const mode = useWatch({ control, name: 'mode' });
  // The whole form, for the conditions: a box behind «Я лектор» is not drawn
  // until the switch is on, and a box required only in some state of the form
  // shows the required marker exactly then. The forms are a handful of fields.
  const values = (useWatch({ control }) ?? {}) as Record<string, unknown>;
  const req = (f: EvidenceField): boolean | undefined => {
    const when = 'requiredWhen' in f ? f.requiredWhen : undefined;
    return when ? conditionMet(when, values) : undefined;
  };
  // A box another box's rule reads re-checks that box as it changes — filling the
  // ISSN clears DOI's «коли не заповнено «ISSN»» at once, not on the next submit
  const depsOf = (name: string): string[] | undefined => {
    const deps = fields
      .filter((g) => {
        const w = 'requiredWhen' in g ? g.requiredWhen : undefined;
        if (!w) return false;
        return w.field === name || ('alsoEmpty' in w && !!w.alsoEmpty?.includes(name));
      })
      .map((g) => g.name);
    return deps.length > 0 ? deps : undefined;
  };

  function pointsFor(f: Extract<EvidenceField, { kind: 'checkbox' }>): number | undefined {
    return typeof mode === 'string' ? f.points?.[mode] : undefined;
  }

  // When checkboxes divide the chosen option's points, that number is a ceiling
  // rather than an award — «Розроблення — 150 балів» would promise a total only
  // a fully-filled course earns.
  const scoredByCheckboxes = fields.some((f) => f.kind === 'checkbox' && f.points !== undefined);

  function renderField(f: EvidenceField) {
    const error = errors[f.name] as { message?: string } | undefined;

    switch (f.kind) {
      case 'text':
        return (
          <FormField
            key={f.name}
            htmlFor={f.name}
            label={f.label}
            error={error}
            required={req(f)}
            span={f.span}
          >
            {f.multiline ? (
              <Textarea
                id={f.name}
                // Grows with what is typed, up to `max-h-64` — a pasted
                // description is 200+ characters and used to scroll inside two
                // lines (owner, 2026-11-13). `rows` is the fallback for a browser
                // without `field-sizing`.
                className="field-sizing-content max-h-64"
                rows={f.placeholder ? 4 : 3}
                placeholder={f.placeholder}
                disabled={disabled}
                {...register(f.name, { deps: depsOf(f.name) })}
              />
            ) : (
              <Input
                id={f.name}
                placeholder={f.placeholder}
                disabled={disabled}
                {...register(f.name, { deps: depsOf(f.name) })}
              />
            )}
          </FormField>
        );

      case 'number':
        return (
          <FormField key={f.name} htmlFor={f.name} label={f.label} error={error} required={req(f)}>
            {f.decimals !== undefined && !f.int ? (
              // A limit on the decimals is ENFORCED while typing, not hinted
              // (owner, 2026-10-16): the extra digit never appears. A text box,
              // because a number box cannot be edited as it is typed. Controlled,
              // so a saved 4.2 opens as «4,2» too — the comma is the Ukrainian
              // separator (owner, 2026-10-19).
              <Controller
                name={f.name}
                rules={{ deps: depsOf(f.name) }}
                control={control}
                render={({ field }) => (
                  <Input
                    id={f.name}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={f.min !== undefined ? `від ${decimalText(f.min)}` : undefined}
                    disabled={disabled}
                    value={decimalText(field.value)}
                    onChange={(e) =>
                      field.onChange(limitDecimals(e.target.value, f.decimals as number))
                    }
                    onBlur={field.onBlur}
                    ref={field.ref}
                  />
                )}
              />
            ) : (
              <Input
                id={f.name}
                type="number"
                step={f.int ? 1 : 'any'}
                min={f.min}
                max={f.max}
                // The bound said up front, where it used to arrive only as a red
                // «Мінімальне значення — 1» after a refused save (owner, 2026-09-24).
                placeholder={f.min !== undefined ? `від ${f.min}` : undefined}
                disabled={disabled}
                {...register(f.name, { deps: depsOf(f.name) })}
              />
            )}
          </FormField>
        );

      case 'file':
        return (
          <FormField
            key={f.name}
            htmlFor={f.name}
            label={f.label}
            error={error}
            required={req(f)}
            span={2}
            description="PDF до 10 МБ"
          >
            <Controller
              name={f.name}
              control={control}
              render={({ field }) => (
                <EvidenceFileField
                  id={f.name}
                  value={
                    field.value && typeof field.value === 'object'
                      ? (field.value as StagedValue)
                      : null
                  }
                  onChange={(v) => field.onChange(v ?? '')}
                  onBusyChange={onFileBusy}
                  disabled={disabled || !fileUploader}
                  uploader={fileUploader}
                  only={PDF_ONLY}
                />
              )}
            />
          </FormField>
        );

      case 'url':
        return (
          <FormField key={f.name} htmlFor={f.name} label={f.label} error={error} required={req(f)}>
            <Input
              id={f.name}
              type="url"
              // Host-restricted fields name that service, so the example is
              // one the field will actually accept
              placeholder="https://…"
              disabled={disabled}
              {...register(f.name, { deps: depsOf(f.name) })}
            />
          </FormField>
        );

      case 'isbn':
        return (
          <FormField key={f.name} htmlFor={f.name} label={f.label} error={error} required={req(f)}>
            {/* Controlled: the mask rewrites what is typed (2026-10-07) */}
            <Controller
              name={f.name}
              rules={{ deps: depsOf(f.name) }}
              control={control}
              render={({ field }) => (
                <IsbnInput
                  id={f.name}
                  disabled={disabled}
                  value={field.value as string | undefined}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                />
              )}
            />
          </FormField>
        );

      case 'doi':
        return (
          <FormField key={f.name} htmlFor={f.name} label={f.label} error={error} required={req(f)}>
            <DoiInput
              id={f.name}
              disabled={disabled}
              {...register(f.name, { deps: depsOf(f.name) })}
            />
            {doiHints && (
              <DoiHintLine
                hint={doiHint(
                  String(values[f.name] ?? ''),
                  fields
                    .filter((o) => o.kind === 'text' || o.kind === 'url')
                    .map((o) => String(values[o.name] ?? ''))
                )}
                onUse={(doi) => doiHints(f.name, doi, { shouldDirty: true, shouldValidate: true })}
              />
            )}
          </FormField>
        );

      case 'issn':
        return (
          <FormField
            key={f.name}
            htmlFor={f.name}
            label={f.label}
            // A wrong check digit is already said by the box itself, right under
            // it — the schema's sentence below would say it a second time
            error={issnState(String(values[f.name] ?? '')) === 'invalid' ? undefined : error}
            required={req(f)}
          >
            {/* Controlled, like the ISBN: the mask rewrites what is typed */}
            <Controller
              name={f.name}
              rules={{ deps: depsOf(f.name) }}
              control={control}
              render={({ field }) => (
                <IssnInput
                  id={f.name}
                  disabled={disabled}
                  value={field.value as string | undefined}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                />
              )}
            />
          </FormField>
        );

      case 'dateRange':
        return (
          <FormField
            key={f.name}
            htmlFor={f.name}
            label={f.label}
            error={error}
            required={req(f)}
            span={2}
          >
            <Controller
              name={f.name}
              rules={{ deps: depsOf(f.name) }}
              control={control}
              render={({ field }) => (
                <DateRangeInput
                  id={f.name}
                  value={
                    field.value && typeof field.value === 'object'
                      ? (field.value as { from?: string; to?: string })
                      : undefined
                  }
                  onChange={field.onChange}
                  disabled={disabled}
                  invalid={!!error}
                />
              )}
            />
          </FormField>
        );

      case 'date':
        return (
          <FormField key={f.name} htmlFor={f.name} label={f.label} error={error} required={req(f)}>
            <Controller
              name={f.name}
              rules={{ deps: depsOf(f.name) }}
              control={control}
              render={({ field }) => (
                <DateInput
                  id={f.name}
                  // An evidence value can be absent — the row is saved either
                  // way — so it stays `''` rather than undefined, which would
                  // flip the field to uncontrolled halfway through typing.
                  value={typeof field.value === 'string' ? field.value : ''}
                  onChange={field.onChange}
                  // The picker greys out what the schema would refuse.
                  min={dateBounds(f.rule, ratingYear, academicYear).min}
                  max={dateBounds(f.rule, ratingYear, academicYear).max}
                  disabled={disabled}
                  // Like the `select` case below it, off the same `error`.
                  aria-invalid={!!error}
                />
              )}
            />
          </FormField>
        );

      case 'checkbox':
        return (
          <FormField key={f.name} error={error}>
            {checkboxRow(f, !!error)}
          </FormField>
        );

      case 'select':
        if (f.filterBy) {
          const parentField = fields.find((g) => g.name === f.filterBy);
          return (
            <FormField
              key={f.name}
              htmlFor={f.name}
              label={f.label}
              error={error}
              required={req(f)}
              span={f.span}
              description={f.hint}
            >
              <Controller
                name={f.name}
                control={control}
                render={({ field }) => (
                  <NarrowedSelect
                    field={f}
                    parent={values[f.filterBy!]}
                    parentLabel={parentField?.label ?? ''}
                    value={typeof field.value === 'string' ? field.value : ''}
                    onChange={field.onChange}
                    disabled={disabled}
                  />
                )}
              />
            </FormField>
          );
        }
        return (
          <FormField
            key={f.name}
            htmlFor={f.name}
            label={f.label}
            error={error}
            required={req(f)}
            span={f.span}
            description={f.hint}
          >
            <Controller
              name={f.name}
              rules={{ deps: depsOf(f.name) }}
              control={control}
              render={({ field }) => (
                <Select
                  value={typeof field.value === 'string' ? field.value : ''}
                  onValueChange={field.onChange}
                  disabled={disabled}
                >
                  <SelectTrigger id={f.name} className="w-full" aria-invalid={!!error}>
                    <SelectValue placeholder="Оберіть…" />
                  </SelectTrigger>
                  <SelectContent>
                    {f.options.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                        {o.points === undefined
                          ? ''
                          : scoredByCheckboxes
                            ? ` — до ${o.points} ${unitLabel}`
                            : ` — ${o.points} ${unitLabel}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
        );
    }
  }

  /** The switch and its label; the error text is placed by the caller */
  function checkboxRow(f: Extract<EvidenceField, { kind: 'checkbox' }>, invalid: boolean) {
    const points = pointsFor(f);
    return (
      <Controller
        name={f.name}
        rules={{ deps: depsOf(f.name) }}
        control={control}
        render={({ field }) => (
          <label
            className={cn(
              'flex cursor-pointer items-center gap-2.5 text-sm',
              invalid && 'text-error'
            )}
          >
            <Switch
              checked={field.value === true}
              onCheckedChange={field.onChange}
              disabled={disabled}
              aria-invalid={invalid}
            />
            <span>
              {f.label}
              {points !== undefined ? (
                <span className="text-muted-foreground">
                  {' '}
                  — {points} {unitLabel}
                </span>
              ) : null}
            </span>
          </label>
        )}
      />
    );
  }

  return (
    <div className={className}>
      {toRenderItems(fields.filter((f) => fieldShown(f, values))).map((item) => {
        if (item.kind === 'single') return renderField(item.field);

        if (item.kind === 'joined') {
          // One label over the whole set, and each box says which part it is
          // through its placeholder. «Прізвище / Ім'я / По батькові» as three
          // full labels stacked three field-heights tall for what a reader sees
          // as a single name.
          const joinedError = item.fields
            .map((f) => errors[f.name] as { message?: string } | undefined)
            .find(Boolean);
          const labelled = item.fields.find((f) => f.kind === 'text' && f.joinLabel);
          const title = labelled?.kind === 'text' ? labelled.joinLabel : undefined;

          return (
            <FormField
              key={item.title}
              label={title ?? item.fields[0].label}
              error={joinedError}
              span={2}
              // Stated, not looked up. The marker reads the schema by FIELD
              // NAME, and a joined set has one label over several names — so
              // without this «Дані про школяра» stayed unmarked while the three
              // boxes under it were obligatory.
              required={item.fields.some((f) => f.kind === 'text' && !f.optional)}
            >
              {/* At most TWO boxes a row (owner, 2026-09-23): Прізвище and Ім'я
                  side by side, По батькові under Прізвище. Three in a row left
                  each box a fraction of a pixel off the grid the fields above
                  and below sit on, and on a scaled screen their hairline border
                  rendered visibly darker than everyone else's. A box left alone
                  on its row spreads across both columns. */}
              {/* Chosen from a list, not typed (2026-10-07) */}
              {item.fields[0].kind === 'text' && item.fields[0].pickFrom === 'aspirants' ? (
                <PersonPick
                  id={item.fields[0].name}
                  names={item.fields.map((f) => f.name)}
                  control={control}
                  options={pick?.aspirants ?? []}
                  disabled={disabled}
                  invalid={!!joinedError}
                  emptyNote="У списку аспірантури немає аспірантів, де ви науковий керівник. Якщо це помилка — зверніться до адміністратора."
                />
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {item.fields.map((f, i, all) => (
                    <Input
                      key={f.name}
                      id={f.name}
                      placeholder={f.label}
                      aria-label={f.label}
                      disabled={disabled}
                      className={cn(
                        'min-w-0',
                        i === all.length - 1 && all.length % 2 === 1 && 'sm:col-span-2'
                      )}
                      {...register(f.name, { deps: depsOf(f.name) })}
                    />
                  ))}
                </div>
              )}
            </FormField>
          );
        }

        // The set fails as one, so it gets one heading and one message.
        // No individual box is marked: a rule like «tick at least one» has no
        // particular box at fault, and reddening whichever one the error
        // happens to be attached to reads as «this is the one you must tick».
        const groupError = item.fields
          .map((f) => errors[f.name] as { message?: string } | undefined)
          .find(Boolean);

        return (
          <Field key={item.title} data-invalid={!!groupError}>
            <FieldLabel>{item.title}</FieldLabel>
            <div className="flex flex-col gap-2">
              {item.fields.map((f) =>
                f.kind === 'checkbox' ? <div key={f.name}>{checkboxRow(f, false)}</div> : null
              )}
            </div>
            <FieldError errors={groupError ? [groupError] : []} />
          </Field>
        );
      })}
    </div>
  );
}

/** What a date picker may offer — the same window the schema enforces */
function dateBounds(
  rule: 'currentYear' | 'ratingYear' | undefined,
  ratingYear: number | undefined,
  academicYear: string | undefined
): { min: string; max: string } {
  if (rule === 'currentYear') return academicYearBounds(academicYear);
  if (rule === 'ratingYear') return ratingYearBounds(ratingYear);
  return { min: DATE_MIN, max: DATE_MAX };
}

/**
 * The line under a DOI box (owner, 2026-10-27). A mismatch is a status — the
 * warning token and its icon (§3 of docs/aurora.md); a suggestion is plain text
 * with one action. Neither blocks the save.
 */
function DoiHintLine({
  hint,
  onUse,
}: {
  hint: ReturnType<typeof doiHint>;
  onUse: (doi: string) => void;
}) {
  if (!hint) return null;
  if (hint.kind === 'mismatch') {
    return (
      <p className="flex items-start gap-1.5 text-sm text-warning">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>
          В описі чи посиланні вказано інший DOI: <span className="break-all">{hint.doi}</span>.
          Перевірте, чи DOI належить саме цій публікації.
        </span>
      </p>
    );
  }
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
      <span>
        Знайдено DOI в описі: <span className="break-all">{hint.doi}</span>
      </span>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto p-0"
        onClick={() => onUse(hint.doi)}
      >
        Підставити
      </Button>
    </p>
  );
}

/**
 * A select narrowed by another one (`filterBy`, owner 2026-12-18): 2.6's
 * «Освітня програма» offers only the programmes of the level picked above it,
 * searchable because a level holds up to 37. Nothing is offered until the level
 * is chosen, and changing the level drops a programme that is not of it — the
 * server refuses that pair anyway.
 *
 * A value that is on no list (an entry typed before the list existed) is still
 * shown, so the editor sees what to replace.
 */
function NarrowedSelect({
  field: f,
  parent,
  parentLabel,
  value,
  onChange,
  disabled,
}: {
  field: Extract<EvidenceField, { kind: 'select' }>;
  parent: unknown;
  parentLabel: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const items = typeof parent === 'string' ? f.options.filter((o) => o.parent === parent) : [];
  const onList = f.options.some((o) => o.value === value);
  const fits = items.some((o) => o.value === value);

  // A level changed under a programme of another level: the pick no longer
  // applies. A typed value that was never on the list stays until replaced.
  useEffect(() => {
    if (value && onList && !fits) onChange('');
  }, [value, onList, fits, onChange]);

  return (
    <Combobox
      items={items}
      value={value}
      onChange={onChange}
      displayValue={value}
      filter={(o, q) => o.label.toLowerCase().includes(q.toLowerCase())}
      disabled={disabled || items.length === 0}
    >
      <ComboboxInput
        aria-label={f.label}
        placeholder={items.length === 0 ? `Спершу оберіть «${parentLabel}»` : 'Оберіть…'}
      />
      <ComboboxContent>
        <ComboboxEmpty>Нічого не знайдено</ComboboxEmpty>
        <ComboboxList<(typeof items)[number]>>
          {(o) => (
            <ComboboxItem key={o.value} value={o.value}>
              {o.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
