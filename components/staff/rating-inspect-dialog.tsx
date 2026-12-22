'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ScanSearch } from 'lucide-react';
import { setRatingInspectSections } from '@/app/(dashboard)/staff/[id]/actions';
import { Button } from '@/components/aurora/ui/button';
import { Checkbox } from '@/components/aurora/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/aurora/ui/dialog';
import { RATING_SECTIONS } from '@/lib/rating/inspection';

/**
 * Which rating sections this person may read on «Перегляд рейтингу» (owner,
 * 2026-12-22: ADMIN sets it here instead of a script on the server). ADMIN
 * only — the caller draws it, the action refuses anybody else.
 *
 * The button carries the granted numbers, so the grant is seen without opening
 * anything. A refusal stays inside the dialog, beside the button to try again.
 */
export function RatingInspectDialog({
  staffId,
  sections,
  size = 'sm',
  className,
  disabled,
}: {
  staffId: string;
  sections: readonly number[];
  size?: 'sm' | 'default';
  className?: string;
  disabled: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number[]>([...sections]);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const changed =
    picked.length !== sections.length || picked.some((number) => !sections.includes(number));

  function onOpenChange(next: boolean) {
    if (saving) return;
    // Every opening starts from what is stored, never from an abandoned draft
    if (next) {
      setPicked([...sections]);
      setError(null);
    }
    setOpen(next);
  }

  function save() {
    setError(null);
    startSaving(async () => {
      try {
        const result = await setRatingInspectSections(staffId, { sections: picked });
        if ('error' in result) {
          setError(result.error);
          return;
        }
        toast.success(result.message ?? 'Збережено');
        setOpen(false);
        router.refresh();
      } catch {
        // The request itself failed (no connection): nothing reached the server
        setError('Не вдалося зберегти. Перевірте інтернет і спробуйте ще раз');
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size={size} className={className} disabled={disabled}>
          <ScanSearch />
          Перегляд рейтингу
          {sections.length > 0 && `: Р${sections.join(', Р')}`}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Перегляд рейтингу</DialogTitle>
          <DialogDescription>
            У вибраних розділах людина бачитиме записи й бали всіх НПП за всі роки, без права щось
            змінювати. Якщо нічого не вибрано, доступу немає.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <fieldset disabled={saving} className="space-y-1">
            <legend className="sr-only">Розділи рейтингу</legend>
            {RATING_SECTIONS.map((number) => (
              <label key={number} className="flex cursor-pointer items-center gap-2 py-1.5 text-sm">
                <Checkbox
                  checked={picked.includes(number)}
                  onCheckedChange={(checked) =>
                    setPicked((now) =>
                      checked === true ? [...now, number] : now.filter((n) => n !== number)
                    )
                  }
                />
                Розділ {number}
              </label>
            ))}
          </fieldset>
          {error && (
            <p role="alert" className="mt-2 text-sm text-error">
              {error}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button disabled={saving || !changed} onClick={save}>
            {saving ? 'Збереження…' : 'Зберегти'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
