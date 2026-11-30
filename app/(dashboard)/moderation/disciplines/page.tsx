import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { canModerateRating } from '@/lib/rating/moderation';
import { getActiveTemplate } from '@/lib/queries/get-active-template';
import { listDisciplineStandings } from '@/lib/rating/rating-gate';
import { progressText } from '@/lib/disciplines/assigned';
import { EmptyState } from '@/components/aurora/ui/card';
import { DisciplineNamesDialog } from '@/components/rating/discipline-names-dialog';
import { CountEntryDialog } from '@/components/rating/count-entry-dialog';
import { DisciplineSetupDialog, type SetupItem } from '@/components/rating/discipline-setup-dialog';
import { DisciplinePersonAdd } from '@/components/rating/discipline-person-add';

const fullName = (p: { lastName: string; firstName: string; patronymic: string | null }) =>
  `${p.lastName} ${p.firstName} ${p.patronymic ?? ''}`.trim();

/**
 * «Дисципліни 5.1» (owner, 2026-11-19): who has not answered 5.1 for every
 * discipline the departments assigned them. The year counts 0 for exactly these
 * people when it closes, so ННВ and ADMIN read this BEFORE pressing close — a
 * wrong «не лектор» is judged here, by a person, not by the system.
 *
 * Filters are plain links. The one thing that changes a record is «Зарахувати запис»
 * (owner, 2026-11-24): where a person's own entry is right but named otherwise than
 * the departments' list, a moderator counts it for the missing discipline.
 *
 * ADMIN also edits a person's list and marks them «не лектор» for the year here
 * (owner, 2026-11-30: «so to not redeploy every time») — «Налаштувати» on a row,
 * «Додати» for somebody not on the page yet.
 */
type Filter = 'all' | 'missing' | 'notLecturer' | 'exempt';

/**
 * A column of discipline names. A long list sits behind one button that opens a
 * popup (owner, 2026-11-23: one row listed eighteen) — the same dialog the
 * person's own checklist uses.
 */
