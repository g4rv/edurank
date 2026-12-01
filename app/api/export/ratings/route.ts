import { RATED } from '@/lib/staff/external-part-timer';
import { expectedInRating } from '@/lib/staff/newcomer';
import JSZip from 'jszip';
import { blockedStaff, nonLecturerIds } from '@/lib/rating/rating-gate';
import { auth } from '@/lib/auth';
import { pageAccessFor } from '@/lib/divisions/page-access-state';
import { db } from '@/lib/db';
import { ON_ROSTER } from '@/lib/queries/roster';
import { canViewAcademicRecord } from '@/lib/queries/scope';
import { attachmentHeader } from '@/lib/export/file-names';
import type { RatingDivisionKey } from '@/lib/rating/activity-types';
import { evidenceFieldsSpecSchema } from '@/validations/activity-type-spec';
import {
  buildRatingWorkbook,
  ratingFileNames,
  type ExportActivityType,
  type ExportStaffData,
} from '@/lib/rating/export-workbook';
import { NPP_RATING_OPEN } from '@/lib/rating/npp-access';

// GET /api/export/ratings?year=2026[&staffId=…] — the official per-teacher form.
//
//   with staffId — one .xlsx, for anybody entitled to read that person's record
//   without      — a zip of every НПП, ADMIN/EDITOR only
//
// The proxy does not cover /api, so auth lives here.
export async function GET(request: Request) {
  const session = await auth();
  if (!session) return new Response('Unauthorized', { status: 401 });

  // Frozen for НПП while `NPP_RATING_OPEN` is false. Cut at the USER role, not
  // at `isNpp`: the only way a USER reaches this route is their own record —
  // the whole archive is already forbidden to them below — while an ADMIN or an
  // EDITOR is here doing management work through /staff/[id], which stays open.
  if (!NPP_RATING_OPEN && session.user.role === 'USER') {
    return new Response('Forbidden', { status: 403 });
  }

  const url = new URL(request.url);
  // Read the raw param before converting: Number(null) is 0, and 0 is an
  // integer, so a missing year would look up the template for year zero and
  // 404 instead of falling back to the active one.
  const rawYear = url.searchParams.get('year');
  const yearParam = rawYear === null ? NaN : Number(rawYear);
  const staffId = url.searchParams.get('staffId');

  // One person's own form is theirs to download; the whole archive is not.
  // `canViewAcademicRecord` is the same rule the rating tab uses — ADMIN,
  // EDITOR, the завідувач of that person's кафедра, and the person themselves.
  if (staffId) {
    if (!(await canViewAcademicRecord(session.user, staffId))) {
      return new Response('Forbidden', { status: 403 });
    }
  } else if (!(await pageAccessFor(session.user)).rating) {
    // Every НПП's form at once: ADMIN, and an editor whose division opens
    // «Рейтинг НПП» (owner, 2026-11-25 — every editor before)
    return new Response('Forbidden', { status: 403 });
  }

  const template = Number.isInteger(yearParam)
    ? await db.ratingTemplate.findUnique({ where: { year: yearParam } })
    : await db.ratingTemplate.findFirst({ where: { isActive: true } });
  if (!template) return new Response('Not found', { status: 404 });

  const [types, divisions, staffList, activities] = await Promise.all([
    db.activityType.findMany({
      where: { templateId: template.id, isActive: true },
      select: {
        code: true,
        label: true,
        itemNumber: true,
        coefficient: true,
        coefficientNote: true,
        evidenceFields: true,
        verifyingDivisionId: true,
        gatesRating: true,
        section: { select: { number: true, title: true } },
      },
      orderBy: [{ section: { number: 'asc' } }, { order: 'asc' }],
    }),
    db.division.findMany({ select: { id: true, registryKey: true } }),
    db.staff.findMany({
      // One person by id, or the whole roster. An archived person still has a
      // form of their own — their history is intact and downloading it is how
      // somebody answers a question about a year they were here for — but they
      // are off the roster and out of the archive. A newcomer (стаж 0) is not in
      // the archive either, and keeps a form of their own.
      where: staffId ? { id: staffId, ...RATED } : expectedInRating({ ...ON_ROSTER, ...RATED }),
      select: {
        id: true,
        lastName: true,
        firstName: true,
        patronymic: true,
        department: { select: { name: true } },
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    }),
    db.activity.findMany({
      where: {
        year: template.year,
        status: 'APPROVED',
        ...(staffId ? { staffId } : {}),
      },
      select: {
        staffId: true,
        score: true,
        evidence: true,
        activityType: { select: { code: true } },
      },
    }),
  ]);

  // Division id → registry short key (sheet's «Дані внесені» column).
  // The key is a column on the row; matching the division's display name here
  // meant an admin renaming it on /divisions blanked the column with no sign.
  const keyByDivisionId = new Map<string, RatingDivisionKey>();
  for (const division of divisions) {
    if (division.registryKey) {
      keyByDivisionId.set(division.id, division.registryKey as RatingDivisionKey);
    }
  }

  const exportTypes: ExportActivityType[] = types.map((t) => {
    const fields = evidenceFieldsSpecSchema.safeParse(t.evidenceFields);
    return {
      code: t.code,
      label: t.label,
      itemNumber: t.itemNumber,
      coefficient: t.coefficient,
      coefficientNote: t.coefficientNote,
      sectionNumber: t.section.number,
      sectionTitle: t.section.title,
      fields: fields.success ? fields.data : [],
      gatesRating: t.gatesRating,
      divisionKey: t.verifyingDivisionId
        ? (keyByDivisionId.get(t.verifyingDivisionId) ?? null)
        : null,
    };
  });

  const activitiesByStaff = new Map<string, ExportStaffData['activities']>();
  for (const a of activities) {
    const evidence = a.evidence as Record<string, unknown> | null;
    const option =
      typeof evidence?.option === 'string'
        ? evidence.option
        : typeof evidence?.mode === 'string'
          ? evidence.mode
          : null;
    const list = activitiesByStaff.get(a.staffId) ?? [];
    list.push({ code: a.activityType.code, score: a.score, option });
    activitiesByStaff.set(a.staffId, list);
  }

  // Who has no 5.1 — an open year's form warns, a closed one totals 0, as the
  // app does (owner, 2026-10-19)
  const blocked = await blockedStaff(
    db,
    staffList.map((s) => s.id),
    template.year
  );
  // Marked «не лектор» for the year: 5.1 reads «Виконано» (owner, 2026-12-01)
  const nonLecturers = await nonLecturerIds(
    db,
    staffList.map((s) => s.id),
    template.year
  );
  const gateOf = (id: string) =>
    !blocked.has(id) ? undefined : template.status === 'CLOSED' ? 'zeroed' : 'pending';

  const fullNames = staffList.map((s) => `${s.lastName} ${s.firstName} ${s.patronymic}`);
  // Namesakes must not overwrite each other inside the archive
  const fileNames = ratingFileNames(fullNames);

  // A single person gets the workbook itself. Wrapping one file in a zip is a
  // step the reader has to undo before they can look at it.
  if (staffId) {
    const staff = staffList[0];
    if (!staff) return new Response('Not found', { status: 404 });

    const wb = buildRatingWorkbook(
      {
        fullName: fullNames[0],
        department: staff.department?.name ?? '',
        year: template.year,
        activities: activitiesByStaff.get(staff.id) ?? [],
        gate: gateOf(staff.id),
        nonLecturer: nonLecturers.has(staff.id),
      },
      exportTypes
    );

    return new Response((await wb.xlsx.writeBuffer()) as BodyInit, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': attachmentHeader(fileNames[0]),
      },
    });
  }

  const zip = new JSZip();
  for (const [i, staff] of staffList.entries()) {
    const wb = buildRatingWorkbook(
      {
        fullName: fullNames[i],
        department: staff.department?.name ?? '',
        year: template.year,
        activities: activitiesByStaff.get(staff.id) ?? [],
        gate: gateOf(staff.id),
        nonLecturer: nonLecturers.has(staff.id),
      },
      exportTypes
    );
    zip.file(fileNames[i], await wb.xlsx.writeBuffer());
  }

  const archive = await zip.generateAsync({ type: 'uint8array' });

  return new Response(archive as BodyInit, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="rating-${template.year}.zip"`,
    },
  });
}
