'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Ban } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
} from '@/components/ui/alert-dialog';

/**
 * «Відхилити» with a reason — a moderator refusing somebody's submission.
 *
 * The rating's self-reports and the наукова робота feed each had a copy of this
 * file; only the words and the server action differed. The reason is required
 * because the author sees it and has to know what to fix.
 */
export function DiscardWithReasonButton({
  id,
  title,
  description,
  placeholder,
  done,
  discard,
}: {
  /** Unique per row, for the reason box's label. */
  id: string;
  title: string;
  description: React.ReactNode;
  placeholder: string;
  /** The toast once it is refused — «Досягнення відхилено». */
  done: string;
  discard: (reason: string) => Promise<{ error: string } | object>;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [reason, setReason] = useState('');

  function handleDiscard() {
    startTransition(async () => {
      const result = await discard(reason);
      if ('error' in result) {
        toast.error(result.error);
        return;
      }
      toast.success(done);
      setReason('');
      router.refresh();
    });
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        {/* `destructive`, not `outline` with the colour painted on by hand
            (2026-09-21). §3 of `docs/aurora.md`: an action that refuses or
            removes somebody's work wears the VARIANT named for what it does. */}
        <Button variant="destructive" size="sm">
          <Ban className="size-4" />
          Відхилити
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <Label htmlFor={`discard-reason-${id}`}>Причина відхилення</Label>
          <Textarea
            id={`discard-reason-${id}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={placeholder}
            maxLength={500}
            rows={3}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Скасувати</AlertDialogCancel>
          <AlertDialogAction onClick={handleDiscard} disabled={isPending || !reason.trim()}>
            {isPending ? 'Відхилення...' : 'Відхилити'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
