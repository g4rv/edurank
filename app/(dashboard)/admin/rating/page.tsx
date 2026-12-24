import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { RatingYearActions } from '@/components/admin/rating-year-actions';
import { RatingPartLocks, type LockPart } from '@/components/admin/rating-part-locks';
import { RATING_YEAR_STATUS_LABELS } from '@/lib/rating/labels';
import { KYIV } from '@/lib/kyiv-time';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/card';
import { PageTitle } from '@/components/ui/page-title';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table';
import { RowLinkCell } from '@/components/ui/row-link-cell';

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
        <PageTitle>Рейтингові роки</PageTitle>
        <p className="mt-0.5 text-sm text-foreground-soft">
          Шаблони показників за роками: клонування, редагування, закриття року
        </p>
      </div>

      {templates.length === 0 ? (
        <EmptyState>Ще немає жодного рейтингового року</EmptyState>
      ) : (
        <Table
          columns={['6rem', null, '9rem', '9rem', '13rem', '14rem']}
          minWidth="52rem"
          head={
            <TableRow>
              <TableHead>Рік</TableHead>
              <TableHead>Назва</TableHead>
              <TableHead numeric>Показників</TableHead>
              <TableHead>Статус</TableHead>
              <TableHead>Закрито</TableHead>
              <TableHead align="right">Дії</TableHead>
            </TableRow>
          }
        >
          <TableBody>
            {templates.map((t) => (
              <TableRow key={t.id} hoverable>
                <RowLinkCell href={`/admin/rating/${t.year}`}>{t.year}</RowLinkCell>
                <TableCell>
                  <span className="flex items-center gap-2">
                    {t.name}
                    {t.isActive && <Badge tone="brand">Активний</Badge>}
                  </span>
                </TableCell>
                <TableCell numeric muted>
                  {t._count.activityTypes}
                </TableCell>
                <TableCell>
                  <Badge tone={t.status === 'OPEN' ? 'ok' : 'muted'}>
                    {RATING_YEAR_STATUS_LABELS[t.status]}
                  </Badge>
                </TableCell>
                <TableCell muted>
                  {t.closedAt
                    ? `${t.closedAt.toLocaleDateString('uk-UA', KYIV)}${
                        t.closedBy
                          ? ` — ${t.closedBy.lastName} ${t.closedBy.firstName.charAt(0)}.`
                          : ''
                      }`
                    : '—'}
                </TableCell>
                <TableCell align="right">
                  <RatingYearActions
                    year={t.year}
                    status={t.status}
                    isActive={t.isActive}
                    isLatest={t.year === latestYear}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {current && <RatingPartLocks year={current.year} parts={parts} />}
    </div>
  );
}
