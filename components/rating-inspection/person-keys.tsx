'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Typing somewhere, or a dialog / list open over the page: the keys are theirs */
function busy(e: KeyboardEvent): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return true;
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return true;
  return !!el.closest('[role="listbox"], [role="dialog"], [role="alertdialog"]');
}

/**
 * Going through people one by one is what an inspector does, so ← / → (and
 * k / j) move to the previous / next person in the list as it is on screen.
 * Up and down stay the page's scrolling keys.
 *
 * Also brings the chosen row into view in the list: next / previous can walk
 * past the bottom of what the list shows.
 */
export function PersonKeys({
  prevHref,
  nextHref,
}: {
  prevHref: string | null;
  nextHref: string | null;
}) {
  const router = useRouter();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (busy(e)) return;
      const href =
        e.key === 'ArrowLeft' || e.key === 'k'
          ? prevHref
          : e.key === 'ArrowRight' || e.key === 'j'
            ? nextHref
            : null;
      if (!href) return;
      e.preventDefault();
      router.push(href, { scroll: false });
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prevHref, nextHref, router]);

  useEffect(() => {
    document.querySelector('[data-inspection-selected]')?.scrollIntoView({ block: 'nearest' });
  }, [prevHref, nextHref]);

  return null;
}
