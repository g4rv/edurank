'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Lock, LockOpen } from 'lucide-react';
import {
  setDepartmentRatingLock,
  setSectionLock,
  type RatingAdminState,
} from '@/app/(dashboard)/admin/rating/actions';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/aurora/ui/alert-dialog';
import { Badge } from '@/components/aurora/ui/badge';
import { Button } from '@/components/aurora/ui/button';
import { Card } from '@/components/aurora/ui/card';

export interface LockPart {
  /** A section's number, or `department` for Рейтинг кафедри */
  key: number | 'department';
  title: string;
  /** Formatted date it was closed, or null while open */
  lockedOn: string | null;
}

/**
 * Close a part of the open year before the year itself (owner, 2026-12-01:
 * «section 3 closes sooner», and Рейтинг кафедри on its own date). Only ADMIN
 * changes a closed part. Closing the year closes everything anyway.
 */
export function RatingPartLocks({ year, parts }: { year: number; parts: LockPart[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function run(action: () => Promise<RatingAdminState>) {
    startTransition(async () => {
      const result = await action();
      if ('error' in result) {
        toast.error(result.error);
        return;
      }
      if (result.message) toast.success(result.message);
      router.refresh();
    });
  }

  const toggle = (part: LockPart) => {
    const lock = part.lockedOn === null;
    return part.key === 'department'
      ? () => setDepartmentRatingLock(year, lock)
      : () => setSectionLock(year, part.key as number, lock);
  };

  return (
    <Card padding="none">
      <div className="border-b px-5 py-4">
        <h2 className="text-sm font-semibold tracking-wide uppercase">
          Закрити частину {year} року раніше
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-foreground-soft">
          Закрита частина лишається видимою, але змінювати її може лише адміністратор: НПП не
          додають і не видаляють записів, відділи не вносять даних, модератори не відхиляють. Коли
          закривається весь рік, закривається все.
        </p>
      </div>
      <ul>
        {parts.map((part) => {
          const lock = part.lockedOn === null;
          return (
            <li
              key={String(part.key)}
              className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3 last:border-0"
            >
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{part.title}</span>
                {part.lockedOn ? (
                  <Badge tone="warn">Закрито з {part.lockedOn}</Badge>
                ) : (
                  <Badge tone="ok">Відкрито</Badge>
                )}
              </span>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm" loading={isPending}>
                    {lock ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
                    {lock ? 'Закрити' : 'Відкрити'}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {lock ? 'Закрити' : 'Відкрити'} «{part.title}»?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {lock
                        ? 'Змінювати записи зможе лише адміністратор. Бали не змінюються. Відкрити можна будь-коли, поки рік відкритий.'
                        : 'Записи знову зможуть змінювати всі, хто міг до закриття.'}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Скасувати</AlertDialogCancel>
                    <AlertDialogAction onClick={() => run(toggle(part))}>
                      {lock ? 'Закрити' : 'Відкрити'}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
