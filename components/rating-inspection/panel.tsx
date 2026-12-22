import Link from 'next/link';
import { ChevronLeft, ChevronRight, ExternalLink, FileText, X } from 'lucide-react';
import { Badge } from '@/components/aurora/ui/badge';
import { Button } from '@/components/aurora/ui/button';
import { CellLink } from '@/components/ui/cell-link';
import { Field } from '@/components/staff/profile/primitives';
import { cn } from '@/lib/utils';
import type {
  EntryGroup,
  IndicatorStat,
  InspectedEntry,
  InspectionItem,
} from '@/lib/rating/inspection';

/**
 * The right-hand side of «Перегляд рейтингу» (owner, 2026-12-21): a card whose
 * head stays put and whose body scrolls, so the person's name and the arrows to
 * the next one never scroll away from the lines being read.
 */
function PanelShell({
  label,
  head,
  children,
}: {
  label: string;
  head: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="flex flex-col overflow-hidden rounded-xl border bg-card shadow-card lg:min-h-0 lg:flex-1"
    >
      <header className="shrink-0 border-b px-5 py-4">{head}</header>
      <div className="px-5 py-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">{children}</div>
    </section>
  );
}

/** A figure with its name above it — the head's three facts */
function Stat({
  label,
  value,
  accent = false,
  note,
}: {
  label: string;
  value: React.ReactNode;
  accent?: boolean;
  note?: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          'mt-0.5 text-xl font-semibold tracking-[-0.01em] tabular-nums',
          accent && 'text-brand'
        )}
      >
        {value}
        {note && <span className="ml-2 text-xs font-normal text-muted-foreground">{note}</span>}
      </p>
    </div>
  );
}

// ── One person ───────────────────────────────────────────────────────────────

export interface PanelPerson {
  name: string;
  department: string | null;
  faculty: string | null;
  partTimeDepartments: string[];
}

