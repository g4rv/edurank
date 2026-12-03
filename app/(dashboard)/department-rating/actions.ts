'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { diffChanges } from '@/lib/audit';
import { parseDbError } from '@/lib/db-error';
import { reportAccessFor } from '@/lib/department-rating/access';
import { auditSnapshot } from '@/lib/department-rating/audit-snapshot';
import { reportTotal, valuesProblem } from '@/lib/department-rating/score';
import { listDepartmentIndicators, readValues } from '@/lib/queries/get-department-report';
import { closedYearProblem } from '@/lib/stake/writable-year';
import { departmentRatingLockProblem } from '@/lib/rating/section-lock';
import { ON_ROSTER, onDepartment } from '@/lib/queries/roster';
import { RATED } from '@/lib/staff/external-part-timer';
import {
  addReportWorkSchema,
  departmentReportSchema,
  hideReportWorkSchema,
  readNarrative,
  removeReportWorkSchema,
} from '@/validations/department-report';
import type { Prisma } from '@/lib/generated/prisma/client';

export type DepartmentReportState =
  | { error: string }
  | { success: true; totalScore: number }
  | null;

/**
 * Saves one кафедра's Рейтинг кафедри for the active year — the whole report at
 * once, scored here from the year's own lines; the form's live total is a hint.
 *
 * The завідувач of that кафедра, or ADMIN. A декан reads it and is refused here
 * (`reportAccessFor`). The year is compared against the active one, never
 * substituted, and a CLOSED year is read-only like the personal rating's —
 * `closeYear` leaves the template active, so the status is checked as well.
 */
export async function saveDepartmentReport(payload: unknown): Promise<DepartmentReportState> {
  const session = await auth();
  if (!session) redirect('/login');

  const parsed = departmentReportSchema.safeParse(payload);
  if (!parsed.success) return { error: 'Невірні дані форми' };
  const { departmentId, year, values, narrative } = parsed.data;

  const access = await reportAccessFor(session.user, departmentId);
  if (!access.canEdit)
    return { error: 'Звіт кафедри заповнює завідувач або заступник з наукової роботи' };

  const closed = await closedYearProblem(year);
  if (closed) return { error: closed };
  const template = await db.ratingTemplate.findFirst({
    where: { isActive: true },
    select: { status: true, departmentRatingLockedAt: true },
  });
  if (template?.status === 'CLOSED') {
    return { error: 'Рейтинговий рік закрито. Звіт не редагується' };
  }
  // Closed before the year (owner, 2026-12-01): ADMIN only
  const locked = departmentRatingLockProblem(session.user.role, template?.departmentRatingLockedAt);
  if (locked) return { error: locked };

  const [department, indicators, previous] = await Promise.all([
    db.department.findUnique({ where: { id: departmentId }, select: { id: true, name: true } }),
    listDepartmentIndicators(year),
    db.departmentReport.findUnique({
      where: { departmentId_year: { departmentId, year } },
      select: { values: true, narrative: true, totalScore: true },
    }),
  ]);
  if (!department) return { error: 'Кафедру не знайдено' };

  const problem = valuesProblem(indicators, values);
  if (problem) return { error: problem };

  const totalScore = reportTotal(indicators, values);
  const data = {
    values: values as Prisma.InputJsonValue,
    narrative: narrative as Prisma.InputJsonValue,
    totalScore,
    updatedById: session.user.staffId ?? null,
  };

  try {
    await db.$transaction(async (tx) => {
      const report = await tx.departmentReport.upsert({
        where: { departmentId_year: { departmentId, year } },
        create: { departmentId, year, ...data },
        update: data,
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          action: previous ? 'UPDATE' : 'CREATE',
          entity: 'DepartmentReport',
          entityId: report.id,
          label: `${department.name} — рейтинг кафедри ${year}`,
          userId: session.user.id,
          changes: diffChanges(
            previous
              ? auditSnapshot(
                  indicators,
                  readValues(previous.values),
                  readNarrative(previous.narrative),
                  previous.totalScore
                )
              : {},
            auditSnapshot(indicators, values, narrative, totalScore)
          ),
        },
      });
    });
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося зберегти звіт кафедри. Зміни не застосовано',
        'departmentRating.saveDepartmentReport',
        { userId: session.user.id }
      ),
    };
  }

  revalidatePath('/department-rating');
  revalidatePath(`/department-rating/${departmentId}`);
  return { success: true, totalScore };
}

