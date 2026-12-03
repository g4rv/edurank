'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Plus, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { Badge } from '@/components/aurora/ui/badge';
import { Button } from '@/components/aurora/ui/button';
import { Checkbox } from '@/components/aurora/ui/checkbox';
import { Input } from '@/components/aurora/ui/input';
import { Textarea } from '@/components/aurora/ui/textarea';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/aurora/ui/dialog';
import { TYPED_AUTHOR, type MatchKind } from '@/lib/department-rating/group-works';
import type {
  DepartmentDerived,
  DerivedLine,
  DerivedWork,
} from '@/lib/queries/get-department-derived';
import {
  addReportWork,
  hideReportWork,
  removeReportWork,
} from '@/app/(dashboard)/department-rating/actions';
import { WORK_LIMITS } from '@/validations/department-report';

const MATCHED_BY: Record<MatchKind, string> = {
  isbn: 'однаковий ISBN',
  doi: 'однаковий DOI',
  wos: 'однаковий запис Web of Science',
  number: 'однаковий номер',
  title: 'однакова назва',
  similar: 'схожа назва',
};

/**
 * Under a report line: what the staff's personal ratings hold for it (owner,
 * 2026-11-16). A FULL line offers its count — «Використати N», or «Замінити на N»
 * when the box holds another number; a PARTIAL one is a hint that needs a
 * person's check. Nothing is written by itself — the box keeps whatever the
 * head types.
 */