export function PersonPanel({
  person,
  section,
  year,
  closed,
  zeroed,
  score,
  rank,
  groups,
  indicator,
  allIndicatorsHref,
  prev,
  next,
  closeHref,
}: {
  person: PanelPerson;
  section: number;
  year: number;
  closed: boolean;
  /** The year closed without their 5.1: totals are 0, the lines keep their points */
  zeroed: boolean;
  /** The stored section score — what the rating table prints */
  score: number;
  rank: { place: number; of: number } | null;
  groups: readonly EntryGroup[];
  /** The indicator the page is narrowed to, if any */
  indicator: { itemNumber: string; label: string } | null;
  allIndicatorsHref: string;
  prev: { href: string; name: string } | null;
  next: { href: string; name: string } | null;
  closeHref: string;
}) {
  const lines = groups.flatMap((g) => g.entries);
  const counted = lines.filter((e) => e.counted).length;
  const discarded = lines.filter((e) => e.discarded).length;

  const head = (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold tracking-[-0.01em]">{person.name}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {[person.department ?? person.partTimeDepartments.join(', '), person.faculty]
              .filter(Boolean)
              .join(' · ') || '—'}
            {person.partTimeDepartments.length > 0 && (
              <span
                className="ml-2 inline-flex items-center rounded-full bg-warning-surface px-2 py-0.5 text-xs font-medium text-warning"
                title={`За сумісництвом: ${person.partTimeDepartments.join(', ')}`}
              >
                Сумісник
              </span>
            )}
          </p>
        </div>

        <nav aria-label="Перехід між НПП" className="flex shrink-0 items-center gap-1">
          <NavButton target={prev} direction="prev" />
          <NavButton target={next} direction="next" />
          <Button asChild variant="ghost" size="icon-sm" className="ml-1">
            <Link
              href={closeHref}
              scroll={false}
              aria-label="Закрити й повернутися до огляду розділу"
            >
              <X className="size-4" />
            </Link>
          </Button>
        </nav>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Stat label={`Бали в розділі ${section}`} value={score} accent />
        <Stat
          label="Місце в розділі"
          value={rank ? rank.place : '—'}
          note={rank ? `із ${rank.of}` : null}
        />
        <Stat
          label={indicator ? 'Записів за показником' : 'Записів'}
          value={counted}
          note={discarded > 0 ? `і ${discarded} відхил.` : null}
        />
      </div>
    </div>
  );

  return (
    <PanelShell label={`Записи: ${person.name}`} head={head}>
      {indicator && (
        <p className="mb-4 rounded-lg bg-brand/10 px-3 py-2 text-sm text-brand-strong">
          Показано лише {indicator.itemNumber} «{indicator.label}».{' '}
          <Link
            href={allIndicatorsHref}
            scroll={false}
            className="font-medium underline underline-offset-4"
          >
            Показати всі показники
          </Link>
        </p>
      )}
      {zeroed && (
        <p
          role="note"
          className="mb-4 rounded-lg bg-warning-surface px-3 py-2 text-sm text-warning"
        >
          П. 5.1 не заповнено — {year} рік не зараховано, тому загальні бали дорівнюють 0. Нижче
          показано бали, які мав кожен запис.
        </p>
      )}
      {closed && (
        <p className="mb-4 text-sm text-foreground-soft">
          {year} рік закрито: показано збережений на момент закриття опис кожного запису і його
          бали.
        </p>
      )}

      {groups.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {indicator
            ? 'За цим показником записів немає.'
            : `У розділі ${section} за ${year} рік записів немає.`}
        </p>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.key} aria-label={`${g.itemNumber} ${g.label}`}>
              <h3 className="flex items-baseline gap-3 border-b pb-1.5 text-base font-semibold">
                <span className="shrink-0 text-muted-foreground tabular-nums">{g.itemNumber}</span>
                <span className="min-w-0 flex-1">{g.label}</span>
                {!g.gating && <span className="shrink-0 tabular-nums">{g.score}</span>}
              </h3>
              <ul className="divide-y">
                {g.entries.map((e) => (
                  <EntryRow key={e.id} entry={e} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="mt-8 text-xs text-muted-foreground">
        ← → — попередній / наступний НПП у списку. Перегляд лише для читання.
      </p>
    </PanelShell>
  );
}

function NavButton({
  target,
  direction,
}: {
  target: { href: string; name: string } | null;
  direction: 'prev' | 'next';
}) {
  const Icon = direction === 'prev' ? ChevronLeft : ChevronRight;
  const word = direction === 'prev' ? 'Попередній' : 'Наступний';
  if (!target) {
    return (
      <Button variant="outline" size="icon-sm" disabled aria-label={`${word} НПП — немає`}>
        <Icon className="size-4" />
      </Button>
    );
  }
  return (
    <Button asChild variant="outline" size="icon-sm">
      <Link
        href={target.href}
        scroll={false}
        aria-label={`${word}: ${target.name}`}
        title={`${word}: ${target.name}`}
      >
        <Icon className="size-4" />
      </Link>
    </Button>
  );
}

function EntryRow({ entry: e }: { entry: InspectedEntry }) {
  const wide = e.items.filter((i) => i.multiline);
  const short = e.items.filter((i) => !i.multiline);
  const meta = [e.source && `Вніс: ${e.source}`, e.date].filter(Boolean).join(' · ');

  return (
    <li className="flex gap-4 py-3">
      <div className="min-w-0 flex-1 space-y-2">
        {e.items.length > 0 ? (
          // Long text (a bibliographic description, a title) takes the full
          // width; short facts (a DOI, a role, a quartile) sit two to a row
          <div className="space-y-2">
            {wide.length > 0 && (
              <dl className="space-y-2">
                {wide.map((i, n) => (
                  <Field key={n} label={i.label} value={<ItemValue item={i} />} />
                ))}
              </dl>
            )}
            {short.length > 0 && (
              <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                {short.map((i, n) => (
                  <Field key={n} label={i.label} value={<ItemValue item={i} />} />
                ))}
              </dl>
            )}
          </div>
        ) : (
          <p className="text-sm break-words">{e.summary || 'Без опису'}</p>
        )}

        {(meta || !e.counted) && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {!e.counted && <Badge tone="destructive">{e.statusLabel}</Badge>}
            {meta && <span>{meta}</span>}
          </p>
        )}
        {e.removeReason && <p className="text-sm text-error-strong">Причина: {e.removeReason}</p>}
      </div>

      <div className="w-16 shrink-0 text-right text-sm tabular-nums">
        {e.gating && e.counted ? (
          <span className="font-medium text-success">✓ Виконано</span>
        ) : (
          <span
            className={cn(
              'font-semibold',
              !e.counted && 'font-normal text-muted-foreground line-through'
            )}
            title={e.counted ? undefined : 'Не враховується'}
          >
            {e.score}
          </span>
        )}
      </div>
    </li>
  );
}

function ItemValue({ item }: { item: InspectionItem }) {
  if (item.file) {
    return (
      <span
        className="inline-flex items-center gap-1.5 break-all"
        title="Відкрити файл можуть лише його власник, адміністратор і відділ, що перевіряє рейтинг"
      >
        <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        {item.value}
      </span>
    );
  }
  if (item.href) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all text-brand underline underline-offset-4"
      >
        {item.value}
        <ExternalLink className="ml-1 inline size-3.5 align-[-2px]" aria-hidden />
      </a>
    );
  }
  return <span className="break-words whitespace-pre-line">{item.value}</span>;
}

