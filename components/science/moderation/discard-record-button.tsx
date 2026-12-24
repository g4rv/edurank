'use client';

import { DiscardWithReasonButton } from '@/components/ui/discard-with-reason-button';
import { removeScienceRecord } from '@/app/(dashboard)/moderation/science-actions';

/** ННВ's «Відхилити» on the наукова робота post-check feed. */
export function DiscardRecordButton({
  recordId,
  label,
  staffName,
}: {
  recordId: string;
  label: string;
  staffName: string;
}) {
  return (
    <DiscardWithReasonButton
      id={`science-${recordId}`}
      title="Відхилити запис?"
      description={
        <>
          <span className="font-medium text-foreground">{label}</span> ({staffName}) перестане
          рахуватись у виконано — і в усіх співавторів теж, бо підтвердження в них спільне. Автор
          побачить вказану причину, виправить підтвердження й надішле роботу повторно; ви також
          можете відновити її самі.
        </>
      }
      placeholder="Наприклад: посилання веде на іншу статтю"
      done="Запис відхилено"
      discard={(reason) => removeScienceRecord(recordId, reason)}
    />
  );
}
