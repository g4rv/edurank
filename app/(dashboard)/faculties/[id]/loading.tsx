import { Skeleton } from '@/components/ui/skeleton';
import { Card } from '@/components/ui/card';
import { ListTableSkeleton } from '@/components/ui/list-table-skeleton';

export default function FacultyDetailLoading() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-4 w-24" />

      <div className="flex items-start justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-9 rounded-lg" />
          <Skeleton className="h-9 w-9 rounded-lg" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="space-y-2">
          <Skeleton className="h-3 w-12" />
          <Skeleton className="h-4 w-40" />
        </Card>
        <Card className="space-y-3">
          <Skeleton className="h-3 w-20" />
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex justify-between">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-10" />
            </div>
          ))}
        </Card>
      </div>

      <ListTableSkeleton
        titled
        columns={['flex-1', 'basis-80', 'basis-80']}
        headWidths={['w-12', 'w-16', 'w-24']}
        rows={Array.from({ length: 6 }, () => ['w-44', 'w-32', 'w-36'])}
      />
    </div>
  );
}
