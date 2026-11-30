'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Button } from '@/components/aurora/ui/button';
import { Input } from '@/components/aurora/ui/input';
import { Switch } from '@/components/aurora/ui/switch';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/aurora/ui/dialog';
import { saveDisciplineSetup } from '@/app/(dashboard)/moderation/disciplines/actions';

export interface SetupItem {
  /** The stored row; none for a name added in this dialog */
  id?: string;
  name: string;
}

type Line = SetupItem & { key: string };

let lineSeq = 0;
const toLines = (items: SetupItem[]): Line[] =>
  items.map((i) => ({ ...i, key: i.id ?? `new-${++lineSeq}` }));

/**
 * ADMIN's «Налаштувати» on «Дисципліни 5.1» (owner, 2026-11-30): one person's
 * mandatory list for the open year — rename a line in place, remove it, add one —
 * and the «не лектор» switch, which frees them from 5.1 for that year. A draft
 * until «Зберегти»; the server decides (`saveDisciplineSetup`).
 *
 * Opened by its own button, or — for a person picked by name — from outside
 * (`open` / `onOpenChange`, no button).
 */
export function DisciplineSetupDialog({
  staffId,
  person,
  year,
  nonLecturer,
  items,
  open: openProp,
  onOpenChange,
}: {
  staffId: string;
  person: string;
  year: number;
  nonLecturer: boolean;
  items: SetupItem[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const router = useRouter();
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : ownOpen;
  const [lines, setLines] = useState<Line[]>(() => toLines(items));
  const [off, setOff] = useState(nonLecturer);
  const [isPending, startTransition] = useTransition();

  function setOpen(next: boolean) {
    // Every opening starts from what is stored
    if (next) {
      setLines(toLines(items));
      setOff(nonLecturer);
    }
    if (controlled) onOpenChange?.(next);
    else setOwnOpen(next);
  }

  const edit = (key: string, name: string) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, name } : l)));
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));
  const add = () => setLines((ls) => [...ls, { key: `new-${++lineSeq}`, name: '' }]);

  function save() {
    startTransition(async () => {
      try {
        const result = await saveDisciplineSetup({
          staffId,
          nonLecturer: off,
          items: lines.map(({ id, name }) => ({ id, name })),
        });
        if ('error' in result) {
          toast.error(result.error);
          return;
        }
        toast.success('Збережено');
        setOpen(false);
        router.refresh();
      } catch {
        toast.error('Не вдалося зберегти. Зміни не застосовано');
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!controlled && (
        <DialogTrigger asChild>
          <Button type="button" variant="outline" size="sm">
            Налаштувати
          </Button>
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Дисципліни 5.1 · {year}</DialogTitle>
          <DialogDescription>{person}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="space-y-5">
            <label className="flex items-start gap-3 rounded-lg border p-3">
              <Switch checked={off} onCheckedChange={setOff} disabled={isPending} />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium">Не лектор у {year} році</span>
                <span className="block text-sm text-foreground-soft">
                  Пункт 5.1 не вимагається: рейтинг не обнулюється при закритті року. Записи людини
                  не змінюються.
                </span>
              </span>
            </label>

            <div className="space-y-2">
              <p className="text-sm font-medium">Обов’язкові дисципліни</p>
              {lines.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Список порожній — достатньо одного запису 5.1.
                </p>
              ) : (
                <ul className="space-y-2">
                  {lines.map((l, i) => (
                    <li key={l.key} className="flex items-center gap-2">
                      <Input
                        value={l.name}
                        onChange={(e) => edit(l.key, e.target.value)}
                        placeholder="Назва дисципліни"
                        aria-label={`Дисципліна ${i + 1}`}
                        maxLength={300}
                        disabled={isPending}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Прибрати «${l.name}»`}
                        disabled={isPending}
                        onClick={() => remove(l.key)}
                      >
                        <X className="size-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <Button type="button" variant="outline" size="sm" disabled={isPending} onClick={add}>
                Додати дисципліну
              </Button>
              <p className="text-xs text-muted-foreground">
                Перейменування зберігає зарахування «без запису». Повторний імпорт зі списків кафедр
                (db:import-disciplines) замінить цей список.
              </p>
            </div>
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={isPending}>
              Скасувати
            </Button>
          </DialogClose>
          <Button type="button" onClick={save} disabled={isPending}>
            {isPending ? 'Зберігаю…' : 'Зберегти'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
