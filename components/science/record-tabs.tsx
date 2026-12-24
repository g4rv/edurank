import { LinkTabs } from '@/components/ui/link-tabs';

export type PlanTab = 'plan' | 'done';

/**
 * «Планування» / «Виконання» (D29; renamed by the owner 2026-09-24).
 *
 * Two lists rather than records nested under the intention they fulfil. The
 * nesting reads well for somebody who did exactly what they planned and badly
 * for the ordinary case — unplanned work is normal («plans two articles and
 * publishes one article and a monograph»), and that monograph has no parent to
 * sit under. The two tabs also match how the year is actually worked: planning
 * in September, recording months later.
 *
 * The tab lives in the URL, not in client state, so it survives a refresh and
 * the Back button and the server renders only the list being looked at. Drawn
 * exactly like `DepartmentSwitcher` below it — the active one takes `--brand`,
 * which §3 gives to the active tab.
 */
export function RecordTabs({
  active,
  departmentId,
  planCount,
  doneCount,
  doneLocked = false,
  basePath = '/science-plan',
}: {
  active: PlanTab;
  departmentId: string;
  planCount: number;
  doneCount: number;
  /** The plan is not submitted yet, so there is nothing to record against. */
  doneLocked?: boolean;
  /** Where the tabs point — the НПП's own page, or a record's
   *  `/staff/[id]/science` when ADMIN or ННВ reads it. */
  basePath?: string;
}) {
  const tabs: { key: PlanTab; label: string; count: number }[] = [
    { key: 'plan', label: 'Планування', count: planCount },
    { key: 'done', label: 'Виконання', count: doneCount },
  ];

  return (
    <LinkTabs
      tabs={tabs.map((tab) => ({
        // `?dept=` is carried, or a сумісник switching tabs would be thrown
        // back to their other кафедра.
        href: `${basePath}?dept=${departmentId}${tab.key === 'done' ? '&tab=done' : ''}`,
        label: tab.label,
        count: tab.count,
        active: tab.key === active,
        // Not a link at all while the plan is open, and it says why on hover.
        // A tab that looks live and refuses on arrival is worse than one that
        // plainly is not ready yet.
        disabled: tab.key === 'done' && doneLocked,
        title: tab.key === 'done' && doneLocked ? 'Спочатку збережіть план' : undefined,
      }))}
    />
  );
}
