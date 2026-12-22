import { Skeleton } from '@/components/ui/skeleton';
import { ListHeader } from '@/components/aurora/ui/list-header';
import { ListTableSkeleton } from '@/components/ui/list-table-skeleton';

/**
 * «Перегляд рейтингу» while it loads — the same header card, the same list
 * column and the same panel the page draws, so nothing moves when they arrive.
 */
const COLUMNS = ['w-12', 'flex-1', 'w-26', 'w-22'] as const;
const ROWS = [
  ['w-5', 'w-48', 'w-5', 'w-8'],
  ['w-5', 'w-56', 'w-5', 'w-8'],
  ['w-5', 'w-40', 'w-5', 'w-8'],
  ['w-5', 'w-52', 'w-5', 'w-8'],
  ['w-5', 'w-44', 'w-5', 'w-8'],
  ['w-5', 'w-56', 'w-5', 'w-8'],
  ['w-5', 'w-48', 'w-5', 'w-8'],
  ['w-5', 'w-40', 'w-5', 'w-8'],
] as const;

export default function RatingInspectionLoading() {
  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <ListHeader
        title="Перегляд рейтингу"
        subtitle={<Skeleton className="h-4 w-72" />}
        actions={<Skeleton className="h-8 w-24 rounded-lg" />}
        filters={
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-8 w-72 rounded-lg" />
              <Skeleton className="h-8 min-w-56 flex-1 rounded-lg" />
              <Skeleton className="h-8 min-w-56 flex-1 rounded-lg" />
            </div>
            <Skeleton className="h-8 w-full rounded-lg" />
          </div>
        }
      />
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(24rem,32rem)_minmax(0,1fr)]">
        <ListTableSkeleton
          columns={COLUMNS}
          rows={ROWS}
          headWidths={['w-4', 'w-10', 'w-12', 'w-8']}
        />
        <div className="space-y-4 rounded-xl border bg-card p-5 shadow-card">
          <Skeleton className="h-6 w-80" />
          <Skeleton className="h-4 w-full max-w-xl" />
          <div className="grid grid-cols-3 gap-4">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    </div>
  );
}