// ── Corrections to the works behind a hint (owner, 2026-12-02) ───────────────
//
// The works under a line are computed from the staff's ratings and never
// stored; what a head may do is add one the ratings do not hold, or take a
// found one out of THIS report. Nothing here touches anybody's own rating
// entry. The same people may do it as may save the report, in the same open
// year — `authoriseWorkEdit` is that one door.

export type WorkEditState = { error: string } | { success: true };

async function authoriseWorkEdit(departmentId: string, year: number) {
  const session = await auth();
  if (!session) redirect('/login');

  const access = await reportAccessFor(session.user, departmentId);
  if (!access.canEdit) {
    return {
      ok: false as const,
      error: 'Звіт кафедри заповнює завідувач або заступник з наукової роботи',
    };
  }
  const closed = await closedYearProblem(year);
  if (closed) return { ok: false as const, error: closed };
  const template = await db.ratingTemplate.findFirst({
    where: { isActive: true },
    select: { status: true, departmentRatingLockedAt: true },
  });
  if (template?.status === 'CLOSED') {
    return { ok: false as const, error: 'Рейтинговий рік закрито. Звіт не редагується' };
  }
  const locked = departmentRatingLockProblem(session.user.role, template?.departmentRatingLockedAt);
  if (locked) return { ok: false as const, error: locked };
  return { ok: true as const, session };
}

/** The line must exist in that year and be one a hint is drawn under */
async function derivedIndicator(indicatorId: string, year: number) {
  const row = await db.departmentIndicator.findUnique({
    where: { id: indicatorId },
    select: { year: true, itemNumber: true, isActive: true, derivation: true, kind: true },
  });
  if (!row || row.year !== year || !row.isActive || row.kind !== 'COUNT' || !row.derivation) {
    return null;
  }
  return row;
}

async function departmentName(departmentId: string) {
  return (await db.department.findUnique({ where: { id: departmentId }, select: { name: true } }))
    ?.name;
}

/** Adds a work the head types in: a description and its authors from this кафедра. */
export async function addReportWork(payload: unknown): Promise<WorkEditState> {
  const parsed = addReportWorkSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Невірні дані форми' };
  }
  const { departmentId, year, indicatorId, description, authorIds, otherAuthors } = parsed.data;

  const door = await authoriseWorkEdit(departmentId, year);
  if (!door.ok) return { error: door.error };
  const session = door.session;

  const [indicator, name, people] = await Promise.all([
    derivedIndicator(indicatorId, year),
    departmentName(departmentId),
    authorIds.length === 0
      ? Promise.resolve([])
      : db.staff.findMany({
          where: { ...ON_ROSTER, ...RATED, ...onDepartment(departmentId), id: { in: authorIds } },
          select: { id: true, lastName: true, firstName: true, patronymic: true },
        }),
  ]);
  if (!name) return { error: 'Кафедру не знайдено' };
  if (!indicator) return { error: 'До цього пункту роботи не додаються' };
  // Somebody who no longer works here has no record to pick: ADMIN types the name
  if (otherAuthors.length > 0 && session.user.role !== 'ADMIN') {
    return { error: 'Автора, якого немає в списку кафедри, додає лише адміністратор' };
  }
  // Authors are THIS кафедра's people, checked here and not trusted from the form
  if (people.length !== authorIds.length) {
    return { error: 'Автор має працювати на цій кафедрі' };
  }

  try {
    await db.$transaction(async (tx) => {
      const row = await tx.departmentReportWork.create({
        data: {
          departmentId,
          year,
          indicatorId,
          kind: 'ADDED',
          description,
          authorIds,
          otherAuthors,
          createdById: session.user.staffId ?? null,
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          action: 'CREATE',
          entity: 'DepartmentReportWork',
          entityId: row.id,
          label: `${name} — ${indicator.itemNumber}, додано роботу`,
          userId: session.user.id,
          changes: diffChanges(
            {},
            {
              kind: 'Додано вручну',
              indicator: indicator.itemNumber,
              description,
              authors: [
                ...people.map((p) => `${p.lastName} ${p.firstName} ${p.patronymic}`.trim()),
                ...otherAuthors,
              ].join(', '),
            }
          ),
        },
      });
    });
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося додати роботу. Зміни не застосовано',
        'departmentRating.addReportWork',
        { userId: session.user.id }
      ),
    };
  }
  revalidatePath(`/department-rating/${departmentId}`);
  return { success: true };
}

