import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { Pencil, SlidersHorizontal } from 'lucide-react';
import { auth } from '@/lib/auth';
import { requirePageAccess } from '@/lib/divisions/start-page-state';
import { pageAccessFor } from '@/lib/divisions/page-access-state';
import { personHref } from '@/lib/divisions/page-access';
import { PersonName } from '@/components/ui/person-name';
import { db } from '@/lib/db';
import { Button } from '@/components/ui/button';
import { DeleteDepartmentButton } from '@/components/department/delete-button';
import { RowLinkCell } from '@/components/ui/row-link-cell';
import { rankAndDegree } from '@/lib/labels';
import { getEditorEntityPermissions } from '@/lib/queries/get-editor-permissions';
import { getActiveTemplate } from '@/lib/queries/get-active-template';
import { getDepartmentKnpp } from '@/lib/queries/get-department-knpp';
import { scopeOf } from '@/lib/queries/scope';
import { ON_ROSTER } from '@/lib/queries/roster';
import { KnppSummary } from '@/components/kharakterystyka/knpp-summary';
import { UK } from '@/lib/plural';
import { Badge } from '@/components/ui/badge';
import { Card, CardTitle } from '@/components/ui/card';
import { PageTitle } from '@/components/ui/page-title';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';

function fullName(p: { lastName: string; firstName: string; patronymic: string }) {
  return `${p.lastName} ${p.firstName} ${p.patronymic}`;
}

export default async function DepartmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect('/login');

  const role = session.user.role;

  if (role === 'USER') redirect('/profile');
  // Only where this person's division opens it (owner, 2026-11-25)
  await requirePageAccess(session.user, 'departments');
  // Names and the факультет link only where this viewer may open them
  const access = await pageAccessFor(session.user);

  const department = await db.department.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      faculty: { select: { id: true, name: true } },
      head: { select: { id: true, lastName: true, firstName: true, patronymic: true } },
      scienceDeputy: {
        select: { id: true, lastName: true, firstName: true, patronymic: true },
      },
      primaryStaff: {
        // Archived people — someone on декретна відпустка — are off the roster
        // and out of every other list in the app. This page never filtered
        // them, so they showed here and in «N основних · M сумісників»
        // (2026-08-24). `ON_ROSTER` also keeps the seeded service account out.
        where: ON_ROSTER,
        select: {
          id: true,
          lastName: true,
          firstName: true,
          patronymic: true,
          academicRank: true,
          scientificDegree: true,
        },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      },
      partTimeStaff: {
        where: { staff: ON_ROSTER },
        select: {
          staff: {
            select: {
              id: true,
              lastName: true,
              firstName: true,
              patronymic: true,
              academicRank: true,
              scientificDegree: true,
            },
          },
        },
      },
    },
  });

  if (!department) notFound();

  const isAdmin = role === 'ADMIN';
  let canEdit = isAdmin;
  let canDelete = isAdmin;

  if (!isAdmin && role === 'EDITOR') {
    const perms = await getEditorEntityPermissions(session.user.staffId ?? '', 'DEPARTMENT');
    canEdit = perms.canUpdate;
    canDelete = perms.canDelete;
  }

  // Кнпп needs five years of activities for everyone here, so it is only
  // computed once the page is known to render — after the notFound above.
  const template = await getActiveTemplate();
  const knpp = template ? await getDepartmentKnpp(id, template.year) : null;

  // Same rule the grid itself enforces: ADMIN, or this кафедра's own head /
  // its dean. An EDITOR may read the кафедра but never decide its pay.
  const canDistribute = isAdmin || (await scopeOf(session.user.staffId)).includes(id);

  const primaryIds = new Set(department.primaryStaff.map((s) => s.id));
  const allStaff = [
    ...department.primaryStaff.map((s) => ({ ...s, type: 'primary' as const })),
    ...department.partTimeStaff
      .filter((pt) => !primaryIds.has(pt.staff.id))
      .map((pt) => ({ ...pt.staff, type: 'parttime' as const })),
  ];

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[{ label: 'Кафедри', href: '/departments' }, { label: department.name }]}
      />

      <div className="flex items-start justify-between">
        <div>
          <PageTitle>{department.name}</PageTitle>
          <p className="mt-0.5 text-sm text-foreground-soft">
            {UK.primary(department.primaryStaff.length)} ·{' '}
            {UK.partTimer(department.partTimeStaff.length)}
          </p>
        </div>
        {(canEdit || canDelete) && (
          <div className="flex items-start gap-2">
            {canEdit && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/departments/${id}/edit`}>
                  <Pencil className="size-4" />
                </Link>
              </Button>
            )}
            {canDelete && (
              <DeleteDepartmentButton departmentId={id} departmentName={department.name} />
            )}
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardTitle className="mb-2">Факультет</CardTitle>
          {access.faculties ? (
            <Link
              href={`/faculties/${department.faculty.id}`}
              className="text-sm font-medium hover:underline"
            >
              {department.faculty.name}
            </Link>
          ) : (
            <p className="text-sm font-medium">{department.faculty.name}</p>
          )}
        </Card>

        <Card>
          <CardTitle className="mb-2">Завідувач</CardTitle>
          {department.head ? (
            <PersonName
              href={personHref(access, department.head.id)}
              name={fullName(department.head)}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Не призначено</p>
          )}
        </Card>

        {/* Fills Рейтинг кафедри beside the завідувач (2026-10-21) */}
        <Card>
          <CardTitle className="mb-2">Заступник з наукової роботи</CardTitle>
          {department.scienceDeputy ? (
            <PersonName
              href={personHref(access, department.scienceDeputy.id)}
              name={fullName(department.scienceDeputy)}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Не призначено</p>
          )}
        </Card>
      </div>

      {/* Кнпп and the pool's own minimum — the two ставка inputs this кафедра
          contributes. Only where a rating year exists to measure them over. */}
      {knpp && template && (
        <div className="space-y-3">
          <KnppSummary data={knpp} year={template.year} />
          {/* The кафедра's page is where somebody looks for its distribution,
              so the way in lives here rather than only on /admin/stakes. */}
          {canDistribute && (
            <Button asChild variant="outline">
              <Link href={`/stakes/${id}`}>
                <SlidersHorizontal className="size-4" />
                Розподіл ставок на {template.year} рік
              </Link>
            </Button>
          )}
        </div>
      )}

      {allStaff.length > 0 && (
        <Table
          title="Штат кафедри"
          // One table under other content: the page scrolls, so the table does
          // not cap its own height and open a second scrollbar inside it.
          containerClassName="max-h-none"
          columns={[null, '20rem', '9rem']}
          minWidth="44rem"
          head={
            <TableRow>
              <TableHead>ПІБ</TableHead>
              <TableHead>Звання / ступінь</TableHead>
              <TableHead>Тип</TableHead>
            </TableRow>
          }
        >
          <TableBody>
            {allStaff.map((member) => (
              <TableRow key={member.id} hoverable>
                <RowLinkCell href={personHref(access, member.id)}>{fullName(member)}</RowLinkCell>
                <TableCell muted>{rankAndDegree(member)}</TableCell>
                <TableCell>
                  {/* Amber for a сумісник: the row on this кафедра that needs a
                      second look — their ставка comes out of two pools and they
                      raise this кафедра's own minimum. */}
                  <Badge tone={member.type === 'primary' ? 'brand' : 'warn'}>
                    {member.type === 'primary' ? 'Основний' : 'Сумісник'}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
