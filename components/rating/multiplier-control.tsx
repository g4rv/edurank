'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { setActivityMultiplier } from '@/app/(dashboard)/moderation/actions';
import { MAX_MULTIPLIER, multiplied, multiplierProblem } from '@/lib/rating/multiplier';
import { Button } from '@/components/aurora/ui/button';
import { Input } from '@/components/aurora/ui/input';
import { Label } from '@/components/aurora/ui/label';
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
import { cn } from '@/lib/utils';

/**
 * ADMIN's «×N» under one entry's points on a person's Рейтинг tab (owner,
 * 2026-12-01: «instead of duplicating … we would just set a multiplier»). Only
 * ADMIN gets it — the НПП and everyone else see the points alone.
 */
export function MultiplierControl({
  activityId,
  label,
  score,
  multiplier,
}: {
  activityId: string;
  label: string;
  /** The stored score, already multiplied */
  score: number;
  multiplier: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(multiplier));
  const [isPending, startTransition] = useTransition();

  const base = Math.round((score / multiplier) * 100) / 100;
  const n = Number(value);
  const problem = value.trim() === '' ? 'Вкажіть множник' : multiplierProblem(n);

  function save() {
    if (problem) return;
    startTransition(async () => {
      const result = await setActivityMultiplier(activityId, n);
      if ('error' in result) {
        toast.error(result.error);
        return;
      }
      toast.success(n === 1 ? 'Множник знято' : `Множник ×${n} збережено`);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setValue(String(multiplier));
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          className={cn(
            'mt-0.5 block w-full rounded text-xs tabular-nums hover:underline',
            multiplier > 1 ? 'font-semibold text-brand-strong' : 'text-muted-foreground'
          )}
          aria-label={`Множник балів: ×${multiplier}. Змінити`}
          title="Множник балів (бачить лише адміністратор)"
        >
          ×{multiplier}
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Множник балів</DialogTitle>
          <DialogDescription>
            {label}. Діє лише на цей запис. Бачить лише адміністратор: НПП бачить тільки бали.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <DialogBody className="grid gap-2">
            <Label htmlFor={`mult-${activityId}`}>
              Множник (ціле число від 1 до {MAX_MULTIPLIER})
            </Label>
            <Input
              id={`mult-${activityId}`}
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_MULTIPLIER}
              step={1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-invalid={!!problem}
              autoFocus
            />
            {problem ? (
              <p className="text-sm text-error">{problem}</p>
            ) : (
              <p className="text-sm text-foreground-soft tabular-nums">
                {base} × {n} = <strong>{multiplied(base, n)}</strong> балів
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Скасувати
            </Button>
            <Button type="submit" loading={isPending} disabled={!!problem}>
              Зберегти
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