// ── The section, before anybody is chosen ────────────────────────────────────

export function SectionOverview({
  section,
  title,
  year,
  closed,
  ranked,
  withEntries,
  stats,
  hrefFor,
}: {
  section: number;
  title: string;
  year: number;
  closed: boolean;
  /** Everybody the year ranks */
  ranked: number;
  /** …of whom this many have a line that counts */
  withEntries: number;
  stats: readonly IndicatorStat[];
  hrefFor: (indicatorKey: string) => string;
}) {
  const entries = stats.reduce((s, i) => s + i.entries, 0);

  const head = (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-[-0.01em]">
          Розділ {section}. {title}
        </h2>
        <p className="mt-0.5 text-sm text-foreground-soft">
          {year} рік{closed ? ' — закрито, дані зі збереженого знімка' : ''}. Оберіть НПП у списку,
          щоб переглянути кожен його запис, або показник нижче, щоб звузити список.
        </p>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Stat label="НПП із записами" value={withEntries} note={`із ${ranked}`} />
        <Stat label="Записів" value={entries} />
        <Stat
          label="Показників із записами"
          value={stats.filter((s) => s.entries > 0).length}
          note={`із ${stats.length}`}
        />
      </div>
    </div>
  );

  return (
    <PanelShell label={`Розділ ${section}: огляд`} head={head}>
      <table className="w-full table-fixed text-sm">
        <colgroup>
          <col style={{ width: '3.5rem' }} />
          <col />
          <col style={{ width: '4rem' }} />
          <col style={{ width: '4.5rem' }} />
          <col style={{ width: '5.5rem' }} />
        </colgroup>
        <thead>
          <tr className="border-b text-left text-xs font-medium text-foreground">
            <th className="py-2 pr-2 font-medium">№</th>
            <th className="py-2 pr-2 font-medium">Показник</th>
            <th className="py-2 text-center font-medium">НПП</th>
            <th className="py-2 text-center font-medium">Записів</th>
            <th className="py-2 text-center font-medium">Балів</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {stats.map((s) => {
            const empty = s.entries === 0;
            return (
              <tr key={s.key} className={cn('align-top', !empty && 'hover:bg-muted/50')}>
                <td className="py-2.5 pr-2 text-muted-foreground tabular-nums">{s.itemNumber}</td>
                <td className="py-2.5 pr-2">
                  {empty ? (
                    <span className="text-muted-foreground">{s.label}</span>
                  ) : (
                    <CellLink
                      href={hrefFor(s.key)}
                      label={`Показати записи: ${s.itemNumber} ${s.label}`}
                    >
                      {s.label}
                    </CellLink>
                  )}
                </td>
                <td
                  className={cn(
                    'py-2.5 text-center tabular-nums',
                    empty && 'text-muted-foreground'
                  )}
                >
                  {empty ? '—' : s.people}
                </td>
                <td
                  className={cn(
                    'py-2.5 text-center tabular-nums',
                    empty && 'text-muted-foreground'
                  )}
                >
                  {empty ? '—' : s.entries}
                </td>
                <td
                  className={cn(
                    'py-2.5 text-center font-semibold tabular-nums',
                    empty && 'font-normal text-muted-foreground'
                  )}
                >
                  {/* 5.1 scores nothing: a dash, not a zero that reads as a failure */}
                  {empty || s.score === 0 ? '—' : s.score}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </PanelShell>
  );
}
