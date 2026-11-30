'use client';

import { useState } from 'react';
import { Button } from '@/components/aurora/ui/button';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/aurora/ui/combobox';
import { DisciplineSetupDialog } from './discipline-setup-dialog';

export interface DisciplineCandidate {
  id: string;
  name: string;
  department: string | null;
}

/**
 * ADMIN picks somebody who is not on «Дисципліни 5.1» yet — no list and no mark —
 * to give them a list or mark them «не лектор» (owner, 2026-11-30). Opens the
 * same dialog as a row's «Налаштувати», empty.
 */
export function DisciplinePersonAdd({
  candidates,
  year,
}: {
  candidates: DisciplineCandidate[];
  year: number;
}) {
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState(false);
  const chosen = candidates.find((c) => c.id === picked);
  const label = (p: DisciplineCandidate) => (p.department ? `${p.name} — ${p.department}` : p.name);

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-full sm:w-96">
        <Combobox
          items={candidates}
          value={picked}
          onChange={setPicked}
          filter={(p, q) => label(p).toLowerCase().includes(q.toLowerCase())}
          displayValue={chosen ? label(chosen) : ''}
        >
          <ComboboxInput placeholder="Прізвище…" aria-label="Знайти НПП" />
          <ComboboxContent>
            <ComboboxEmpty>Нікого не знайдено</ComboboxEmpty>
            <ComboboxList<DisciplineCandidate>>
              {(p) => (
                <ComboboxItem key={p.id} value={p.id}>
                  {label(p)}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </div>
      <Button type="button" disabled={!chosen} onClick={() => setOpen(true)}>
        Додати
      </Button>
      {chosen && (
        <DisciplineSetupDialog
          key={chosen.id}
          staffId={chosen.id}
          person={chosen.name}
          year={year}
          nonLecturer={false}
          items={[]}
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) setPicked('');
          }}
        />
      )}
    </div>
  );
}