export function DerivedHint({
  departmentId,
  year,
  indicatorId,
  itemNumber,
  label,
  line,
  totals,
  current,
  canAccept,
  canNameOthers,
  onAccept,
}: {
  departmentId: string;
  year: number;
  indicatorId: string;
  itemNumber: string;
  label: string;
  line: DerivedLine;
  totals: Pick<DepartmentDerived, 'staffCount' | 'people'>;
  /** What the box holds now, as text — '' when empty */
  current: string;
  canAccept: boolean;
  canNameOthers: boolean;
  onAccept: (count: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const full = line.coverage === 'FULL';
  const count = String(line.count);
  const matches = current === count;
  const differs = current !== '' && !matches;

  // Nothing found: one quiet line, no box — a report has many such lines and a
  // box under each would bury the ones that have something (owner, 2026-11-17).
  if (line.count === 0) {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-foreground-soft">
        <p>У рейтингу НПП нічого не знайдено</p>
        {(canAccept || line.hidden.length > 0) && (
          <Button type="button" variant="link" size="xs" onClick={() => setOpen(true)}>
            {canAccept ? 'Додати роботу' : 'Прибрані роботи (' + line.hidden.length + ')'}
          </Button>
        )}
        <WorksDialog
          open={open}
          onOpenChange={setOpen}
          departmentId={departmentId}
          year={year}
          indicatorId={indicatorId}
          itemNumber={itemNumber}
          label={label}
          line={line}
          totals={totals}
          canEdit={canAccept}
          canNameOthers={canNameOthers}
        />
      </div>
    );
  }

  return (
    // Grouped and named (owner, 2026-11-17: «Прийняти» / «Переглянути» read as
    // loose buttons, unclear about what and where). The box says where the
    // number comes from, the button says what it does to the report.
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-brand/25 bg-brand/5 px-3 py-2 text-xs">
      <span className="flex items-center gap-1.5">
        {full && matches ? (
          <Check className="size-3.5 shrink-0 text-success" aria-hidden />
        ) : (
          <Sparkles className="size-3.5 shrink-0 text-brand-strong" aria-hidden />
        )}
        <span>
          {!full ? (
            <>
              Підказка з рейтингу НПП: знайдено <strong className="tabular-nums">{count}</strong>,
              можливо, більше — перевірте й впишіть самі
            </>
          ) : matches ? (
            <>
              Збігається з рейтингом НПП: <strong className="tabular-nums">{count}</strong>
            </>
          ) : differs ? (
            <>
              У рейтингу НПП — <strong className="tabular-nums">{count}</strong>, у звіті —{' '}
              <strong className="tabular-nums">{current}</strong>
            </>
          ) : (
            <>
              Автозаповнення з рейтингу НПП: <strong className="tabular-nums">{count}</strong>
            </>
          )}
        </span>
      </span>
      {line.needsCheck > 0 && <Badge tone="warn">схожі назви: {line.needsCheck}</Badge>}
      <span className="flex flex-wrap items-center gap-2">
        {full && canAccept && !matches && (
          <Button type="button" variant="outline" size="xs" onClick={() => onAccept(line.count)}>
            {differs ? `Замінити на ${count}` : `Використати ${count}`}
          </Button>
        )}
        <Button type="button" variant="link" size="xs" onClick={() => setOpen(true)}>
          Переглянути роботи ({line.works.length})
        </Button>
      </span>

      <WorksDialog
        open={open}
        onOpenChange={setOpen}
        departmentId={departmentId}
        year={year}
        indicatorId={indicatorId}
        itemNumber={itemNumber}
        label={label}
        line={line}
        totals={totals}
        canEdit={canAccept}
        canNameOthers={canNameOthers}
      />
    </div>
  );
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  departmentId: string;
  year: number;
  indicatorId: string;
  itemNumber: string;
  label: string;
  line: DerivedLine;
  totals: Pick<DepartmentDerived, 'staffCount' | 'people'>;
  canEdit: boolean;
  /** ADMIN: may credit a work to somebody who left, typed by name */
  canNameOthers: boolean;
};

/**
 * The works a line is counted from, and — for whoever fills the report — the
 * three things that correct it (owner, 2026-12-02): a bin takes a found work out
 * of THIS report (with a reason, undoable), ＋ adds one by hand (authors from the
 * кафедра, a bibliographic description), and a work added by hand has its own
 * bin. Nobody's own rating entry is touched.
 */
function WorksDialog({
  open,
  onOpenChange,
  departmentId,
  year,
  indicatorId,
  itemNumber,
  label,
  line,
  totals,
  canEdit,
  canNameOthers,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** Which work's bin is open: its `hideKey` or `correctionId` */
  const [binFor, setBinFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [adding, setAdding] = useState(false);
  const [description, setDescription] = useState('');
  const [authorIds, setAuthorIds] = useState<string[]>([]);
  const [otherAuthors, setOtherAuthors] = useState<string[]>([]);
  const [otherName, setOtherName] = useState('');
  const [find, setFind] = useState('');

  const run = (action: () => Promise<{ error: string } | { success: true }>, done: () => void) => {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if ('error' in result) {
        setError(result.error);
        return;
      }
      done();
      router.refresh();
    });
  };

  const closeForms = () => {
    setBinFor(null);
    setReason('');
    setAdding(false);
    setDescription('');
    setAuthorIds([]);
    setOtherAuthors([]);
    setOtherName('');
    setFind('');
    setError(null);
  };

  const keyOf = (work: DerivedWork) => work.correctionId ?? work.hideKey;
  const people = totals.people.filter((person) =>
    person.name.toLowerCase().includes(find.trim().toLowerCase())
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeForms();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Пункт {itemNumber}: роботи з рейтингу НПП</DialogTitle>
          <DialogDescription>
            {label}
            <br />
            Робіт: {line.count} · авторів: {line.authorCount} з {totals.staffCount} НПП
            {line.needsCheck > 0 && ` · перевірте схожі назви: ${line.needsCheck}`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {line.works.length === 0 && (
            <p className="text-sm text-foreground-soft">Робіт у списку немає.</p>
          )}
          <ol className="flex flex-col gap-3">
            {line.works.map((work, i) => {
              const key = keyOf(work);
              const manual = work.correctionId !== null;
              return (
                <li key={key || i} className="flex gap-3 text-sm">
                  <span className="w-6 shrink-0 text-right text-foreground-soft tabular-nums">
                    {i + 1}.
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="break-words">{work.title}</span>
                    <span className="text-xs text-foreground-soft">
                      {work.authors.map((author, j) => (
                        <span key={author.staffId}>
                          {j > 0 && ', '}
                          {author.staffId.startsWith(TYPED_AUTHOR) ? (
                            <span title="Колишній працівник, доданий вручну">{author.name}</span>
                          ) : (
                            <Link
                              href={`/staff/${author.staffId}/rating`}
                              className="text-brand hover:underline"
                            >
                              {author.name}
                            </Link>
                          )}
                        </span>
                      ))}
                      {work.matchedBy &&
                        ` · ${MATCHED_BY[work.matchedBy]}, записів: ${work.entryCount}`}
                    </span>
                    {manual && (
                      <span>
                        <Badge tone="warn">додано вручну</Badge>
                      </span>
                    )}
                    {work.needsCheck && (
                      <div className="flex flex-col gap-1 rounded-md bg-warning-surface px-3 py-2 text-xs">
                        <span className="font-medium text-warning">
                          Об’єднано за схожою назвою — перевірте, чи це одна робота:
                        </span>
                        <ul className="list-disc pl-4 text-foreground-soft">
                          {work.variants.map((variant, k) => (
                            <li key={k} className="break-words">
                              {variant}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {canEdit && binFor === key && (
                      <div className="flex flex-col gap-2 rounded-md border border-error/25 bg-error/5 px-3 py-2 text-xs">
                        {manual ? (
                          <span>Видалити додану роботу?</span>
                        ) : (
                          <>
                            <span>
                              Робота буде прибрана лише з цього звіту. Запис НПП у рейтингу
                              лишається.
                            </span>
                            <Input
                              value={reason}
                              maxLength={WORK_LIMITS.reason}
                              placeholder="Причина (обов’язково)"
                              aria-label="Причина"
                              onChange={(e) => setReason(e.target.value)}
                            />
                          </>
                        )}
                        <span className="flex gap-2">
                          <Button
                            type="button"
                            variant="destructive"
                            size="xs"
                            disabled={pending || (!manual && reason.trim().length < 3)}
                            onClick={() =>
                              run(
                                () =>
                                  manual
                                    ? removeReportWork({ id: work.correctionId })
                                    : hideReportWork({
                                        departmentId,
                                        year,
                                        indicatorId,
                                        workKey: work.hideKey,
                                        title: work.title,
                                        reason,
                                      }),
                                closeForms
                              )
                            }
                          >
                            {manual ? 'Видалити' : 'Прибрати зі звіту'}
                          </Button>
                          <Button type="button" variant="outline" size="xs" onClick={closeForms}>
                            Скасувати
                          </Button>
                        </span>
                      </div>
                    )}
                  </div>
                  {canEdit && binFor !== key && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={manual ? 'Видалити додану роботу' : 'Прибрати роботу зі звіту'}
                      title={manual ? 'Видалити додану роботу' : 'Прибрати зі звіту'}
                      disabled={pending}
                      onClick={() => {
                        setError(null);
                        setAdding(false);
                        setReason('');
                        setBinFor(key);
                      }}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </li>
              );
            })}
          </ol>

          {canEdit && !adding && (
            <div className="mt-3 flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Додати роботу"
                onClick={() => {
                  setBinFor(null);
                  setError(null);
                  setAdding(true);
                }}
              >
                <Plus /> Додати роботу
              </Button>
            </div>
          )}

          {canEdit && adding && (
            <form
              className="mt-3 flex flex-col gap-3 rounded-lg border border-brand/25 bg-brand/5 p-3 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  () =>
                    addReportWork({
                      departmentId,
                      year,
                      indicatorId,
                      description,
                      authorIds,
                      otherAuthors,
                    }),
                  closeForms
                );
              }}
            >
              <div className="flex flex-col gap-1.5">
                <span className="font-medium">Автори (з цієї кафедри)</span>
                <Input
                  value={find}
                  placeholder="Пошук за прізвищем"
                  aria-label="Пошук автора"
                  onChange={(e) => setFind(e.target.value)}
                />
                <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-md border border-input bg-card p-2">
                  {people.length === 0 && (
                    <li className="text-xs text-foreground-soft">Нікого не знайдено</li>
                  )}
                  {people.map((person) => (
                    <li key={person.id}>
                      <label className="flex cursor-pointer items-center gap-2">
                        <Checkbox
                          checked={authorIds.includes(person.id)}
                          onCheckedChange={(checked) =>
                            setAuthorIds((ids) =>
                              checked === true
                                ? [...ids, person.id]
                                : ids.filter((id) => id !== person.id)
                            )
                          }
                        />
                        {person.name}
                      </label>
                    </li>
                  ))}
                </ul>
                {canNameOthers && (
                  <div className="mt-1 flex flex-col gap-1.5">
                    <span className="font-medium">
                      Колишній працівник{' '}
                      <span className="text-xs text-foreground-soft">(лише ADMIN)</span>
                    </span>
                    <span className="flex gap-2">
                      <Input
                        value={otherName}
                        maxLength={120}
                        placeholder="Прізвище Ім’я По батькові"
                        aria-label="ПІБ колишнього працівника"
                        onChange={(e) => setOtherName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            document.getElementById('add-other-author')?.click();
                          }
                        }}
                      />
                      <Button
                        id="add-other-author"
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={otherName.trim().length < 5}
                        onClick={() => {
                          const name = otherName.trim().replace(/s+/g, ' ');
                          setOtherAuthors((names) =>
                            names.includes(name) ? names : [...names, name]
                          );
                          setOtherName('');
                        }}
                      >
                        Додати автора
                      </Button>
                    </span>
                    {otherAuthors.length > 0 && (
                      <ul className="flex flex-wrap gap-1.5">
                        {otherAuthors.map((name) => (
                          <li
                            key={name}
                            className="flex items-center gap-1 rounded-full border bg-card px-2.5 py-0.5 text-xs"
                          >
                            {name}
                            <button
                              type="button"
                              aria-label={`Прибрати автора ${name}`}
                              className="text-foreground-soft hover:text-foreground"
                              onClick={() =>
                                setOtherAuthors((names) => names.filter((n) => n !== name))
                              }
                            >
                              ×
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="font-medium">Бібліографічний опис</span>
                <Textarea
                  value={description}
                  rows={4}
                  maxLength={WORK_LIMITS.description}
                  placeholder="Автори (рік). Назва. Видання, том(номер), сторінки. DOI"
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              <span className="flex gap-2">
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    pending ||
                    authorIds.length + otherAuthors.length === 0 ||
                    description.trim().length < 10
                  }
                >
                  Додати
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={closeForms}>
                  Скасувати
                </Button>
              </span>
            </form>
          )}

          {error && (
            <p role="alert" className="mt-3 text-sm text-error-strong">
              {error}
            </p>
          )}

          {line.hidden.length > 0 && (
            <div className="mt-5 flex flex-col gap-2 border-t border-border pt-3">
              <span className="text-sm font-medium">Прибрані зі звіту ({line.hidden.length})</span>
              <ul className="flex flex-col gap-2">
                {line.hidden.map((work) => (
                  <li key={work.id} className="flex items-start gap-3 text-xs">
                    <span className="min-w-0 flex-1 break-words">
                      <span className="text-foreground-soft line-through">{work.title}</span>
                      {work.reason && <span className="block">Причина: {work.reason}</span>}
                    </span>
                    {canEdit && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={pending}
                        onClick={() =>
                          run(
                            () => removeReportWork({ id: work.id }),
                            () => {}
                          )
                        }
                      >
                        <Undo2 /> Повернути
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DialogBody>
        <DialogFooter className="items-center justify-between gap-3 sm:justify-between">
          <p className="text-xs text-foreground-soft">
            Враховано штатних НПП кафедри і сумісника, який є деканом факультету. Число у звіті
            вирішуєте ви — список лише допомагає перевірити.
          </p>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Закрити
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
