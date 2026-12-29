import { cn } from '@/lib/utils';

/**
 * A strip that tells the reader something about the screen they are on — a
 * warning before an action, an error that has no field to sit under, a note.
 *
 * About twenty were written by hand, each with its own padding (`p-3`,
 * `px-3 py-2`, `px-4 py-3`), text size and tint — `bg-error/5` in one place,
 * `bg-error-surface` in the next. One drawing now; the tone is the only choice.
 *
 * The tints are the status token pairs of §3 of `docs/aurora.md`: a surface for
 * the fill and its text colour on top, measured together. `info` is the brand
 * tint, for a note that is neither a warning nor an error.
 */
const TONE = {
  info: 'border-brand/25 bg-brand/5 text-foreground',
  warn: 'border-warning/40 bg-warning-surface text-warning',
  error: 'border-error/40 bg-error-surface text-error-strong',
} as const;

export function Notice({
  tone,
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { tone: keyof typeof TONE }) {
  return (
    <div {...props} className={cn('rounded-lg border px-4 py-3 text-sm', TONE[tone], className)}>
      {children}
    </div>
  );
}
