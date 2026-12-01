'use server';

import { EXTERNAL_PART_TIMER_REFUSAL } from '@/lib/staff/external-part-timer';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import type { Prisma } from '@/lib/generated/prisma/client';
import { diffChanges } from '@/lib/audit';
import { parseDbError } from '@/lib/db-error';
import { summarizeEvidence } from '@/lib/rating/evidence-fields';
import { reusedDoi } from '@/lib/rating/reused-doi';
import {
  deleteRatingObjects,
  discardNewObjects,
  dropOrphanRatingFiles,
  prepareRatingFiles,
  writeRatingFiles,
} from '@/lib/rating/rating-files';
import { parseTypeSpecs } from '@/validations/activity-type-spec';
import { schemaForFields } from '@/validations/activity-evidence';
import { recomputeRatingEntry } from '@/lib/rating/recompute';
import { computeScore } from '@/lib/rating/scoring';
import { logError } from '@/lib/log';
import { NPP_RATING_CLOSED_DETAIL, NPP_RATING_OPEN } from '@/lib/rating/npp-access';
import { linkedRatingProblem } from '@/lib/kharakterystyka/freeze';
import { sectionLockProblem } from '@/lib/rating/section-lock';
import { freezeFor } from '@/lib/freeze/state';
import { getSciencePlanGate } from '@/lib/queries/get-science-plan-gate';
import { PLAN_GATE_DETAIL } from '@/lib/science/plan-gate';
import {
  hasDisciplineField,
  isRepeatEntry,
  missingDisciplines,
  withAssignedDisciplines,
} from '@/lib/disciplines/assigned';

export type CreateActivityState =
  | { error: string }
  | {
      success: true;
      score: number;
      /** Assigned disciplines still without an entry after this save; absent without a list */
      disciplinesLeft?: number;
    };

// Sentinel for the in-transaction «не більше N» cap check
class CapExceededError extends Error {
  constructor(public readonly cap: number) {
    super('cap exceeded');
  }
}