function Names({ names, person, title }: { names: string[]; person: string; title: string }) {
  if (names.length === 0) return <span className="text-muted-foreground">—</span>;
  if (names.length <= 3) {
    return (
      <ul className="list-inside list-disc space-y-0.5">
        {names.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    );
  }
  return <DisciplineNamesDialog person={person} title={title} names={names} />;
}

export default async function DisciplinesPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string }>;
}) {
  const session = await auth();
  if (!session) redirect('/login');
  if (!(await canModerateRating(session.user))) redirect('/');

  // Counting a discipline with NO entry behind it is ADMIN's alone (owner, 2026-11-24)
  const isAdmin = session.user.role === 'ADMIN';
  const { show } = await searchParams;
  const filter: Filter =
    show === 'missing' || show === 'notLecturer' || show === 'exempt' ? show : 'all';

  const template = await getActiveTemplate();
  if (!template) {
    return <EmptyState>Рейтинговий рік ще не налаштовано.</EmptyState>;
  }

  const standings = await listDisciplineStandings(db, template.year);
  const people = await db.staff.findMany({
    where: { id: { in: standings.map((s) => s.staffId) } },
    select: {
      id: true,
      lastName: true,
      firstName: true,
      patronymic: true,
      department: { select: { name: true } },
    },
  });
  const byId = new Map(people.map((p) => [p.id, p]));

  // ADMIN's editor needs the stored rows (renamed in place, by id) and everybody
  // who could be added
  const listRows = isAdmin
    ? await db.assignedDiscipline.findMany({
        where: { year: template.year, staffId: { in: standings.map((s) => s.staffId) } },
        select: { id: true, staffId: true, name: true },
        orderBy: { name: 'asc' },
      })
    : [];
  const listOf = new Map<string, SetupItem[]>();
  for (const r of listRows) {
    const list = listOf.get(r.staffId) ?? [];
    list.push({ id: r.id, name: r.name });
    listOf.set(r.staffId, list);
  }
  const candidates = isAdmin
    ? (
        await db.staff.findMany({
          where: {
            archivedAt: null,
            isNpp: true,
            isExternalPartTimer: false,
            id: { notIn: standings.map((s) => s.staffId) },
          },
          select: {
            id: true,
            lastName: true,
            firstName: true,
            patronymic: true,
            department: { select: { name: true } },
          },
          orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        })
      ).map((p) => ({
        id: p.id,
        name: fullName(p),
        department: p.department?.name.replace(/^Кафедра\s+/i, '') ?? null,
      }))
    : [];

  // A «не лектор» owes nothing, so nothing of theirs is «missing»
  const owed = (r: { missing: string[]; nonLecturer: boolean }) =>
    r.nonLecturer ? 0 : r.missing.length;
  const rows = standings
    .map((s) => ({ ...s, person: byId.get(s.staffId) }))
    .filter((r) => r.person)
    .sort(
      (a, b) => owed(b) - owed(a) || a.person!.lastName.localeCompare(b.person!.lastName, 'uk')
    );

  const incomplete = rows.filter((r) => owed(r) > 0);
  const flagged = rows.filter((r) => r.notLecturer.length > 0);
  const exempt = rows.filter((r) => r.nonLecturer);
  const shown =
    filter === 'missing'
      ? incomplete
      : filter === 'notLecturer'
        ? flagged
        : filter === 'exempt'
          ? exempt
          : rows;

  const tab = (value: Filter, label: string, count: number) => (
    <Link
      key={value}
      href={value === 'all' ? '/moderation/disciplines' : `/moderation/disciplines?show=${value}`}
      aria-current={filter === value ? 'page' : undefined}
      className={`rounded-md border px-3 py-1.5 text-sm ${
        filter === value ? 'border-brand bg-brand/10 text-brand-strong' : 'hover:bg-muted'
      }`}
    >
      {label} · {count}
    </Link>
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Дисципліни пункту 5.1</h1>
        <p className="mt-0.5 max-w-3xl text-sm text-foreground-soft">
          Рейтинговий рік {template.year}. Кожен НПП із призначеними дисциплінами має подати запис
          за кожною. Хто не встиг до закриття року — отримає 0 балів. «Не лектор» на призначеній
          дисципліні варто перевірити вручну.
          {isAdmin &&
            ' Тут можна змінити список людини або позначити її «не лектором» на цей рік — тоді 5.1 від неї не вимагається.'}
        </p>
      </div>

      {isAdmin && <DisciplinePersonAdd candidates={candidates} year={template.year} />}

      <div className="flex flex-wrap gap-2">
        {tab('all', 'Усі з дисциплінами', rows.length)}
        {tab('missing', 'Не вистачає записів', incomplete.length)}
        {tab('notLecturer', 'Є «не лектор»', flagged.length)}
        {tab('exempt', 'Не лектори (без 5.1)', exempt.length)}
      </div>

      {shown.length === 0 ? (
        <EmptyState>
          {rows.length === 0
            ? 'Дисципліни ще не завантажено (pnpm db:import-disciplines).'
            : 'У цьому списку нікого немає.'}
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2 font-medium">НПП</th>
                <th className="px-4 py-2 font-medium">Кафедра</th>
                <th className="px-4 py-2 font-medium">Заповнено</th>
                <th className="px-4 py-2 font-medium">Немає запису</th>
                <th className="px-4 py-2 font-medium">Не лектор</th>
                {isAdmin && <th className="px-4 py-2 font-medium" />}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.staffId} className="border-b align-top last:border-0">
                  <td className="px-4 py-2">
                    <Link
                      href={`/staff/${r.staffId}/rating`}
                      className="text-brand hover:underline"
                    >
                      {r.person!.lastName} {r.person!.firstName} {r.person!.patronymic}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-foreground-soft">
                    {r.person!.department?.name.replace(/^Кафедра\s+/i, '') ?? '—'}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    {r.nonLecturer ? (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground-soft">
                        Не лектор · 5.1 не вимагається
                      </span>
                    ) : (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          r.missing.length > 0
                            ? 'bg-warning-surface text-warning'
                            : 'bg-success-surface text-success'
                        }`}
                      >
                        {progressText(r.done, r.assigned)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2">
                    <Names names={r.missing} person={fullName(r.person!)} title="Немає запису" />
                    {r.accepted.length > 0 && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Зараховано без запису: {r.accepted.length}
                      </p>
                    )}
                    {(isAdmin
                      ? r.missing.length > 0 || r.accepted.length > 0
                      : r.missing.length > 0 && r.unmatched.length > 0) && (
                      <CountEntryDialog
                        staffId={r.staffId}
                        person={fullName(r.person!)}
                        missing={r.missing}
                        unmatched={r.unmatched}
                        accepted={r.accepted}
                        canAcceptWithoutEntry={isAdmin}
                      />
                    )}
                  </td>
                  <td className="px-4 py-2">
                    <Names
                      names={r.notLecturer}
                      person={fullName(r.person!)}
                      title="Відмічено «не лектор»"
                    />
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-2 text-right">
                      <DisciplineSetupDialog
                        staffId={r.staffId}
                        person={fullName(r.person!)}
                        year={template.year}
                        nonLecturer={r.nonLecturer}
                        items={listOf.get(r.staffId) ?? []}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
