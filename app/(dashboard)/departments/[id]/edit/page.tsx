import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { ON_ROSTER } from '@/lib/queries/roster';
import { getSpecialityOwnerNames } from '@/lib/queries/get-speciality-departments';
import { DepartmentForm } from '@/components/department/department-form';
import { updateDepartment } from '@/app/(dashboard)/departments/actions';
import { PageTitle } from '@/components/ui/page-title';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';

export default async function EditDepartmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect('/login');

  const role = session.user.role;

  if (role === 'USER') redirect('/profile');

  const isAdmin = role === 'ADMIN';

  if (!isAdmin) {
    if (role !== 'EDITOR') redirect('/departments');

    const editorStaff = await db.staff.findUnique({
      where: { id: session.user.staffId ?? '' },
      select: { divisionId: true },
    });
    if (editorStaff?.divisionId) {
      const perm = await db.divisionEntityPermission.findFirst({
        where: {
          divisionId: editorStaff.divisionId,
          entity: 'DEPARTMENT',
          action: 'UPDATE',
        },
      });
      if (!perm) redirect('/departments');
    } else {
      redirect('/departments');
    }
  }

  const [department, faculties, takenDeanRows, takenHeadRows, allStaff] = await Promise.all([
    db.department.findUnique({
      where: { id },
      select: { id: true, name: true, facultyId: true, headId: true, scienceDeputyId: true },
    }),
    db.faculty.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    db.faculty.findMany({ select: { deanId: true }, where: { deanId: { not: null } } }),
    db.department.findMany({
      select: { headId: true },
      where: { headId: { not: null }, id: { not: id } },
    }),
    db.staff.findMany({
      // Nobody archived can be picked as a head or a dean — they are off the
      // roster, and an archived person cannot even sign in. Nor can a
      // non-НПП: завідувач is an НПП's post.
      where: { ...ON_ROSTER, isNpp: true },
      select: { id: true, lastName: true, firstName: true, patronymic: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    }),
  ]);
  const takenIds = new Set([
    ...takenDeanRows.map((r) => r.deanId as string),
    ...takenHeadRows.map((r) => r.headId as string),
  ]);
  // keep the current head available even if they're a dean elsewhere
  if (department?.headId) takenIds.delete(department.headId);
  const staff = allStaff.filter((s) => !takenIds.has(s.id));

  const owners = await getSpecialityOwnerNames();
  const knownNames = [...new Set([...owners.values()].flat())];

  if (!department) notFound();

  return (
    <div className="max-w-lg space-y-6">
      <Breadcrumbs
        items={[
          { label: 'Кафедри', href: '/departments' },
          { label: department.name, href: `/departments/${id}` },
          { label: 'Редагування' },
        ]}
      />

      <PageTitle>Редагувати: {department.name}</PageTitle>

      <DepartmentForm
        faculties={faculties}
        staff={staff}
        deputyStaff={allStaff}
        knownNames={knownNames}
        defaultValues={{
          name: department.name,
          facultyId: department.facultyId,
          headId: department.headId,
          scienceDeputyId: department.scienceDeputyId,
        }}
        action={updateDepartment.bind(null, id)}
        submitLabel="Зберегти"
      />
    </div>
  );
}