export async function createActivity(
  activityTypeId: string,
  evidence: unknown
): Promise<CreateActivityState> {
  const session = await auth();
  if (!session) redirect('/login');

  // Frozen for НПП while `NPP_RATING_OPEN` is false. Checked here as well as in
  // the nav and the page, because a greyed link stops nobody with a tab still
  // open from posting the form.
  if (!NPP_RATING_OPEN) return { error: NPP_RATING_CLOSED_DETAIL };

  // Self-report only — for their OWN staff record, whatever role they hold.
  // `isNpp` below is the real gate; the USER role used to be required here too
  // and shut out an ADMIN or EDITOR who also teaches (2026-08-17).
  const staffId = session.user.staffId;
  if (!staffId) return { error: 'Недостатньо прав' };

  const staff = await db.staff.findUnique({
    where: { id: staffId },
    select: {
      isNpp: true,
      isExternalPartTimer: true,
      archivedAt: true,
      lastName: true,
      firstName: true,
      patronymic: true,
    },
  });
  if (!staff?.isNpp) return { error: 'Подання досягнень доступне лише для НПП' };
  // Зовнішній сумісник: outside the rating, their data frozen (owner, 2026-11-10)
  if (staff.isExternalPartTimer) return { error: EXTERNAL_PART_TIMER_REFUSAL };
  // Archiving blocks the login, so this is only reachable with a session that
  // was already open — belt and braces on the year's numbers.
  if (staff.archivedAt) return { error: 'Ваш запис архівовано' };

  // The rating waits for a saved science plan (owner, 2026-10-05). The section
  // page shows the same sentence instead of the form; this is for a tab left open.
  if (!(await getSciencePlanGate(staffId)).open) return { error: PLAN_GATE_DETAIL };

  const type = await db.activityType.findUnique({
    where: { id: activityTypeId },
    select: {
      id: true,
      code: true,
      label: true,
      coefficient: true,
      inputSource: true,
      isActive: true,
      maxPerYear: true,
      evidenceFields: true,
      scoring: true,
      licencePositions: true,
      section: { select: { number: true, lockedAt: true } },
      template: { select: { year: true, isActive: true, status: true } },
    },
  });
  if (!type || !type.isActive || type.inputSource !== 'NPP_SUBMISSION') {
    return { error: 'Цей показник недоступний для самостійного подання' };
  }
  // The Характеристика is frozen: an indicator that feeds it is read-only for
  // everybody but ADMIN and the whitelist (lib/kharakterystyka/freeze.ts).
  const frozen = linkedRatingProblem(await freezeFor(session.user), type.licencePositions);
  if (frozen) return { error: frozen };
  // A section closed before the year (owner, 2026-12-01): ADMIN only
  const sectionLocked = sectionLockProblem(session.user.role, type.section);
  if (sectionLocked) return { error: sectionLocked };
  if (!type.template.isActive || type.template.status !== 'OPEN') {
    return { error: 'Рейтинговий рік закрито для подання' };
  }

  let specs: ReturnType<typeof parseTypeSpecs>;
  try {
    specs = parseTypeSpecs(type);
  } catch (e) {
    // Malformed evidenceFields/scoring JSON on the row — a broken indicator, not
    // a user mistake. Without this the admin only hears «Невідомий показник».
    logError('achievements.parseSpecs', e, { entityId: type.id, code: type.code });
    return { error: 'Невідомий показник' };
  }

  // Never trust the client for the year — it comes from the type's template.
  // Built here rather than taken from `specs.schema`, because a `ratingYear`
  // date is judged against this year (owner, 2026-10-27).
  const year = type.template.year;

  // A person with disciplines assigned for the year answers a discipline from
  // that list, once each (owner, 2026-11-19). The select's own options are what
  // refuses a discipline that is not theirs.
  const assigned = hasDisciplineField(specs.fields)
    ? await db.assignedDiscipline.findMany({
        where: { staffId, year },
        select: { name: true, nameNormalised: true, acceptedAt: true },
        orderBy: { name: 'asc' },
      })
    : [];
  const formFields = withAssignedDisciplines(
    specs.fields,
    assigned.map((a) => a.name)
  );

  const parsed = schemaForFields(formFields, specs.scoring, { ratingYear: year }).safeParse(
    evidence
  );
  if (!parsed.success) return { error: 'Невірні дані форми' };

  // The entries this person already holds under 5.1. A discipline may hold several
  // (a second group); only an exact repeat is refused.
  let held: unknown[] = [];
  if (assigned.length > 0) {
    held = (
      await db.activity.findMany({
        where: {
          staffId,
          activityTypeId: type.id,
          year,
          status: { not: 'REMOVED' },
        },
        select: { evidence: true },
      })
    ).map((h) => h.evidence);
    if (held.some((h) => isRepeatEntry(h, parsed.data))) {
      return { error: 'Такий запис для цієї дисципліни вже є' };
    }
  }

  const reused = await reusedDoi(staffId, type.code, specs.fields, parsed.data);
  if (reused) return { error: reused };

  // An uploaded PDF (3.20, owner 2026-11-30): checked from the stored bytes, and
  // the same document already stored is reused, not stored twice
  const fileScope = 'achievements.createActivity';
  const files = await prepareRatingFiles({
    fields: specs.fields,
    evidence: parsed.data,
    staffId,
    activityTypeId: type.id,
    scope: fileScope,
    context: { userId: session.user.id },
  });
  if ('error' in files) return { error: files.error };

  const { computedValue, score } = computeScore(
    {
      code: type.code,
      coefficient: type.coefficient,
      scoring: specs.scoring,
      evidenceFields: specs.fields,
    },
    parsed.data
  );

  let savedEvidence: Record<string, unknown> = parsed.data;
  try {
    await db.$transaction(async (tx) => {
      const cap = type.maxPerYear;
      if (cap) {
        const existing = await tx.activity.count({
          where: { staffId, activityTypeId: type.id, year, status: { not: 'REMOVED' } },
        });
        if (existing >= cap) throw new CapExceededError(cap);
      }

      const written = await writeRatingFiles(tx, files.ops, staffId);
      savedEvidence = { ...parsed.data, ...written.values };

      const activity = await tx.activity.create({
        data: {
          staffId,
          activityTypeId: type.id,
          year,
          evidence: savedEvidence as Prisma.InputJsonValue,
          ...(written.fileIds.length > 0 && {
            files: { connect: written.fileIds.map((id) => ({ id })) },
          }),
          computedValue,
          score,
          status: 'APPROVED', // auto-approved on submit; ННВ/ADMIN can discard later
          submittedByRole: 'NPP',
          approvedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          action: 'CREATE',
          entity: 'Activity',
          entityId: activity.id,
          label: `${staff.lastName} ${staff.firstName} ${staff.patronymic} — ${type.label}`,
          userId: session.user.id,
          changes: diffChanges(
            {},
            {
              year,
              score,
              status: 'APPROVED',
              evidence: summarizeEvidence(specs.fields, savedEvidence),
            }
          ),
        },
      });

      await recomputeRatingEntry(tx, staffId, year);
    });
  } catch (e) {
    // Nothing points at what was uploaded for this save any more
    await discardNewObjects(files.ops, fileScope, { userId: session.user.id });
    if (e instanceof CapExceededError) {
      return { error: `Не більше ${e.cap} подань цього показника на рік` };
    }
    return {
      error: parseDbError(
        e,
        'Не вдалося подати досягнення. Дані не збережено',
        'achievements.createActivity',
        {
          userId: session.user.id,
        }
      ),
    };
  }

  revalidatePath('/profile/rating');
  return {
    success: true,
    score,
    ...(assigned.length > 0 && {
      disciplinesLeft: missingDisciplines(
        assigned.map((a) => ({ ...a, accepted: Boolean(a.acceptedAt) })),
        [...held, parsed.data]
      ).length,
    }),
  };
}

