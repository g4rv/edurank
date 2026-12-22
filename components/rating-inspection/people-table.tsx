import { EmptyState } from '@/components/aurora/ui/card';
import { Table, TableBody, TableCell, TableRow } from '@/components/aurora/ui/table';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import type { InspectedPerson } from '@/lib/rating/inspection';

/**
 * The people column of «Перегляд рейтингу»: one row a person, their score in
 * the section and how many lines are behind it. The name opens the person in
 * the panel beside the list — the list stays, so going through people one by
 * one never loses your place in it.
 *
 * Narrow on purpose (≈ 26rem): the кафедра sits under the name rather than in a
 * column, because the panel beside it needs the width more than a column of
 * sentence-long кафедра names does.
 */
export function PeopleTable({
  rows,
  head,
  selectedId,
  hrefFor,
  emptyAction,
}: {
  rows: readonly InspectedPerson[];
  head: React.ReactNode;
  selectedId: string | null;
  hrefFor: (id: string) => string;
  emptyAction?: React.ReactNode;
}) {
  if (rows.length === 0) {
    return (
      <EmptyState className="shrink-0" action={emptyAction}>
        Нікого не знайдено
      </EmptyState>
    );
  }

  return (
    <Table // The two figure columns are as wide as their headers — «ЗАПИСІВ» and
      // «БАЛИ» with the sort arrow — or the label runs into the cell edge
      columns={['3rem', null, '6.5rem', '5.5rem']}
      head={head}
      fill
    >
      <TableBody>
        {rows.map((row, index) => {
          const selected = row.id === selectedId;
          return (
            <TableRow
              key={row.id}
              hoverable={!selected}
              aria-current={selected ? 'true' : undefined}
              data-inspection-selected={selected ? '' : undefined}
              className={cn('[&>td]:align-middle', selected && 'bg-brand/10')}
            >
              <TableCell numeric align="center" muted>
                {index + 1}
              </TableCell>

              {/* A block link, not `RowLinkCell`: the name and the кафедра must
                  truncate inside the fixed column, and an inline-flex link
                  grows past it into the figures. No ↗ either — the row opens
                  the panel beside it, it does not leave the list. */}
              <td className="min-w-0 px-4 py-2.5 font-medium">
                <Link
                  href={hrefFor(row.id)}
                  scroll={false}
                  className="group/name block min-w-0 rounded-sm outline-offset-2"
                >
                  <span
                    className={cn(
                      'block truncate underline-offset-4 group-hover/name:underline',
                      selected && 'text-brand-strong'
                    )}
                    title={row.name}
                  >
                    {row.name}
                  </span>
                  <span
                    className="block truncate text-xs font-normal text-muted-foreground"
                    title={row.department ?? row.partTimeDepartments.join(', ')}
                  >
                    {row.department ?? (row.partTimeDepartments.join(', ') || '—')}
                    {row.partTimeDepartments.length > 0 && ' · сумісник'}
                  </span>
                </Link>
              </td>

              <TableCell
                numeric
                align="center"
                className={cn(row.entries === 0 && 'text-muted-foreground')}
                title={row.discarded > 0 ? `Ще відхилено: ${row.discarded}` : undefined}
              >
                {row.entries}
              </TableCell>

              <TableCell
                numeric
                align="center"
                className={cn(
                  'font-semibold',
                  row.score === 0 && 'font-normal text-muted-foreground'
                )}
              >
                {row.score}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
