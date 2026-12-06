import { db } from '@/lib/db';
import { ON_ROSTER } from '@/lib/queries/roster';
import { fullStaffName } from '@/lib/staff-name';
import { auditPublication, type AuditResult } from '@/lib/rating/publication-year-audit';

/**
 * Every counted Розділ 3 entry of a year that carries a bibliographic description,
 * with the year-audit verdict beside it (owner, 2026-12-03). One read for the
 * decline script and `/admin/publication-check`, so they never disagree.
 *
 * «Carries a bibliography» is read from the data, not from a list of codes: an
 * indicator an admin builds with a `bibliography` text box is covered too.
 */

export interface PublicationRow extends AuditResult {
  activityId: string;
  staffId: string;
  staffName: string;
  department: string;
  faculty: string;
  itemNumber: string;
  indicator: string;
  bibliography: string;
  link: string;
  doi: string;
  publishedOn: string | null;
  score: number;
  createdAt: Date;
  /** An administrator already looked and accepted it («Перевірено») — never declined */
  verified: boolean;
  /** Discarded («Відхилено»): only with `withRemoved`, for a report of what was declined */
  removed: boolean;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** `withRemoved` also returns the discarded entries (`removed: true`) — for a report, never for a decision */
export async function listPublicationAudit(
  ratingYear: number,
  { withRemoved = false }: { withRemoved?: boolean } = {}
): Promise<PublicationRow[]> {
  const rows = await db.activity.findMany({
    where: {
      year: ratingYear,
      status: withRemoved ? { in: ['APPROVED', 'REMOVED'] } : 'APPROVED',
      submittedByRole: 'NPP',
      evidence: { path: ['bibliography'], string_contains: '' },
      // Розділ 3 only (owner, 2026-12-05: «main section is 3»)
      activityType: { section: { number: 3 } },
      staff: { ...ON_ROSTER },
    },
    select: {
      id: true,
      staffId: true,
      evidence: true,
      score: true,
      createdAt: true,
      verifiedAt: true,
      status: true,
      staff: {
        select: {
          lastName: true,
          firstName: true,
          patronymic: true,
          department: { select: { name: true, faculty: { select: { name: true } } } },
          // Somebody with no main кафедра stands on the one they are a сумісник on
          partTimeDepartments: {
            select: { department: { select: { name: true, faculty: { select: { name: true } } } } },
            take: 1,
          },
        },
      },
      activityType: { select: { itemNumber: true, label: true } },
    },
    orderBy: [{ activityType: { itemNumber: 'asc' } }, { createdAt: 'asc' }],
  });

  const out: PublicationRow[] = [];
  for (const r of rows) {
    const ev = (r.evidence ?? {}) as Record<string, unknown>;
    const bibliography = text(ev.bibliography);
    if (!bibliography) continue;
    const publishedOn = text(ev.publishedOn) || null;
    const place = r.staff.department ?? r.staff.partTimeDepartments[0]?.department ?? null;
    out.push({
      ...auditPublication({ bibliography, publishedOn, ratingYear }),
      activityId: r.id,
      staffId: r.staffId,
      staffName: fullStaffName(r.staff),
      department: place?.name ?? '—',
      faculty: place?.faculty.name ?? '—',
      itemNumber: r.activityType.itemNumber,
      indicator: r.activityType.label,
      bibliography,
      link: text(ev.link),
      doi: text(ev.doi),
      publishedOn,
      score: r.score,
      createdAt: r.createdAt,
      verified: r.verifiedAt !== null,
      removed: r.status === 'REMOVED',
    });
  }
  return out;
}