export type DeleteActivityState = { error: string } | { success: true };

// An NPP removes their OWN self-report (a mistake). Hard delete + audit, matching the
// deleteStaff pattern. Division-entered rows and moderated (REMOVED) rows are off-limits;
// discarding those is the ННВ/ADMIN job (M4).
export async function deleteActivity(activityId: string): Promise<DeleteActivityState> {
  const session = await auth();
  if (!session) redirect('/login');

  // Frozen for НПП while `NPP_RATING_OPEN` is false. Checked here as well as in
  // the nav and the page, because a greyed link stops nobody with a tab still
  // open from posting the form.
  if (!NPP_RATING_OPEN) return { error: NPP_RATING_CLOSED_DETAIL };

  // Ownership is the check — the row below must be theirs. The USER role was
  // also required and shut out an ADMIN or EDITOR who teaches from deleting
  // their own mistyped submission (2026-08-17).
  const staffId = session.user.staffId;
  if (!staffId) return { error: 'Недостатньо прав' };

  // A зовнішній сумісник's rating data is frozen (owner, 2026-11-10)
  const own = await db.staff.findUnique({
    where: { id: staffId },
    select: { isExternalPartTimer: true },
  });
  if (own?.isExternalPartTimer) return { error: EXTERNAL_PART_TIMER_REFUSAL };

  // Deleting is filling the rating too — the gate covers the whole section page.
  if (!(await getSciencePlanGate(staffId)).open) return { error: PLAN_GATE_DETAIL };

  const activity = await db.activity.findUnique({
    where: { id: activityId },
    select: {
      id: true,
      staffId: true,
      year: true,
      score: true,
      status: true,
      submittedByRole: true,
      files: { select: { id: true } },
      activityType: {
        select: {
          code: true,
          label: true,
          licencePositions: true,
          section: { select: { number: true, lockedAt: true } },
          template: { select: { status: true } },
        },
      },
    },
  });

  if (!activity || activity.staffId !== staffId) return { error: 'Досягнення не знайдено' };
  const frozen = linkedRatingProblem(
    await freezeFor(session.user),
    activity.activityType.licencePositions
  );
  if (frozen) return { error: frozen };
  // A section closed before the year (owner, 2026-12-01): ADMIN only
  const sectionLocked = sectionLockProblem(session.user.role, activity.activityType.section);
  if (sectionLocked) return { error: sectionLocked };
  if (activity.submittedByRole !== 'NPP' || activity.status !== 'APPROVED') {
    return { error: 'Це досягнення не можна видалити' };
  }
  if (activity.activityType.template.status !== 'OPEN') {
    return { error: 'Рейтинговий рік закрито' };
  }

  let orphanKeys: string[] = [];
  try {
    await db.$transaction(async (tx) => {
      await tx.activity.delete({ where: { id: activity.id } });
      // Its PDF goes too — unless a colleague's entry still holds it
      orphanKeys = await dropOrphanRatingFiles(
        tx,
        activity.files.map((f) => f.id)
      );

      await tx.auditLog.create({
        data: {
          action: 'DELETE',
          entity: 'Activity',
          entityId: activity.id,
          label: `${activity.activityType.label}`,
          userId: session.user.id,
          changes: diffChanges({ score: activity.score, status: activity.status }, {}),
        },
      });

      await recomputeRatingEntry(tx, staffId, activity.year);
    });
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося видалити. Зміни не застосовано',
        'achievements.deleteActivity',
        {
          userId: session.user.id,
        }
      ),
    };
  }
  await deleteRatingObjects(orphanKeys, 'achievements.deleteActivity', { userId: session.user.id });

  revalidatePath('/profile/rating');
  return { success: true };
}