/** Takes a found work out of THIS report, with a reason. Their own entry is untouched. */
export async function hideReportWork(payload: unknown): Promise<WorkEditState> {
  const parsed = hideReportWorkSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Невірні дані форми' };
  }
  const { departmentId, year, indicatorId, workKey, title, reason } = parsed.data;

  const door = await authoriseWorkEdit(departmentId, year);
  if (!door.ok) return { error: door.error };
  const session = door.session;

  const [indicator, name] = await Promise.all([
    derivedIndicator(indicatorId, year),
    departmentName(departmentId),
  ]);
  if (!name) return { error: 'Кафедру не знайдено' };
  if (!indicator) return { error: 'До цього пункту роботи не додаються' };

  try {
    await db.$transaction(async (tx) => {
      const already = await tx.departmentReportWork.findFirst({
        where: { departmentId, year, indicatorId, kind: 'HIDDEN', workKey },
        select: { id: true },
      });
      if (already) return;
      const row = await tx.departmentReportWork.create({
        data: {
          departmentId,
          year,
          indicatorId,
          kind: 'HIDDEN',
          description: title,
          workKey,
          reason,
          createdById: session.user.staffId ?? null,
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          action: 'CREATE',
          entity: 'DepartmentReportWork',
          entityId: row.id,
          label: `${name} — ${indicator.itemNumber}, прибрано роботу зі звіту`,
          userId: session.user.id,
          changes: diffChanges(
            {},
            {
              kind: 'Прибрано зі звіту',
              indicator: indicator.itemNumber,
              description: title,
              reason,
            }
          ),
        },
      });
    });
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося прибрати роботу. Зміни не застосовано',
        'departmentRating.hideReportWork',
        { userId: session.user.id }
      ),
    };
  }
  revalidatePath(`/department-rating/${departmentId}`);
  return { success: true };
}

/**
 * Deletes a correction: a work typed in by hand goes; a hidden one comes back.
 * The row says which кафедра and year it is, so the caller names neither.
 */
export async function removeReportWork(payload: unknown): Promise<WorkEditState> {
  const parsed = removeReportWorkSchema.safeParse(payload);
  if (!parsed.success) return { error: 'Невірні дані форми' };

  const row = await db.departmentReportWork.findUnique({
    where: { id: parsed.data.id },
    select: {
      id: true,
      departmentId: true,
      year: true,
      kind: true,
      description: true,
      indicator: { select: { itemNumber: true } },
      department: { select: { name: true } },
    },
  });
  if (!row) return { error: 'Запис уже видалено' };

  const door = await authoriseWorkEdit(row.departmentId, row.year);
  if (!door.ok) return { error: door.error };
  const session = door.session;

  try {
    await db.$transaction(async (tx) => {
      await tx.departmentReportWork.delete({ where: { id: row.id } });
      await tx.auditLog.create({
        data: {
          action: 'DELETE',
          entity: 'DepartmentReportWork',
          entityId: row.id,
          label: `${row.department.name} — ${row.indicator.itemNumber}, ${
            row.kind === 'ADDED' ? 'видалено додану роботу' : 'повернуто роботу у звіт'
          }`,
          userId: session.user.id,
          changes: diffChanges(
            {
              kind: row.kind === 'ADDED' ? 'Додано вручну' : 'Прибрано зі звіту',
              indicator: row.indicator.itemNumber,
              description: row.description,
            },
            {}
          ),
        },
      });
    });
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося змінити запис. Зміни не застосовано',
        'departmentRating.removeReportWork',
        { userId: session.user.id }
      ),
    };
  }
  revalidatePath(`/department-rating/${row.departmentId}`);
  return { success: true };
}
