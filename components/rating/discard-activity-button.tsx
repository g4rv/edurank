'use client';

import { DiscardWithReasonButton } from '@/components/ui/discard-with-reason-button';
import { removeActivity } from '@/app/(dashboard)/moderation/actions';

/** «Відхилити» on a rating self-report in /moderation. */
export function DiscardActivityButton({
  activityId,
  label,
  staffName,
}: {
  activityId: string;
  label: string;
  staffName: string;
}) {
  return (
    <DiscardWithReasonButton
      id={activityId}
      title="Відхилити досягнення?"
      description={
        <>
          <span className="font-medium text-foreground">{label}</span> ({staffName}) буде відхилено,
          а бали знято з рейтингу. НПП побачить вказану причину і зможе подати досягнення повторно.
        </>
      }
      placeholder="Наприклад: публікацію не знайдено у Scopus"
      done="Досягнення відхилено"
      discard={(reason) => removeActivity(activityId, reason)}
    />
  );
}
