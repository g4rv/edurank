import { db } from '@/lib/db';
import { ON_ROSTER, onDepartment } from './roster';
import { RATED } from '@/lib/staff/external-part-timer';
import { evidenceFieldsSpecSchema } from '@/validations/activity-type-spec';
import {
  derivationCodes,
  readDerivation,
  type DerivationCoverage,
} from '@/lib/department-rating/derivation';
import {
  authorCount,
  entryKeys,
  groupWorks,
  TYPED_AUTHOR,
  matchesWhen,
  needsCheckCount,
  type GroupedWork,
  workKeyOf,
  type WorkEntry,
} from '@/lib/department-rating/group-works';
import type { EvidenceField } from '@/lib/rating/evidence-fields';

/** A work in a line: found in the ratings, or typed in by the head (`correctionId`) */
export type DerivedWork = GroupedWork & {
  /** Set for a work typed in by hand — the row to delete; null for a found one */
  correctionId: string | null;
  /** What taking a found work out of the report stores */
  hideKey: string;
};

/** A found work the head took out of this report, shown so it can be put back */
export interface HiddenWork {
  id: string;
  title: string;
  reason: string | null;
}

export interface DerivedLine {
  coverage: DerivationCoverage;
  /** Works, not entries — co-authors' copies of one work count once */
  count: number;
  /** Works joined by similar (not identical) text — a person should look */
  needsCheck: number;
  /** Different people behind the line's works */
  authorCount: number;
  works: DerivedWork[];
  hidden: HiddenWork[];
}

export interface DepartmentDerived {
  /** By `DepartmentIndicator.id`, only the lines that have a derivation */
  lines: Record<string, DerivedLine>;
  /** The кафедра's штатні НПП the numbers come from */
  staffCount: number;
  /** Of them, how many entered at least one achievement of their own this year */
  enteredCount: number;
  /** Everybody on the кафедра, сумісники too — whom a work can be credited to by hand */
  people: { id: string; name: string }[];
}

/**
 * What a кафедра's staff entered in their personal ratings, as the report's
 * lines count it (owner, 2026-11-16). NEVER stored: computed on every read,
 * like `Кнпп`, because it moves whenever somebody saves an achievement. The
 * report stores only what the head accepts or types.
 *
 * Whose work: «ЛИШЕ по ШТАТНИМ працівникам» — the people whose PRIMARY кафедра
 * this is, on the roster, in the rating system. A сумісник counts for no кафедра
 * here, and an external part-timer has no rating — with ONE exception (owner,
 * 2026-12-02): a сумісник who is the декан of this кафедра's факультет counts.
 *
 * Which entries: the year's, APPROVED, of an active indicator — the rows that
 * count in the rating. A discarded entry counts for nothing here either.
 *
 * The reader's access is the caller's (`reportAccessFor`).
 */
