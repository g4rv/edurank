'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/aurora/ui/combobox';

interface Option {
  value: string;
  label: string;
  /** Lines under it this year, shown after the name so empty ones read as such */
  entries: number;
}

/**
 * «Показник» on «Перегляд рейтингу»: narrow the people to those with a line
 * under one indicator, and the person's lines to that indicator. Searchable —
 * Розділ 3 holds 28 indicators whose names are sentences.
 */
export function IndicatorFilter({
  indicators,
}: {
  indicators: readonly { key: string; itemNumber: string; label: string; entries: number }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = searchParams.get('ind') ?? '';

  const items: Option[] = indicators.map((i) => ({
    value: i.key,
    label: `${i.itemNumber} ${i.label}`,
    entries: i.entries,
  }));
  const chosen = items.find((i) => i.value === current);

  function choose(value: string) {
    const sp = new URLSearchParams(searchParams.toString());
    if (value) sp.set('ind', value);
    else sp.delete('ind');
    router.push(`${pathname}?${sp.toString()}`);
  }

  return (
    <Combobox
      items={items}
      value={chosen ? current : ''}
      onChange={choose}
      displayValue={chosen?.label ?? ''}
      filter={(o, q) => o.label.toLowerCase().includes(q.toLowerCase())}
    >
      <ComboboxInput placeholder="Усі показники розділу" aria-label="Показник" clearable />
      <ComboboxContent>
        <ComboboxEmpty>Такого показника немає</ComboboxEmpty>
        <ComboboxList<Option>>
          {(o) => (
            <ComboboxItem key={o.value} value={o.value}>
              <span className="flex w-full items-baseline justify-between gap-3">
                <span>{o.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {o.entries}
                </span>
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
