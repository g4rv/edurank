import { redirect } from 'next/navigation';
import Link from 'next/link';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { RatingYearActions } from '@/components/admin/rating-year-actions';
import { RatingPartLocks, type LockPart } from '@/components/admin/rating-part-locks';
import { RATING_YEAR_STATUS_LABELS } from '@/lib/rating/labels';
import { cn } from '@/lib/utils';
import { KYIV } from '@/lib/kyiv-time';

export default async function RatingAdminPage() {
  const session = await auth();
  if (!session) redirect('/login');
  if (session.user.role !== 'ADMIN') redirect('/');

  const templates = await db.ratingTemplate.findMany({
    select: {
      id: true,
      year: true,
      name: true,
      status: true,
      isActive: true,
      closedAt: true,
      departmentRatingLockedAt: true,
      sections: {
        select: { number: true, title: true, lockedAt: true },
        orderBy: { number: 'asc' },
      },
      closedBy: { select: { lastName: true, firstName: true, patronymic: true } },
      _count: { select: { activityTypes: true } },
    },
    orderBy: { year: 'desc' },
  });

  const latestYear = templates[0]?.year;

  // Parts of the active open year that can close before it (owner, 2026-12-01)
  const current = templates.find((t) => t.isActive && t.status === 'OPEN');
  const day = (d: Date | null) => (d ? d.toLocaleDateString('uk-UA', KYIV) : null);
  const parts: LockPart[] = current
    ? [
        ...current.sections.map((s) => ({
          key: s.number,
          title: `Розділ ${s.number}. ${s.title}`,
          lockedOn: day(s.lockedAt),
        })),
        {
          key: 'department' as const,
          title: 'Рейтинг кафедри',
          lockedOn: day(current.departmentRatingLockedAt),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Рейтингові роки</h1>
        <p className="mt-0.5 text-sm text-foreground-soft">
          Шаблони показників за роками: клонування, редагування, закриття року
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left">
              <th className="px-4 py-3 font-medium text-muted-foreground">Рік</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Назва</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Показників</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Статус</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Закрито</th>
              <th className="px-4 py-3 text-right font-medium text-muted-foreground">Дії</th>
            </tr>
          </thead>
          <tbody>
            {templates.map((t) => (
              <tr key={t.id} className="border-b transition-colors last:border-0 hover:bg-muted/30">
                <td className="px-4 py-3 font-medium">
                  <Link
                    href={`/admin/rating/${t.year}`}
                    className="text-brand underline-offset-4 hover:underline"
                  >
                    {t.year}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <span className="flex items-center gap-2">
                    {t.name}
                    {t.isActive && (
                      <span className="inline-flex items-center rounded-full bg-brand/10 px-2 py-0.5 text-xs font-medium text-brand">
                        Активний
                      </span>
                    )}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted-foreground tabular-nums">
                  {t._count.activityTypes}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                      t.status === 'OPEN'
                        ? 'bg-success-surface text-success'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    {RATING_YEAR_STATUS_LABELS[t.status]}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted-foreground">
                  {t.closedAt
                    ? `${t.closedAt.toLocaleDateString('uk-UA', KYIV)}${
                        t.closedBy
                          ? ` — ${t.closedBy.lastName} ${t.closedBy.firstName.charAt(0)}.`
                          : ''
                      }`
                    : '—'}
                </td>
                <td className="px-4 py-3">
                  <RatingYearActions
                    year={t.year}
                    status={t.status}
                    isActive={t.isActive}
                    isLatest={t.year === latestYear}
                  />
                </td>
              </tr>
            ))}
            {templates.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                  Ще немає жодного рейтингового року
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {current && <RatingPartLocks year={current.year} parts={parts} />}
    </div>
  );
}
