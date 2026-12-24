/**
 * The current page's address with some query values replaced — what every
 * filter bar does when a control changes.
 *
 * Twelve filters wrote this loop themselves. Two things in it are decisions,
 * not plumbing, and the copies did not all make them:
 *
 * - **An empty value removes the key** rather than writing `?q=`, so a cleared
 *   filter leaves the same address as one never set.
 * - **A filter change goes back to page one** unless the change IS the page.
 *   Page 7 of a result set that no longer has seven pages is an empty table,
 *   which reads as «nothing matched». Pass `keepPage` for a control that does
 *   not narrow the list, such as a year switch on a page with no pager.
 *
 * Returns the bare `pathname` when nothing is left, never `pathname?`.
 */
export function withParams(
  pathname: string,
  current: URLSearchParams | string | null | undefined,
  overrides: Record<string, string | null | undefined>,
  { keepPage = false }: { keepPage?: boolean } = {}
): string {
  const sp = new URLSearchParams(current?.toString() ?? '');
  for (const [key, value] of Object.entries(overrides)) {
    if (value) sp.set(key, value);
    else sp.delete(key);
  }
  if (!keepPage && !('page' in overrides)) sp.delete('page');
  const qs = sp.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
