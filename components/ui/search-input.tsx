import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * A text box with the search glass inside it, on the left.
 *
 * Ten filter bars drew this by hand, and the copies had drifted: the glass at
 * `left-2.5` or `left-3`, grey or soft, the text indented by `pl-8` or `pl-9`.
 * The icon and the indent are one decision and live here; the width is the
 * caller's, because every bar sizes its search differently — so `className`
 * goes on the wrapper, not on the input.
 *
 * Every other prop reaches the `Input`, `ref` included.
 */
export function SearchInput({ className, ref, ...props }: React.ComponentProps<typeof Input>) {
  return (
    <div className={cn('relative', className)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input ref={ref} {...props} className="pl-9" />
    </div>
  );
}
