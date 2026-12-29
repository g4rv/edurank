import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { Pencil } from 'lucide-react';
import { auth } from '@/lib/auth';
import { requirePageAccess } from '@/lib/divisions/start-page-state';
import { pageAccessFor } from '@/lib/divisions/page-access-state';
import { personHref } from '@/lib/divisions/page-access';
import { PersonName } from '@/components/ui/person-name';
import { db } from '@/lib/db';
import { ON_ROSTER } from '@/lib/queries/roster';
import { Button } from '@/components/ui/button';
import { RowLinkCell } from '@/components/ui/row-link-cell';
import { DeleteFacultyButton } from '@/components/faculty/delete-button';
import { rankAndDegree } from '@/lib/labels';
import { getEditorEntityPermissions } from '@/lib/queries/get-editor-permissions';
import { UK } from '@/lib/plural';
import { Card, CardTitle } from '@/components/ui/card';
import { PageTitle } from '@/components/ui/page-title';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';

function fullName(p: { lastName: string; firstName: string; patronymic: string }) {
  return `${p.lastName} ${p.firstName} ${p.patronymic}`;
}

export default async function FacultyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect('/login');

  const role = session.user.role;

  if (role === 'USER') redirect('/profile');
  // Only where this person's division opens it (owner, 2026-11-25)
  await requirePageAccess(session.user, 'faculties');
  // Names and кафедра links only where this viewer may open them
  const access = await pageAccessFor(session.user);

  const faculty = await db.faculty.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      dean: { select: { id: true, lastName: true, firstName: true, patronymic: true } },
      departments: {
        select: {
          id: true,
          name: true,
          // Both counts filtered: the unfiltered one included archived people
          // and the seeded service account. Сумісники are counted because this
          // кафедра also pays them a ставка (2026-08-24).
          _count: {
            select: {
              primaryStaff: { where: ON_ROSTER },
              partTimeStaff: { where: { staff: ON_ROSTER } },
            },
          },
        },
        orderBy: { name: 'asc' },
      },
    },
  });

  if (!faculty) notFound();

  const staffList = await db.staff.findMany({
    where: { ...ON_ROSTER, department: { facultyId: id }, isNpp: true },
    select: {
      id: true,
      lastName: true,
      firstName: true,
      patronymic: true,
      academicRank: true,
      scientificDegree: true,
      department: { select: { name: true } },
    },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });

  const isAdmin = role === 'ADMIN';
  let canEdit = isAdmin;
  let canDelete = isAdmin;

  if (!isAdmin && role === 'EDITOR') {
    const perms = await getEditorEntityPermissions(session.user.staffId ?? '', 'FACULTY');
    canEdit = perms.canUpdate;
    canDelete = perms.canDelete;
  }

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: 'Факультети', href: '/faculties' }, { label: faculty.name }]} />

      <div className="flex items-start justify-between">
        <div>
          <PageTitle>{faculty.name}</PageTitle>
          <p className="mt-0.5 text-sm text-foreground-soft">
            {staffList.length} НПП · {UK.department(faculty.departments.length)}
          </p>
        </div>
        {(canEdit || canDelete) && (
          <div className="flex items-start gap-2">
            {canEdit && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/faculties/${id}/edit`}>
                  <Pencil className="size-4" />
                </Link>
              </Button>
            )}
            {canDelete && <DeleteFacultyButton facultyId={id} facultyName={faculty.name} />}
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardTitle className="mb-2">Декан</CardTitle>
          {faculty.dean ? (
            <PersonName href={personHref(access, faculty.dean.id)} name={fullName(faculty.dean)} />
          ) : (
            <p className="text-sm text-muted-foreground">Не призначено</p>
          )}
        </Card>

        <Card>
          <CardTitle className="mb-3">Кафедри ({faculty.departments.length})</CardTitle>
          {faculty.departments.length === 0 ? (
            <p className="text-sm text-muted-foreground">Кафедр немає</p>
          ) : (
            <ul className="space-y-2">
              {faculty.departments.map((dept) => (
                <li key={dept.id} className="flex items-center justify-between">
                  {access.departments ? (
                    <Link href={`/departments/${dept.id}`} className="text-sm hover:underline">
                      {dept.name}
                    </Link>
                  ) : (
                    <span className="text-sm">{dept.name}</span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {dept._count.primaryStaff + dept._count.partTimeStaff} НПП
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {staffList.length > 0 && (
        <Table
          title="НПП факультету"
          // One table under other content: the page scrolls, so the table does
          // not cap its own height and open a second scrollbar inside it.
          containerClassName="max-h-none"
          columns={[null, '20rem', '20rem']}
          minWidth="54rem"
          head={
            <TableRow>
              <TableHead>ПІБ</TableHead>
              <TableHead>Кафедра</TableHead>
              <TableHead>Звання / ступінь</TableHead>
            </TableRow>
          }
        >
          <TableBody>
            {staffList.map((member) => (
              <TableRow key={member.id} hoverable>
                <RowLinkCell href={personHref(access, member.id)}>{fullName(member)}</RowLinkCell>
                <TableCell muted>{member.department?.name ?? '—'}</TableCell>
                <TableCell muted>{rankAndDegree(member)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
