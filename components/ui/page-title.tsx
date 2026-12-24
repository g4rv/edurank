import { cn } from '@/lib/utils';

/**
 * A page's `h1`, drawn as §4 of `docs/aurora.md` sets it.
 *
 * One component because the class was written out on every page and came out
 * two ways: 28 pages had dropped the letter-spacing the rule asks for, and the
 * rest kept it. A title is the same object on every screen, so it is one place.
 */
export function PageTitle({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <h1 className={cn('text-2xl font-semibold tracking-[-0.01em]', className)}>{children}</h1>;
}
