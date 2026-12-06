'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ExternalLink, Search, X } from 'lucide-react';
import { Badge } from '@/components/aurora/ui/badge';
import { Button } from '@/components/aurora/ui/button';
import { Checkbox } from '@/components/aurora/ui/checkbox';
import { EmptyState } from '@/components/aurora/ui/card';
import { Input } from '@/components/aurora/ui/input';
import { Textarea } from '@/components/aurora/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/aurora/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/aurora/ui/alert-dialog';
import {
  acceptPublications,
  applyBibliographyFix,
  declinePublications,
} from '@/app/(dashboard)/admin/publication-check/actions';
import type { CheckedRow, DstuCheck, SourceFind, Work } from '@/lib/rating/publication-check';
import { declineReason } from '@/lib/rating/publication-year-audit';
import { KYIV } from '@/lib/kyiv-time';

export type Mode = 'old' | 'p3' | 'p2' | 'p1' | 'accepted';

const ALL = 'all';
const PAGE = 40;

const SURE = { high: 'надійно', medium: 'імовірно', low: 'сумнівно' } as const;

type Mark = 'notes' | 'coauthors' | 'found' | 'notfound' | 'dstu' | 'unchecked';
const MARKS: { value: Mark; label: string }[] = [
  { value: 'notes', label: 'Є примітки' },
  { value: 'coauthors', label: 'Кілька авторів' },
  { value: 'found', label: 'Знайдено в джерелах' },
  { value: 'notfound', label: 'Не знайдено в джерелах' },
  { value: 'dstu', label: 'Опис не за ДСТУ' },
  { value: 'unchecked', label: 'Не перевірявся' },
];

function plural(n: number, one: string, few: string, many: string): string {
  const last = n % 10;
  const lastTwo = n % 100;
  if (last === 1 && lastTwo !== 11) return one;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return few;
  return many;
}

const linkOf = (f: SourceFind) => f.url ?? (f.doi ? `https://doi.org/${f.doi}` : null);
const isWeb = (url: string) => /^https?:\/\//i.test(url);
const doiUrl = (doi: string) =>
  `https://doi.org/${doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}`;
const oneText = (s: string) => s.replace(/\s+/g, ' ').trim();

/** A ДСТУ check that still speaks to the entry's text */
const dstuOf = (m: CheckedRow): DstuCheck | null =>
  m.state === 'checked' && m.entry?.dstu && !m.entry.dstu.ok ? m.entry.dstu : null;

function hasMark(w: Work, mark: Mark): boolean {
  switch (mark) {
    case 'notes':
      return w.notes.length > 0;
    case 'coauthors':
      return new Set(w.members.map((m) => m.staffId)).size > 1;
    case 'found':
      return w.found?.found === true;
    case 'notfound':
      return w.found !== null && !w.found.found;
    case 'dstu':
      return w.members.some((m) => dstuOf(m) !== null);
    case 'unchecked':
      return w.members.some((m) => m.state === 'new' || m.state === 'changed');
  }
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={className}>
        {/* Said outright: the select shows nothing until its items have mounted */}
        <SelectValue placeholder={label}>
          {value === ALL
            ? `${label}: усі`
            : (options.find((o) => o.value === value)?.label ?? label)}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{label}: усі</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function YearBadge({ work, ratingYear }: { work: Work; ratingYear: number }) {
  if (work.stage === 'old')
    return (
      <Badge tone="destructive">
        Рік {work.year ?? '?'} — до {ratingYear - 1}
      </Badge>
    );
  if (work.stage === 'p3') return <Badge tone="warn">Рік не визначено або опис неповний</Badge>;
  return <Badge tone={work.stage === 'p1' ? 'ok' : 'muted'}>Рік {work.year}</Badge>;
}

function StateBadge({ m }: { m: CheckedRow }) {
  if (m.state === 'new') return <Badge tone="warn">Внесено після перевірки</Badge>;
  if (m.state === 'changed') return <Badge tone="warn">Опис змінено після перевірки</Badge>;
  if (m.state === 'fixed') return <Badge tone="ok">Опис виправлено</Badge>;
  return null;
}

/** What the search outside found for a work with no year */
function FoundBox({
  work,
  ratingYear,
  busy,
  onApply,
}: {
  work: Work;
  ratingYear: number;
  busy: boolean;
  onApply: (ids: string[]) => void;
}) {
  const f = work.found;
  if (!f) return null;
  if (!f.found) {
    return (
      <div className="space-y-1 rounded-lg border bg-muted/40 p-3 text-sm">
        <Badge tone="muted">У джерелах не знайдено</Badge>
        <p className="text-foreground-soft">{f.note}</p>
      </div>
    );
  }
  const url = linkOf(f);
  // Only an entry whose text is still the one the check read takes the source's text
  const waiting = work.members.filter((m) => m.state === 'checked' && !m.verified);
  const old = f.year !== null && f.year < ratingYear - 1;
  return (
    <div className="space-y-1.5 rounded-lg border bg-muted/40 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Badge tone={old ? 'destructive' : 'ok'}>
          Знайдено в джерелі{f.year ? `: ${f.year} рік` : ''}
        </Badge>
        <span className="text-foreground-soft">{SURE[f.confidence]}</span>
        {url && isWeb(url) && (
          <a
            href={url}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 break-all text-brand hover:underline"
          >
            <ExternalLink className="size-3 shrink-0" /> {url}
          </a>
        )}
      </div>
      {f.fixed && (
        <p className="break-words">
          <span className="text-xs text-foreground-soft">Опис за джерелом: </span>
          {f.fixed}
        </p>
      )}
      {f.note && <p className="text-xs text-foreground-soft">{f.note}</p>}
      {f.fixed && waiting.length > 0 && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onApply(waiting.map((m) => m.activityId))}
        >
          {waiting.length === 1
            ? 'Підставити опис за джерелом'
            : `Підставити опис за джерелом у ${waiting.length} ${plural(waiting.length, 'запис', 'записи', 'записів')}`}
        </Button>
      )}
    </div>
  );
}

