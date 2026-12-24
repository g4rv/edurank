import { NPP_RATING_CLOSED_DETAIL, NPP_RATING_CLOSED_NOTE } from '@/lib/rating/npp-access';
import { EmptyState } from '@/components/ui/card';
import { PageTitle } from '@/components/ui/page-title';

/**
 * What an НПП sees where their rating or Характеристика used to be, while
 * `NPP_RATING_OPEN` is false.
 *
 * It keeps the page's own heading, so somebody who followed a link or a
 * bookmark lands where they expected and reads why it is empty — rather than
 * being redirected to /profile with nothing said, which reads as a fault.
 */
export function RatingClosedNote({ title }: { title: string }) {
  return (
    <div className="space-y-6">
      <PageTitle>{title}</PageTitle>
      <EmptyState>
        <p className="text-base font-medium text-foreground">{NPP_RATING_CLOSED_NOTE}</p>
        <p className="mx-auto mt-1.5 max-w-md">{NPP_RATING_CLOSED_DETAIL}</p>
      </EmptyState>
    </div>
  );
}