export async function getDepartmentDerived(
  departmentId: string,
  year: number
): Promise<DepartmentDerived> {
  const indicators = await db.departmentIndicator.findMany({
    where: { year, isActive: true, kind: 'COUNT' },
    select: { id: true, derivation: true },
  });
  const mapped = indicators
    .map((row) => ({ id: row.id, derivation: readDerivation(row.derivation) }))
    .filter(
      (row): row is { id: string; derivation: NonNullable<typeof row.derivation> } =>
        row.derivation !== null
    );

  const staff = await db.staff.findMany({
    where: {
      ...ON_ROSTER,
      ...RATED,
      OR: [
        { departmentId },
        // a сумісник here who is the декан of this кафедра's факультет
        {
          AND: [onDepartment(departmentId)],
          deanOfFaculty: { departments: { some: { id: departmentId } } },
        },
      ],
    },
    select: { id: true, lastName: true, firstName: true, patronymic: true },
  });
  const staffIds = staff.map((s) => s.id);
  const names = new Map(staff.map((s) => [s.id, `${s.lastName} ${s.firstName} ${s.patronymic}`]));

  const [corrections, attached] = await Promise.all([
    db.departmentReportWork.findMany({
      where: { departmentId, year },
      orderBy: { createdAt: 'asc' },
    }),
    db.staff.findMany({
      where: { ...ON_ROSTER, ...RATED, ...onDepartment(departmentId) },
      select: { id: true, lastName: true, firstName: true, patronymic: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    }),
  ]);
  const people = attached.map((s) => ({
    id: s.id,
    name: `${s.lastName} ${s.firstName} ${s.patronymic}`.trim(),
  }));
  const personName = new Map(people.map((p) => [p.id, p.name]));

  const codes = derivationCodes(mapped.map((m) => m.derivation));
  const counted = { year, status: 'APPROVED' as const, staffId: { in: staffIds } };

  const [activities, entered] =
    staffIds.length === 0
      ? [[], []]
      : await Promise.all([
          codes.length === 0
            ? []
            : db.activity.findMany({
                where: {
                  ...counted,
                  activityType: { isActive: true, code: { in: codes }, template: { year } },
                },
                select: {
                  staffId: true,
                  evidence: true,
                  activityType: { select: { code: true, evidenceFields: true } },
                },
                orderBy: { createdAt: 'asc' },
              }),
          // «внесли дані»: an achievement they entered THEMSELVES. Not 5.1 —
          // everybody must answer it — and not what a division or the profile
          // wrote for them, which nearly everybody has.
          db.activity.findMany({
            where: {
              ...counted,
              activityType: { isActive: true, inputSource: 'NPP_SUBMISSION', gatesRating: false },
            },
            select: { staffId: true },
            distinct: ['staffId'],
          }),
        ]);

  // A row's own field specs, read once per indicator
  const fieldsByCode = new Map<string, readonly EvidenceField[]>();
  const fieldsOf = (code: string, stored: unknown) => {
    if (!fieldsByCode.has(code)) {
      const parsed = evidenceFieldsSpecSchema.safeParse(stored);
      fieldsByCode.set(code, parsed.success ? (parsed.data as EvidenceField[]) : []);
    }
    return fieldsByCode.get(code)!;
  };

  const lines: Record<string, DerivedLine> = {};
  for (const { id, derivation } of mapped) {
    const entries: WorkEntry[] = [];
    for (const a of activities) {
      const evidence = (a.evidence ?? {}) as Record<string, unknown>;
      for (const source of derivation.from) {
        if (source.code !== a.activityType.code || !matchesWhen(source, evidence)) continue;
        const text = evidence[source.text];
        entries.push({
          staffId: a.staffId,
          staffName: names.get(a.staffId) ?? '—',
          keys: entryKeys(
            source,
            fieldsOf(a.activityType.code, a.activityType.evidenceFields),
            evidence
          ),
          text: typeof text === 'string' ? text : '',
        });
        break; // one entry is one work of this line, even if two sources match
      }
    }
    const mine = corrections.filter((c) => c.indicatorId === id);
    const hiddenKeys = new Set(
      mine.filter((c) => c.kind === 'HIDDEN' && c.workKey).map((c) => c.workKey as string)
    );
    const found = groupWorks(entries);
    const kept = found.filter((w) => !w.identities.some((key) => hiddenKeys.has(key)));
    const typed = mine
      .filter((c) => c.kind === 'ADDED')
      .map(
        (c): DerivedWork => ({
          title: c.description,
          authors: [
            ...c.authorIds.map((staffId) => ({
              staffId,
              name: personName.get(staffId) ?? '—',
            })),
            // somebody who left, typed by ADMIN: no record to link to
            ...c.otherAuthors.map((name) => ({ staffId: `${TYPED_AUTHOR}${name}`, name })),
          ],
          entryCount: 1,
          matchedBy: null,
          needsCheck: false,
          variants: [],
          identities: [],
          correctionId: c.id,
          hideKey: '',
        })
      );
    const works: DerivedWork[] = [
      ...kept.map((w) => ({ ...w, correctionId: null, hideKey: workKeyOf(w) })),
      ...typed,
    ];
    lines[id] = {
      coverage: derivation.coverage,
      count: works.length,
      needsCheck: needsCheckCount(works),
      authorCount: authorCount(works),
      works,
      hidden: mine
        .filter((c) => c.kind === 'HIDDEN')
        .map((c) => ({ id: c.id, title: c.description, reason: c.reason })),
    };
  }

  return { lines, staffCount: staffIds.length, enteredCount: entered.length, people };
}