function DstuBox({
  m,
  named,
  busy,
  onApply,
}: {
  m: CheckedRow;
  named: boolean;
  busy: boolean;
  onApply: () => void;
}) {
  const check = dstuOf(m);
  if (!check) return null;
  return (
    <div className="space-y-1.5 rounded-lg border bg-muted/40 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Badge tone="warn">Опис не за ДСТУ{named ? ` · ${m.staffName}` : ''}</Badge>
        <span className="text-foreground-soft">
          {check.checkedWith === 'crossref' ? 'звірено з Crossref' : 'лише за текстом'} ·{' '}
          {SURE[check.confidence]}
        </span>
      </div>
      <ul className="list-disc space-y-0.5 pl-5 text-foreground-soft">
        {check.problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      {check.suggested && (
        <>
          <p className="break-words">
            <span className="text-xs text-foreground-soft">Має бути: </span>
            {check.suggested}
          </p>
          {!m.verified && (
            <Button size="sm" variant="outline" disabled={busy} onClick={onApply}>
              Підставити виправлений опис
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function WorkCard({
  work,
  ratingYear,
  picked,
  onPick,
  busy,
  onFix,
}: {
  work: Work;
  ratingYear: number;
  picked: boolean;
  onPick: (on: boolean) => void;
  busy: boolean;
  onFix: (ids: string[], source: 'found' | 'dstu') => void;
}) {
  const doi = work.members.map((m) => m.doi).find(Boolean);
  const link = work.members.map((m) => m.link).find((l) => l && isWeb(l));
  const best = oneText(work.best.bibliography);
  const others = work.members.filter((m) => oneText(m.bibliography) !== best);
  const several = work.members.length > 1;

  return (
    <li className="flex items-start gap-3 px-4 py-4">
      <Checkbox
        className="mt-1"
        checked={picked}
        onCheckedChange={(v) => onPick(v === true)}
        aria-label={`Обрати роботу: ${work.members.map((m) => m.staffName).join(', ')}`}
      />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm break-words">{best}</p>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <YearBadge work={work} ratingYear={ratingYear} />
          {doi && (
            <a
              href={doiUrl(doi)}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 text-brand hover:underline"
            >
              <ExternalLink className="size-3" /> DOI
            </a>
          )}
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 text-brand hover:underline"
            >
              <ExternalLink className="size-3" /> посилання
            </a>
          )}
        </div>

        <ul className="space-y-1">
          {work.members.map((m) => (
            <li
              key={m.activityId}
              className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm"
            >
              <Link
                href={`/staff/${m.staffId}/rating`}
                className="font-medium text-brand hover:underline"
              >
                {m.staffName}
              </Link>
              <span className="text-xs text-foreground-soft">{m.department}</span>
              <span className="text-xs text-foreground-soft tabular-nums">
                п.{m.itemNumber} · {m.score} балів · внесено{' '}
                {m.createdAt.toLocaleDateString('uk-UA', KYIV)}
                {m.publishedOn && ` · дата публікації ${m.publishedOn}`}
              </span>
              {m.verified && <Badge tone="ok">Прийнято</Badge>}
              <StateBadge m={m} />
            </li>
          ))}
        </ul>

        {others.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs text-foreground-soft">
              Як внесли інші співавтори ({others.length})
            </summary>
            <ul className="mt-1 space-y-1 border-l-2 pl-3">
              {others.map((m) => (
                <li key={m.activityId} className="break-words">
                  <span className="text-xs text-foreground-soft">{m.staffName}: </span>
                  {oneText(m.bibliography)}
                </li>
              ))}
            </ul>
          </details>
        )}

        {work.notes.length > 0 && (
          <div className="rounded-lg bg-warning-surface p-3 text-sm">
            <ul className="list-disc space-y-0.5 pl-5">
              {work.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        )}

        <FoundBox
          work={work}
          ratingYear={ratingYear}
          busy={busy}
          onApply={(ids) => onFix(ids, 'found')}
        />
        {work.members.map((m) => (
          <DstuBox
            key={m.activityId}
            m={m}
            named={several}
            busy={busy}
            onApply={() => onFix([m.activityId], 'dstu')}
          />
        ))}
      </div>
    </li>
  );
}

/**
 * The check's list for the rating (owner, 2026-12-05): one card per WORK, with
 * every co-author who entered it. Ticking a work ticks all its entries; discard
 * and accept act on them together. Filters are client-side — a year is about
 * 1 300 entries. Only ticks still on screen are ever sent.
 */
export function PublicationCheckList({
  mode,
  works,
  ratingYear,
}: {
  mode: Mode;
  works: Work[];
  ratingYear: number;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [q, setQ] = useState('');
  const [item, setItem] = useState(ALL);
  const [department, setDepartment] = useState(ALL);
  const [mark, setMark] = useState(ALL);
  const [shown, setShown] = useState(PAGE);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');

  const members = useMemo(() => works.flatMap((w) => w.members), [works]);
  const items = useMemo(
    () =>
      [...new Set(members.map((m) => m.itemNumber))].sort((a, b) =>
        a.localeCompare(b, 'uk', { numeric: true })
      ),
    [members]
  );
  const departments = useMemo(
    () => [...new Set(members.map((m) => m.department))].sort((a, b) => a.localeCompare(b, 'uk')),
    [members]
  );
  const marks = useMemo(() => MARKS.filter((m) => works.some((w) => hasMark(w, m.value))), [works]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return works.filter(
      (w) =>
        (item === ALL || w.members.some((m) => m.itemNumber === item)) &&
        (department === ALL || w.members.some((m) => m.department === department)) &&
        (mark === ALL || hasMark(w, mark as Mark)) &&
        (!needle ||
          w.members.some(
            (m) =>
              m.staffName.toLowerCase().includes(needle) ||
              m.bibliography.toLowerCase().includes(needle)
          ))
    );
  }, [works, q, item, department, mark]);

  // A work's entries that the buttons act on
  const idsOf = (w: Work) =>
    w.members
      .filter((m) => (mode === 'accepted' ? m.verified : !m.verified))
      .map((m) => m.activityId);
  const visibleKeys = visible.map((w) => w.key);
  const pickedWorks = visible.filter((w) => picked.has(w.key));
  const pickedIds = pickedWorks.flatMap(idsOf);
  const filtered = q !== '' || item !== ALL || department !== ALL || mark !== ALL;

  function narrow(set: () => void) {
    set();
    setShown(PAGE);
    setPicked(new Set()); // a tick never survives a change of what is on screen
  }

  function toggle(keys: readonly string[], on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }

  function openDecline() {
    // The year the reason names: the work's own, or what the search found
    const years = new Set(pickedWorks.map((w) => w.year ?? w.found?.year ?? null));
    setReason(
      years.size === 1
        ? declineReason([...years][0], ratingYear)
        : `Публікація не ${ratingYear} року не зараховується до рейтингу ${ratingYear}`
    );
    setAsking(true);
  }

  function run(
    action: () => Promise<{ error: string } | { success: true; count: number }>,
    done: (n: number) => string
  ) {
    startTransition(async () => {
      try {
        const result = await action();
        if ('error' in result) {
          toast.error(result.error);
          return;
        }
        toast.success(done(result.count));
        setPicked(new Set());
        setAsking(false);
        router.refresh();
      } catch {
        toast.error('Не вдалося зберегти. Зміни не застосовано');
      }
    });
  }

  if (works.length === 0) return <EmptyState>У цій вкладці записів немає.</EmptyState>;

  const everything = visibleKeys.length > 0 && pickedWorks.length === visibleKeys.length;
  const entries = members.length;

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-xl border bg-card p-4 shadow-card">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-soft" />
            <Input
              value={q}
              onChange={(e) => narrow(() => setQ(e.target.value))}
              placeholder="Пошук за ПІБ або словами з опису…"
              aria-label="Пошук"
              className="pl-9"
            />
          </div>
          <FilterSelect
            label="Кафедра"
            value={department}
            onChange={(v) => narrow(() => setDepartment(v))}
            options={departments.map((d) => ({ value: d, label: d }))}
            className="w-full sm:w-64"
          />
          <FilterSelect
            label="Пункт"
            value={item}
            onChange={(v) => narrow(() => setItem(v))}
            options={items.map((i) => ({ value: i, label: i }))}
            className="w-36"
          />
          {marks.length > 0 && (
            <FilterSelect
              label="Позначки"
              value={mark}
              onChange={(v) => narrow(() => setMark(v))}
              options={marks}
              className="w-60"
            />
          )}
          <span className="text-sm text-foreground-soft tabular-nums">
            {filtered
              ? `Показано ${visible.length} з ${works.length}`
              : `Робіт: ${works.length} · записів: ${entries}`}
          </span>
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                narrow(() => {
                  setQ('');
                  setItem(ALL);
                  setDepartment(ALL);
                  setMark(ALL);
                })
              }
            >
              <X /> Скинути фільтри
            </Button>
          )}
        </div>
      </div>

      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-card">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox
            checked={everything}
            onCheckedChange={(v) => toggle(visibleKeys, v === true)}
            aria-label="Обрати всі роботи"
          />
          Обрати всі ({visible.length})
        </label>
        <span className="text-sm text-foreground-soft tabular-nums">
          Обрано робіт: {pickedWorks.length} · записів: {pickedIds.length}
        </span>
        <div className="ml-auto flex gap-2">
          {mode === 'accepted' ? (
            <Button
              variant="outline"
              disabled={isPending || pickedIds.length === 0}
              onClick={() =>
                run(
                  () => acceptPublications({ ids: pickedIds, accepted: false }),
                  (n) => `Знято «Прийнято»: ${n}`
                )
              }
            >
              Зняти «Прийнято»
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                disabled={isPending || pickedIds.length === 0}
                onClick={() =>
                  run(
                    () => acceptPublications({ ids: pickedIds, accepted: true }),
                    (n) => `Прийнято записів: ${n}`
                  )
                }
              >
                Прийняти обрані
              </Button>
              <Button disabled={isPending || pickedIds.length === 0} onClick={openDecline}>
                Відхилити обрані…
              </Button>
            </>
          )}
        </div>
      </div>

      {visible.length === 0 && <EmptyState>Нічого не знайдено за цими умовами.</EmptyState>}

      <ul className="divide-y rounded-xl border bg-card shadow-card">
        {visible.slice(0, shown).map((w) => (
          <WorkCard
            key={w.key}
            work={w}
            ratingYear={ratingYear}
            picked={picked.has(w.key)}
            onPick={(on) => toggle([w.key], on)}
            busy={isPending}
            onFix={(ids, source) =>
              run(
                () => applyBibliographyFix({ ids, source }),
                (n) => (n === 1 ? 'Опис виправлено' : `Опис виправлено в ${n} записах`)
              )
            }
          />
        ))}
      </ul>

      {visible.length > shown && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>
            Показати ще {Math.min(PAGE, visible.length - shown)} (лишилось {visible.length - shown})
          </Button>
        </div>
      )}

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent className="max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Відхилити {pickedIds.length} {plural(pickedIds.length, 'запис', 'записи', 'записів')}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Робіт: {pickedWorks.length}; запис кожного співавтора відхиляється окремо. Бали
              зникнуть із рейтингу, а автор побачить причину. Запис лишається в базі: його можна
              повернути на сторінці «Модерація».
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={500}
            aria-label="Причина відхилення"
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Скасувати</AlertDialogCancel>
            <AlertDialogAction
              disabled={isPending || reason.trim() === ''}
              onClick={(e) => {
                e.preventDefault();
                run(
                  () => declinePublications({ ids: pickedIds, reason }),
                  (n) => `Відхилено записів: ${n}`
                );
              }}
            >
              Відхилити
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
