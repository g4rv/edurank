'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { SearchInput } from '@/components/ui/search-input';
import { withParams } from '@/lib/url-params';

/**
 * Search by name for «Перевірка профілів». The text lives in the URL (`?q=`),
 * like the other filters, so a narrowed list is a link and the run buttons and
 * the Excel export act on exactly what is shown. Typing waits 400 ms before it
 * navigates, as on /staff; the other filters in the URL are kept.
 */
export function ProfileCheckSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A pending navigation must not fire after the page is gone
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  function onChange(value: string) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      router.replace(withParams(pathname, searchParams, { q: value.trim() }, { keepPage: true }));
    }, 400);
  }

  return (
    <SearchInput
      className="max-w-72 min-w-40 flex-1"
      placeholder="Пошук за ПІБ…"
      defaultValue={initial}
      onChange={(e) => onChange(e.target.value)}
      aria-label="Пошук за ПІБ"
    />
  );
}
