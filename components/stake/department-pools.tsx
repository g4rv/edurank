'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatStake } from '@/lib/stake/units';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table';
import { CellLink } from '@/components/ui/cell-link';
import { StakeTermHint } from '@/components/stake/stake-term-hint';
import { setBonusPool, setDepartmentStake } from '@/app/(dashboard)/admin/stakes/actions';
import type { DepartmentStakeRow } from '@/lib/queries/list-stake-settings';

/**
 * Every кафедра, its two funds, and what is left of them.
 *
 * «Фонд», not «пул» — there is no such word in Ukrainian and the проректор
 * reading this page has never used it (owner, 2026-08-17).
 *
 * The list replaced a picker (2026-08-17). One кафедра at a time was right while
 * the page existed to spread a single pool; it is wrong for the проректор, whose
 * job is to look at all 31 and decide where the ставки go. A select forces them
 * to open thirty-one pages to answer «who still has money».
 *
 * Both pools are typed here and the distribution happens a click away, because
 * these are two different people's work: ADMIN allocates, the завідувач spreads.
 */
export function DepartmentPools({
  rows,
  year,
  canEdit,
}: {
  rows: DepartmentStakeRow[];
  year: number;
  /** ADMIN. A head reaches this page too, and reads it. */
  canEdit: boolean;
}) {
  return (
    // The shared `Table` with `fill`: the headings stay in place while the rows
    // scroll inside the card.
    //
    // Ten rows tall. Thirty-five кафедри ran the page past two screens and
    // buried the position settings underneath it — an ADMIN had no way of
    // knowing they were there (owner, 2026-08-17).
    <div className="flex h-[568px] min-h-0 flex-col">
      <Table
        columns={[null, '5rem', '10rem', '10rem', '9rem']}
        fill
        head={
          <TableRow>
            <TableHead>Кафедра</TableHead>
            <TableHead numeric className="whitespace-nowrap">
              НПП
            </TableHead>
            <TableHead numeric className="whitespace-nowrap">
              <span className="inline-flex items-center gap-1">
                Основний фонд
                <StakeTermHint term="kst" />
              </span>
            </TableHead>
            <TableHead numeric className="whitespace-nowrap">
              <span className="inline-flex items-center gap-1">
                Бонусний фонд
                <StakeTermHint term="bonusPool" />
              </span>
            </TableHead>
            <TableHead numeric className="whitespace-nowrap">
              <span className="inline-flex items-center gap-1">
                Залишок
                <StakeTermHint term="remaining" />
              </span>
            </TableHead>
          </TableRow>
        }
      >
        <TableBody>
          {rows.map((row) => (
            <PoolRow key={row.id} row={row} year={year} canEdit={canEdit} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function PoolRow({
  row,
  year,
  canEdit,
}: {
  row: DepartmentStakeRow;
  year: number;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [kst, setKst] = useState(row.kstHundredths === null ? '' : formatStake(row.kstHundredths));
  const [bonus, setBonus] = useState(
    row.bonusPoolHundredths === null ? '' : formatStake(row.bonusPoolHundredths)
  );

  /**
   * Has a PERSON typed in this row?
   *
   * `onBlur` fires for reasons that are not a decision — a re-render moving
   * focus, Fast Refresh remounting the tree, a navigation. Comparing the field
   * to the stored value is not enough on its own, because a remount can leave
   * state and props briefly disagreeing and the comparison then reads as an
   * edit. This page writes ставки for 31 кафедри, so a write nobody asked for is
   * the one thing it must not do (2026-08-17: a bonus pool of 5,00 appeared on a
   * кафедра nobody had typed into).
   */
  const [touched, setTouched] = useState<{ kst: boolean; bonus: boolean }>({
    kst: false,
    bonus: false,
  });

  /** Written on leaving the field, like every other ставка input in the app */
  function commit(which: 'kst' | 'bonus', value: string) {
    const stored =
      which === 'kst'
        ? row.kstHundredths === null
          ? ''
          : formatStake(row.kstHundredths)
        : row.bonusPoolHundredths === null
          ? ''
          : formatStake(row.bonusPoolHundredths);
    if (!touched[which]) return;
    if (value.trim() === stored) return;
    if (which === 'kst' && value.trim() === '') return; // Кст has no «none»

    setError(null);
    startTransition(async () => {
      const form = new FormData();
      form.set('departmentId', row.id);
      form.set('year', String(year));
      form.set(which === 'kst' ? 'kst' : 'bonusPool', value);

      const result =
        which === 'kst' ? await setDepartmentStake(null, form) : await setBonusPool(null, form);
      if (result && 'error' in result) setError(result.error);
      else {
        setTouched((t) => ({ ...t, [which]: false }));
        router.refresh();
      }
    });
  }

  const overspent = row.remainingHundredths !== null && row.remainingHundredths < 0;

  return (
    <>
      <TableRow hoverable>
        {/* The same treatment every other list in the app gives a row link —
            `CellLink`, the arrow saying which text opens something without
            having to be hunted for. A separate chevron column stood here and
            was a second link to the same place.

            **The TEXT, not the cell** (owner, 2026-09-21). This held its own
            copy of the absolute-overlay trick `RowLinkCell` used to use, with
            the same two costs: the кафедра name could not be selected, and the
            empty half of the cell navigated. See `row-link-cell.tsx`. */}
        <TableCell>
          <CellLink href={`/stakes/${row.id}`} className="font-medium">
            {row.name}
          </CellLink>
          {/* Amber, not red: overspending is allowed and shown, never refused —
              ladder rounding can put the формула's own proposal above `Кст`, so
              this is «look at this row», not «something is broken».

              A pill beside the name rather than a tooltip: a кафедра that has
              overspent should say so while somebody is scanning the column, not
              only once they point at it. The amount stays in «Залишок», which
              carries its own breakdown.

              Outside the link on purpose — inside it, the pill picked up the
              hover underline as if it were a second destination. */}
          {overspent && (
            <Badge tone="warn" className="ml-2">
              Перевитрачено
            </Badge>
          )}
          {/* How much of this кафедра is a DECISION and how much is still the
              формула's proposal.
              «Залишок» agrees with the кафедра's own grid now — both compute it
              through `openingStake` — but agreeing is not the same as settled:
              a row nobody has saved contributes the формула's number, and the
              завідувач may yet choose differently.
              **Phrased as what WAS saved, not what was not** (owner,
              2026-08-31): «Незбережено: 14» does not say what is missing, while
              «Збережено: 0 з 14 НПП» says it in the reader's own terms. `НПП`
              stays in the label even though the column beside it repeats the
              figure — the badge has to be readable on its own.
              It also separates two things one number could not. `0 з 14` is a
              кафедра nobody has started, which is ordinary while most accounts
              are still unactivated. `18 з 19` is a split that WAS made and has
              since gained somebody — the case worth opening, and the one that
              used to hide among the others.
              Only where `Кст` is set: an unfunded кафедра shows «—» for
              «Залишок» and can mislead nobody, and badging all 28 of them would
              bury the ones that matter. */}
          {row.kstHundredths !== null && row.unsavedCount > 0 && (
            <Badge tone="warn" className="ml-2 whitespace-nowrap">
              Збережено: {Math.max(0, row.headcount - row.unsavedCount)} з {row.headcount} НПП
            </Badge>
          )}
          <span className="block text-xs text-muted-foreground">{row.faculty}</span>
        </TableCell>

        <TableCell numeric>{row.headcount}</TableCell>

        <TableCell align="right">
          {canEdit ? (
            <Input
              value={kst}
              onChange={(e) => {
                setKst(e.target.value);
                setTouched((t) => ({ ...t, kst: true }));
              }}
              onBlur={() => commit('kst', kst)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              disabled={pending}
              inputMode="decimal"
              placeholder="—"
              aria-label={`Основний фонд для ${row.name}`}
              aria-invalid={row.belowMinimum}
              className={cn(
                'h-8 w-24 text-right tabular-nums',
                row.belowMinimum && 'border-error text-error'
              )}
            />
          ) : (
            <span className="tabular-nums">
              {row.kstHundredths === null ? '—' : formatStake(row.kstHundredths)}
            </span>
          )}
        </TableCell>

        <TableCell align="right">
          {canEdit ? (
            <Input
              value={bonus}
              onChange={(e) => {
                setBonus(e.target.value);
                setTouched((t) => ({ ...t, bonus: true }));
              }}
              onBlur={() => commit('bonus', bonus)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              disabled={pending || row.kstHundredths === null}
              inputMode="decimal"
              placeholder="—"
              aria-label={`Бонусний фонд для ${row.name}`}
              title={
                row.kstHundredths === null
                  ? 'Спочатку встановіть основний фонд'
                  : 'Другий фонд — розподіляється вручну за здобувачів і посади'
              }
              className="h-8 w-24 text-right tabular-nums"
            />
          ) : (
            <span className="tabular-nums">
              {row.bonusPoolHundredths === null ? '—' : formatStake(row.bonusPoolHundredths)}
            </span>
          )}
        </TableCell>

        {/* One number, both pools. The split is on hover: a проректор scanning
            thirty-one rows wants «скільки лишилось», and only stops on the ones
            where the answer is surprising. */}
        <TableCell
          numeric
          className={cn('font-medium', overspent && 'text-error')}
          /* The breakdown, plus WHAT IT LEAVES OUT. This cell carries the
             explanation rather than the «Незбережено» pill, because the name
             cell above is covered by a row-wide link overlay and a `title`
             there never surfaces — the comment beside that pill says so. This
             td has no overlay, so this one works. */
          title={
            row.kstHundredths === null
              ? undefined
              : `початковий ${formatStake(row.kstHundredths)} + бонусний ${formatStake(row.bonusPoolHundredths ?? 0)} − розподілено ${formatStake(row.distributedHundredths)}` +
                (row.unsavedCount > 0
                  ? `\n\nСтавку збережено для ${Math.max(0, row.headcount - row.unsavedCount)} з ${row.headcount} НПП. Решту порахувала формула — завідувач їх ще не підтвердив.`
                  : '')
          }
        >
          {row.remainingHundredths === null ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            formatStake(row.remainingHundredths)
          )}
        </TableCell>
      </TableRow>

      {error && (
        <TableRow>
          <TableCell colSpan={5} className="bg-error-surface py-1.5 text-xs text-error-strong">
            {row.name}: {error}
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
