'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

/**
 * «Додати …» — a list page's create form, in a dialog over the list.
 *
 * The факультет, кафедра and відділ dialogs were one file written three times;
 * only the words and the form differed. The form is passed as a function so it
 * receives the two things the dialog owns: closing on «Скасувати», and closing
 * and refreshing the list once the record is saved.
 */
export function CreateDialog({
  trigger,
  title,
  description,
  children,
}: {
  /** The button's text — «Додати кафедру». */
  trigger: string;
  title: string;
  description: string;
  children: (form: { onCancel: () => void; onSuccess: () => void }) => React.ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus />
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {children({
            onCancel: () => setOpen(false),
            onSuccess: () => {
              setOpen(false);
              router.refresh();
            },
          })}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
