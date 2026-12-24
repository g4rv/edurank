'use server';

import { EXTERNAL_PART_TIMER_REFUSAL } from '@/lib/staff/external-part-timer';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import type { Prisma } from '@/lib/generated/prisma/client';
import { diffChanges } from '@/lib/audit';
import { isUniqueViolation, parseDbError } from '@/lib/db-error';
import { canActForDivision } from '@/lib/permissions';
import { logError } from '@/lib/log';
import { linkedRatingProblem } from '@/lib/kharakterystyka/freeze';
import { sectionLockProblem } from '@/lib/rating/section-lock';
import { freezeFor } from '@/lib/freeze/state';
import { summarizeEvidence } from '@/lib/rating/evidence-fields';
import { parseTypeSpecs } from '@/validations/activity-type-spec';
import { computeScore } from '@/lib/rating/scoring';
import { recomputeRatingEntries, recomputeRatingEntry } from '@/lib/rating/recompute';
import { multiplied } from '@/lib/rating/multiplier';
import { memberScore } from '@/lib/rating/group-split';
import { hasProgrammeField, withProgrammes } from '@/lib/educational-programmes/fields';
import { listActiveProgrammes } from '@/lib/queries/list-educational-programmes';
import { schemaForFields } from '@/validations/activity-evidence';
import type { EvidenceField } from '@/lib/rating/evidence-fields';

/** One answer for both single-person paths on an indicator split among a group */
const SPLIT_REFUSAL = 'Бали цього показника діляться між учасниками групи — відкрийте запис НПП';

/**
 * The form of a type, with «Освітня програма» drawn from the programme list when
 * it asks for one (owner, 2026-12-18) — the same form the page draws.
 */
async function formFieldsOf(fields: EvidenceField[]): Promise<EvidenceField[]> {
  return hasProgrammeField(fields) ? withProgrammes(fields, await listActiveProgrammes()) : fields;
}

/**
 * What a save checks an answer against. A form with a programme list is judged
 * by the list it was drawn with, so a programme that is not on it — or not of
 * the chosen level — is refused here too, not only in the browser.
 */
async function formSchemaOf(specs: ReturnType<typeof parseTypeSpecs>) {
  return hasProgrammeField(specs.fields)
    ? schemaForFields(await formFieldsOf(specs.fields), specs.scoring)
    : specs.schema;
}

export type UpsertDivisionActivityState = { error: string } | { success: true; score: number };

// A division enters (or corrects) one of its managed values for one NPP in the
// active year. Several rows per (staff, indicator, year) are allowed — one
// person genuinely sits on two editorial boards or runs two НДР — so the row to
// change is named explicitly by `activityId`; without one this creates another.
//
// What is still refused is a row whose evidence repeats one already stored.
// That is the double-click and the resubmitted form, which is what actually
// happens now that the unique index is gone (see the 20260810 migration).
export async function upsertDivisionActivity(
  staffId: string,
  activityTypeId: string,
  evidence: unknown,
  activityId?: string
): Promise<UpsertDivisionActivityState> {
  const session = await auth();
  if (!session) redirect('/login');

  const type = await db.activityType.findUnique({
    where: { id: activityTypeId },
    select: {
      id: true,
      code: true,
      label: true,
      coefficient: true,
      inputSource: true,
      isActive: true,
      verifyingDivisionId: true,
      // «не більше N» is a COLUMN any admin can set from /admin/rating/[year],
      // in the same dialog as «Хто вносить». `createActivity` has always
      // enforced it; this path never read it, so a cap set on a
      // DIVISION_MANAGED indicator did nothing at all (2026-08-27).
      maxPerYear: true,
      splitsAmongGroup: true,
      evidenceFields: true,
      scoring: true,
      licencePositions: true,
      section: { select: { number: true, lockedAt: true } },
      template: { select: { year: true, isActive: true, status: true } },
    },
  });
  if (
    !type ||
    !type.isActive ||
    type.inputSource !== 'DIVISION_MANAGED' ||
    !type.verifyingDivisionId
  ) {
    return { error: 'Цей показник не вноситься відділом' };
  }
  if (!type.template.isActive || type.template.status !== 'OPEN') {
    return { error: 'Рейтинговий рік закрито' };
  }

  if (!(await canActForDivision(session.user, type.verifyingDivisionId))) {
    return { error: 'Недостатньо прав' };
  }
  const frozen = linkedRatingProblem(await freezeFor(session.user), type.licencePositions);
  if (frozen) return { error: frozen };
  // A section closed before the year (owner, 2026-12-01): ADMIN only
  const sectionLocked = sectionLockProblem(session.user.role, type.section);
  if (sectionLocked) return { error: sectionLocked };
  // A group's entries are written together, so a share never moves alone
  if (type.splitsAmongGroup) return { error: SPLIT_REFUSAL };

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
  if (!staff?.isNpp) return { error: 'Рейтинг ведеться лише для НПП' };
  if (staff.isExternalPartTimer) return { error: EXTERNAL_PART_TIMER_REFUSAL };
  // The grid does not offer archived people, so reaching one means a stale page
  if (staff.archivedAt) return { error: 'Запис архівовано' };

  let specs: ReturnType<typeof parseTypeSpecs>;
  try {
    specs = parseTypeSpecs(type);
  } catch (e) {
    // Malformed evidenceFields/scoring JSON on the indicator row — a defect,
    // not a user mistake, and «Невідомий показник» names neither which nor why.
    logError('divisionData.parseSpecs', e, { entityId: type.id, code: type.code });
    return { error: 'Невідомий показник' };
  }

  const year = type.template.year;
  const formSchema = await formSchemaOf(specs);
  const parsed = formSchema.safeParse(evidence);
  if (!parsed.success) return { error: 'Невірні дані форми' };

  const { computedValue, score } = computeScore(
    {
      code: type.code,
      coefficient: type.coefficient,
      scoring: specs.scoring,
      evidenceFields: specs.fields,
    },
    parsed.data
  );
  const evidenceSummary = summarizeEvidence(specs.fields, parsed.data);
  const staffLabel = `${staff.lastName} ${staff.firstName} ${staff.patronymic}`;

  const save = () =>
    db.$transaction(async (tx) => {
      const live = await tx.activity.findMany({
        where: { staffId, activityTypeId: type.id, year, status: { not: 'REMOVED' } },
        select: { id: true, score: true, evidence: true, multiplier: true },
      });

      // Named row wins; otherwise this is a new record for the same cell
      const existing = activityId ? live.find((a) => a.id === activityId) : undefined;
      if (activityId && !existing) return { gone: true as const };

      // Only a NEW row can cross the cap — editing one named by `activityId`
      // leaves the count where it was. Counted off `live`, which is already
      // read above and already excludes REMOVED rows, so this costs nothing.
      if (!existing && type.maxPerYear && live.length >= type.maxPerYear) {
        return { cap: type.maxPerYear };
      }

      // Compared on the summary rather than the raw JSON: key order and absent
      // vs empty-string differ between a form submit and a stored row, and two
      // entries that read identically to a person are the duplicate we mean.
      const clash = live.some(
        (a) =>
          a.id !== existing?.id && summarizeEvidence(specs.fields, a.evidence) === evidenceSummary
      );
      if (clash) return { duplicate: true as const };

      // ADMIN's multiplier stays with the entry it was set on (owner, 2026-12-01)
      const finalScore = existing ? multiplied(score, existing.multiplier ?? 1) : score;
      const data = {
        evidence: parsed.data as Prisma.InputJsonValue,
        computedValue,
        score: finalScore,
        status: 'APPROVED' as const,
        submittedByRole: 'DIVISION' as const,
        approvedByUserId: session.user.id,
        approvedAt: new Date(),
      };

      if (existing) {
        await tx.activity.update({ where: { id: existing.id }, data });
        await tx.auditLog.create({
          data: {
            action: 'UPDATE',
            entity: 'Activity',
            entityId: existing.id,
            label: `${staffLabel} — ${type.label}`,
            userId: session.user.id,
            changes: diffChanges(
              {
                score: existing.score,
                evidence: summarizeEvidence(specs.fields, existing.evidence),
              },
              { score: finalScore, evidence: evidenceSummary }
            ),
          },
        });
      } else {
        const created = await tx.activity.create({
          data: { staffId, activityTypeId: type.id, year, ...data },
        });
        await tx.auditLog.create({
          data: {
            action: 'CREATE',
            entity: 'Activity',
            entityId: created.id,
            label: `${staffLabel} — ${type.label}`,
            userId: session.user.id,
            changes: diffChanges(
              {},
              { year, score, status: 'APPROVED', evidence: evidenceSummary }
            ),
          },
        });
      }

      await recomputeRatingEntry(tx, staffId, year);
      return { ok: true as const, score: finalScore };
    });

  // The retry-on-unique-violation that used to live here is gone with the index
  // it recovered from — there is no longer a constraint to lose a race against.
  let result;
  try {
    result = await save();
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося зберегти дані. Зміни не застосовано',
        'divisionData.upsertDivisionActivity',
        { userId: session.user.id }
      ),
    };
  }

  if ('duplicate' in result) return { error: 'Такий самий запис уже додано' };
  if ('gone' in result) return { error: 'Запис уже видалено. Оновіть сторінку' };
  // Same sentence `createActivity` gives an НПП who hits the cap, so one
  // indicator reads the same whoever is entering it.
  if ('cap' in result) return { error: `Не більше ${result.cap} записів цього показника на рік` };

  revalidatePath('/division-data');
  return { success: true, score: result.score };
}

export type ClearDivisionActivityState = { error: string } | { success: true };

// A division clears a value it entered by mistake (e.g. wrong staff row in the
// grid). Hard delete + audit: division entries need no discard trail — the
// division is the source of truth for them, unlike moderated NPP self-reports.
export async function clearDivisionActivity(
  activityId: string
): Promise<ClearDivisionActivityState> {
  const session = await auth();
  if (!session) redirect('/login');

  const activity = await db.activity.findUnique({
    where: { id: activityId },
    select: {
      id: true,
      staffId: true,
      year: true,
      score: true,
      status: true,
      submittedByRole: true,
      groupId: true,
      activityType: {
        select: {
          code: true,
          label: true,
          coefficient: true,
          evidenceFields: true,
          scoring: true,
          verifyingDivisionId: true,
          licencePositions: true,
          section: { select: { number: true, lockedAt: true } },
          template: { select: { status: true } },
        },
      },
    },
  });

  if (!activity) return { error: 'Запис не знайдено' };
  if (activity.submittedByRole !== 'DIVISION' || !activity.activityType.verifyingDivisionId) {
    return { error: 'Цей запис не вноситься відділом' };
  }
  if (activity.activityType.template.status !== 'OPEN') {
    return { error: 'Рейтинговий рік закрито' };
  }
  if (!(await canActForDivision(session.user, activity.activityType.verifyingDivisionId))) {
    return { error: 'Недостатньо прав' };
  }
  const frozen = linkedRatingProblem(
    await freezeFor(session.user),
    activity.activityType.licencePositions
  );
  if (frozen) return { error: frozen };
  // A section closed before the year (owner, 2026-12-01): ADMIN only
  const sectionLocked = sectionLockProblem(session.user.role, activity.activityType.section);
  if (sectionLocked) return { error: sectionLocked };

  try {
    await db.$transaction(async (tx) => {
      await tx.activity.delete({ where: { id: activity.id } });
      await tx.auditLog.create({
        data: {
          action: 'DELETE',
          entity: 'Activity',
          entityId: activity.id,
          label: activity.activityType.label,
          userId: session.user.id,
          changes: diffChanges({ score: activity.score, status: activity.status }, {}),
        },
      });
      // One member of a group gone: the rest share the points again (2026-12-18)
      const regrouped = activity.groupId
        ? await resplitGroup(
            tx,
            activity.groupId,
            activity.id,
            activity.activityType,
            session.user.id
          )
        : [];
      await recomputeRatingEntries(tx, [activity.staffId, ...regrouped], activity.year);
    });
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося видалити. Зміни не застосовано',
        'divisionData.clearDivisionActivity',
        {
          userId: session.user.id,
        }
      ),
    };
  }

  revalidatePath('/division-data');
  return { success: true };
}

export type BatchUpsertDivisionActivityState = { error: string } | { success: true; saved: number };

// Entity-first bulk entry: one object (project / council / program) fanned out
// to several NPP in a single transaction. Each row gets the same shared
// evidence plus its own role, and becomes a normal per-staff Activity —
// identical to what upsertDivisionActivity would create one at a time.
export async function batchUpsertDivisionActivity(
  activityTypeId: string,
  rows: { staffId: string; evidence: unknown }[]
): Promise<BatchUpsertDivisionActivityState> {
  const session = await auth();
  if (!session) redirect('/login');

  if (rows.length === 0) return { error: 'Додайте хоча б одного НПП' };
  if (rows.length > 100) return { error: 'Забагато записів за один раз' };

  const staffIds = rows.map((r) => r.staffId);
  if (new Set(staffIds).size !== staffIds.length) {
    return { error: 'Один НПП вказано декілька разів' };
  }

  const type = await db.activityType.findUnique({
    where: { id: activityTypeId },
    select: {
      id: true,
      code: true,
      label: true,
      coefficient: true,
      inputSource: true,
      isActive: true,
      verifyingDivisionId: true,
      splitsAmongGroup: true,
      evidenceFields: true,
      scoring: true,
      licencePositions: true,
      section: { select: { number: true, lockedAt: true } },
      template: { select: { year: true, isActive: true, status: true } },
    },
  });
  if (
    !type ||
    !type.isActive ||
    type.inputSource !== 'DIVISION_MANAGED' ||
    !type.verifyingDivisionId
  ) {
    return { error: 'Цей показник не вноситься відділом' };
  }
  if (!type.template.isActive || type.template.status !== 'OPEN') {
    return { error: 'Рейтинговий рік закрито' };
  }

  if (!(await canActForDivision(session.user, type.verifyingDivisionId))) {
    return { error: 'Недостатньо прав' };
  }
  const frozen = linkedRatingProblem(await freezeFor(session.user), type.licencePositions);
  if (frozen) return { error: frozen };
  // A section closed before the year (owner, 2026-12-01): ADMIN only
  const sectionLocked = sectionLockProblem(session.user.role, type.section);
  if (sectionLocked) return { error: sectionLocked };
  // Every one of the batch would get the whole points — the group save divides
  if (type.splitsAmongGroup) return { error: SPLIT_REFUSAL };

  const staffList = await db.staff.findMany({
    where: { id: { in: staffIds } },
    select: {
      id: true,
      isNpp: true,
      isExternalPartTimer: true,
      archivedAt: true,
      lastName: true,
      firstName: true,
      patronymic: true,
    },
  });
  const staffById = new Map(staffList.map((s) => [s.id, s]));
  for (const id of staffIds) {
    const s = staffById.get(id);
    if (!s) return { error: 'НПП не знайдено' };
    if (!s.isNpp) {
      return { error: `${s.lastName} ${s.firstName} ${s.patronymic} — не НПП` };
    }
    if (s.isExternalPartTimer) {
      return { error: `${s.lastName} ${s.firstName} ${s.patronymic} — зовнішній сумісник` };
    }
    if (s.archivedAt) {
      return { error: `${s.lastName} ${s.firstName} ${s.patronymic} — запис архівовано` };
    }
  }

  let specs: ReturnType<typeof parseTypeSpecs>;
  try {
    specs = parseTypeSpecs(type);
  } catch (e) {
    logError('divisionData.parseSpecsBatch', e, { entityId: type.id, code: type.code });
    return { error: 'Невідомий показник' };
  }
  const scorable = {
    code: type.code,
    coefficient: type.coefficient,
    scoring: specs.scoring,
    evidenceFields: specs.fields,
  };

  // Validate everything up front — the transaction is all-or-nothing
  const prepared: {
    staffId: string;
    staffLabel: string;
    evidence: Prisma.InputJsonValue;
    computedValue: number;
    score: number;
    summary: string;
  }[] = [];
  const formSchema = await formSchemaOf(specs);
  for (const row of rows) {
    const parsed = formSchema.safeParse(row.evidence);
    if (!parsed.success) return { error: 'Невірні дані форми' };
    const { computedValue, score } = computeScore(scorable, parsed.data);
    const s = staffById.get(row.staffId)!;
    prepared.push({
      staffId: row.staffId,
      staffLabel: `${s.lastName} ${s.firstName} ${s.patronymic}`,
      evidence: parsed.data as Prisma.InputJsonValue,
      computedValue,
      score,
      summary: summarizeEvidence(specs.fields, parsed.data),
    });
  }

  const year = type.template.year;

  // Entity-first is the path where multiples arise: one журнал or one НДР is
  // entered once and fanned out, and a person may already hold a different one
  // under the same indicator. So a row is matched on its evidence, not on the
  // person — matching on the person would silently replace their other project.
  const saveAll = () =>
    db.$transaction(async (tx) => {
      for (const row of prepared) {
        const live = await tx.activity.findMany({
          where: {
            staffId: row.staffId,
            activityTypeId: type.id,
            year,
            status: { not: 'REMOVED' },
          },
          select: { id: true, score: true, evidence: true, multiplier: true },
        });
        // Re-running the same batch corrects its own rows rather than doubling
        // them; a different project for the same person becomes a new row.
        const existing = live.find(
          (a) => summarizeEvidence(specs.fields, a.evidence) === row.summary
        );

        // ADMIN's multiplier stays with the entry it was set on (owner, 2026-12-01)
        const finalScore = existing ? multiplied(row.score, existing.multiplier ?? 1) : row.score;
        const data = {
          evidence: row.evidence,
          computedValue: row.computedValue,
          score: finalScore,
          status: 'APPROVED' as const,
          submittedByRole: 'DIVISION' as const,
          approvedByUserId: session.user.id,
          approvedAt: new Date(),
        };

        if (existing) {
          await tx.activity.update({ where: { id: existing.id }, data });
          await tx.auditLog.create({
            data: {
              action: 'UPDATE',
              entity: 'Activity',
              entityId: existing.id,
              label: `${row.staffLabel} — ${type.label}`,
              userId: session.user.id,
              changes: diffChanges(
                {
                  score: existing.score,
                  evidence: summarizeEvidence(specs.fields, existing.evidence),
                },
                { score: finalScore, evidence: row.summary }
              ),
            },
          });
        } else {
          const created = await tx.activity.create({
            data: { staffId: row.staffId, activityTypeId: type.id, year, ...data },
          });
          await tx.auditLog.create({
            data: {
              action: 'CREATE',
              entity: 'Activity',
              entityId: created.id,
              label: `${row.staffLabel} — ${type.label}`,
              userId: session.user.id,
              changes: diffChanges(
                {},
                { year, score: row.score, status: 'APPROVED', evidence: row.summary }
              ),
            },
          });
        }
      }

      // One rollup for the whole batch instead of one per person: the batched
      // helper reads every participant's activities in a single query, which is
      // where the time went — a 100-row save measured 590 ms per-row against
      // 257 ms batched.
      await recomputeRatingEntries(
        tx,
        prepared.map((row) => row.staffId),
        year
      );
    });

  try {
    await saveAll();
  } catch (e) {
    if (!isUniqueViolation(e)) {
      return {
        error: parseDbError(
          e,
          'Не вдалося зберегти дані. Зміни не застосовано',
          'divisionData.batchUpsertDivisionActivity',
          { userId: session.user.id }
        ),
      };
    }
    try {
      await saveAll();
    } catch (retryError) {
      return {
        error: parseDbError(
          retryError,
          'Не вдалося зберегти дані. Зміни не застосовано',
          'divisionData.batchUpsertDivisionActivity',
          { userId: session.user.id }
        ),
      };
    }
  }

  revalidatePath('/division-data');
  return { success: true, saved: prepared.length };
}

/**
 * The members left in a group after one of them went: each gets the type's
 * points ÷ how many are left, computed again from their (shared) evidence. A
 * group of one is no longer a group. Returns the staff ids whose totals moved.
 */
async function resplitGroup(
  tx: Prisma.TransactionClient,
  groupId: string,
  goneId: string,
  type: {
    code: string;
    label: string;
    coefficient: number;
    evidenceFields: unknown;
    scoring: unknown;
  },
  userId: string
): Promise<string[]> {
  const rest = await tx.activity.findMany({
    where: { groupId, id: { not: goneId }, status: { not: 'REMOVED' } },
    select: { id: true, staffId: true, score: true, evidence: true, multiplier: true },
    orderBy: { createdAt: 'asc' },
  });
  if (rest.length === 0) return [];
  const specs = parseTypeSpecs(type);
  const { score: base } = computeScore(
    {
      code: type.code,
      coefficient: type.coefficient,
      scoring: specs.scoring,
      evidenceFields: specs.fields,
    },
    rest[0].evidence
  );
  for (const row of rest) {
    const score = memberScore(base, rest.length, row.multiplier ?? 1);
    await tx.activity.update({
      where: { id: row.id },
      data: { score, groupId: rest.length > 1 ? groupId : null },
    });
    await tx.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Activity',
        entityId: row.id,
        label: type.label,
        userId,
        changes: diffChanges(
          { score: row.score, groupSize: rest.length + 1 },
          { score, groupSize: rest.length }
        ),
      },
    });
  }
  return rest.map((r) => r.staffId);
}

export type SaveGroupActivityState =
  | { error: string }
  | { success: true; score: number; members: number };

/** Who holds a share of the group the edited entry belongs to (empty for none) */
async function groupStaffOf(activityId: string | undefined): Promise<Set<string>> {
  if (!activityId) return new Set();
  const edited = await db.activity.findUnique({
    where: { id: activityId },
    select: { groupId: true },
  });
  if (!edited?.groupId) return new Set();
  const rows = await db.activity.findMany({
    where: { groupId: edited.groupId, status: { not: 'REMOVED' } },
    select: { staffId: true },
  });
  return new Set(rows.map((r) => r.staffId));
}

type GroupSaveOutcome =
  | { gone: true }
  | { duplicate: string }
  | { cap: string }
  | { ok: true; score: number };

/** Most people one group may name — a curriculum is made by a handful */
const MAX_GROUP = 30;

/**
 * An indicator whose points are split among a development group (owner,
 * 2026-12-18 — rating 2.6, priced «балів / група розробників»). The editor
 * enters the work on ONE НПП's cell and names the other members; every member
 * gets the same record worth the points ÷ the number of members, and the
 * entries share `groupId`, so any later change re-splits all of them.
 *
 * `staffId` is the cell's person, `memberIds` the others. `activityId` names the
 * entry being edited — any member's — and with it its whole group. Members
 * taken off the list lose their entry; members added get one. All or nothing:
 * the first person who fails a check refuses the save, by name.
 */
export async function saveGroupActivity(
  staffId: string,
  activityTypeId: string,
  evidence: unknown,
  memberIds: string[],
  activityId?: string
): Promise<SaveGroupActivityState> {
  const session = await auth();
  if (!session) redirect('/login');

  if (new Set(memberIds).size !== memberIds.length) {
    return { error: 'Один НПП вказано декілька разів' };
  }
  const people = [staffId, ...memberIds.filter((id) => id !== staffId)];
  if (people.length > MAX_GROUP) return { error: `Не більше ${MAX_GROUP} учасників групи` };

  const type = await db.activityType.findUnique({
    where: { id: activityTypeId },
    select: {
      id: true,
      code: true,
      label: true,
      coefficient: true,
      inputSource: true,
      isActive: true,
      verifyingDivisionId: true,
      maxPerYear: true,
      splitsAmongGroup: true,
      evidenceFields: true,
      scoring: true,
      licencePositions: true,
      section: { select: { number: true, lockedAt: true } },
      template: { select: { year: true, isActive: true, status: true } },
    },
  });
  if (
    !type ||
    !type.isActive ||
    type.inputSource !== 'DIVISION_MANAGED' ||
    !type.verifyingDivisionId
  ) {
    return { error: 'Цей показник не вноситься відділом' };
  }
  if (!type.splitsAmongGroup) return { error: 'Цей показник не ділиться між учасниками групи' };
  if (!type.template.isActive || type.template.status !== 'OPEN') {
    return { error: 'Рейтинговий рік закрито' };
  }
  if (!(await canActForDivision(session.user, type.verifyingDivisionId))) {
    return { error: 'Недостатньо прав' };
  }
  const frozen = linkedRatingProblem(await freezeFor(session.user), type.licencePositions);
  if (frozen) return { error: frozen };
  const sectionLocked = sectionLockProblem(session.user.role, type.section);
  if (sectionLocked) return { error: sectionLocked };

  const staffList = await db.staff.findMany({
    where: { id: { in: people } },
    select: {
      id: true,
      isNpp: true,
      isExternalPartTimer: true,
      archivedAt: true,
      lastName: true,
      firstName: true,
      patronymic: true,
    },
  });
  const staffById = new Map(staffList.map((s) => [s.id, s]));
  const nameOf = (id: string) => {
    const s = staffById.get(id);
    return s ? `${s.lastName} ${s.firstName} ${s.patronymic}` : id;
  };
  // Somebody already in the group stays in it even if archived since (or made
  // an external part-timer): the grid cannot list them, and refusing would lock
  // the whole group, dropping them would delete their entry — a returning person
  // must find their history (.claude/rules/staff-profile.md). Only a NEW member must be on the roster.
  const already = await groupStaffOf(activityId);
  for (const id of people) {
    const s = staffById.get(id);
    if (!s) return { error: 'НПП не знайдено' };
    if (!s.isNpp) return { error: `${nameOf(id)} — не НПП` };
    if (already.has(id)) continue;
    if (s.isExternalPartTimer) return { error: `${nameOf(id)} — зовнішній сумісник` };
    if (s.archivedAt) return { error: `${nameOf(id)} — запис архівовано` };
  }

  let specs: ReturnType<typeof parseTypeSpecs>;
  try {
    specs = parseTypeSpecs(type);
  } catch (e) {
    logError('divisionData.parseSpecsGroup', e, { entityId: type.id, code: type.code });
    return { error: 'Невідомий показник' };
  }
  const fields = await formFieldsOf(specs.fields);
  const parsed = schemaForFields(fields, specs.scoring).safeParse(evidence);
  if (!parsed.success) return { error: 'Невірні дані форми' };

  const { computedValue, score: base } = computeScore(
    {
      code: type.code,
      coefficient: type.coefficient,
      scoring: specs.scoring,
      evidenceFields: fields,
    },
    parsed.data
  );
  const summary = summarizeEvidence(fields, parsed.data);
  const year = type.template.year;
  const size = people.length;

  const save = () =>
    db.$transaction(async (tx): Promise<GroupSaveOutcome> => {
      // ── Reads and checks first: nothing is written until all of them pass ──
      const live = await tx.activity.findMany({
        where: {
          staffId: { in: people },
          activityTypeId: type.id,
          year,
          status: { not: 'REMOVED' },
        },
        select: {
          id: true,
          staffId: true,
          score: true,
          evidence: true,
          multiplier: true,
          groupId: true,
        },
      });
      const edited = activityId ? live.find((a) => a.id === activityId) : undefined;
      if (activityId && !edited) return { gone: true };

      // The group as it stands — its members may include people taken off now
      const group = edited?.groupId
        ? await tx.activity.findMany({
            where: { groupId: edited.groupId, status: { not: 'REMOVED' } },
            select: {
              id: true,
              staffId: true,
              score: true,
              evidence: true,
              multiplier: true,
              groupId: true,
            },
          })
        : edited
          ? [edited]
          : [];
      const inGroup = new Set(group.map((g) => g.id));

      for (const id of people) {
        const mine = live.filter((a) => a.staffId === id && !inGroup.has(a.id));
        // The same work twice for one person is the double-click, or somebody
        // entered before the group was — either way it would pay twice
        if (mine.some((a) => summarizeEvidence(fields, a.evidence) === summary)) {
          return { duplicate: id };
        }
        const joining = !group.some((g) => g.staffId === id);
        if (joining && type.maxPerYear && mine.length >= type.maxPerYear) {
          return { cap: id };
        }
      }

      // ── Writes ──
      const groupId = size > 1 ? (edited?.groupId ?? crypto.randomUUID()) : null;
      const approval = {
        status: 'APPROVED' as const,
        submittedByRole: 'DIVISION' as const,
        approvedByUserId: session.user.id,
        approvedAt: new Date(),
      };
      const leaving = group.filter((g) => !people.includes(g.staffId));
      for (const g of leaving) {
        await tx.activity.delete({ where: { id: g.id } });
        await tx.auditLog.create({
          data: {
            action: 'DELETE',
            entity: 'Activity',
            entityId: g.id,
            label: type.label,
            userId: session.user.id,
            changes: diffChanges({ score: g.score, groupSize: group.length }, {}),
          },
        });
      }

      let ownScore = 0;
      for (const id of people) {
        const row = group.find((g) => g.staffId === id);
        const score = memberScore(base, size, row?.multiplier ?? 1);
        if (id === staffId) ownScore = score;
        const data = {
          evidence: parsed.data as Prisma.InputJsonValue,
          computedValue,
          score,
          groupId,
          ...approval,
        };
        if (row) {
          await tx.activity.update({ where: { id: row.id }, data });
          await tx.auditLog.create({
            data: {
              action: 'UPDATE',
              entity: 'Activity',
              entityId: row.id,
              label: `${nameOf(id)} — ${type.label}`,
              userId: session.user.id,
              changes: diffChanges(
                {
                  score: row.score,
                  evidence: summarizeEvidence(fields, row.evidence),
                  groupSize: group.length,
                },
                { score, evidence: summary, groupSize: size }
              ),
            },
          });
        } else {
          const created = await tx.activity.create({
            data: { staffId: id, activityTypeId: type.id, year, ...data },
          });
          await tx.auditLog.create({
            data: {
              action: 'CREATE',
              entity: 'Activity',
              entityId: created.id,
              label: `${nameOf(id)} — ${type.label}`,
              userId: session.user.id,
              changes: diffChanges(
                {},
                { year, score, status: 'APPROVED', evidence: summary, groupSize: size }
              ),
            },
          });
        }
      }

      await recomputeRatingEntries(tx, [...people, ...leaving.map((g) => g.staffId)], year);
      return { ok: true, score: ownScore };
    });

  let result: GroupSaveOutcome;
  try {
    result = await save();
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося зберегти дані. Зміни не застосовано',
        'divisionData.saveGroupActivity',
        { userId: session.user.id }
      ),
    };
  }

  if ('gone' in result) return { error: 'Запис уже видалено. Оновіть сторінку' };
  if ('duplicate' in result) {
    return {
      error:
        result.duplicate === staffId
          ? 'Такий самий запис уже додано'
          : `У ${nameOf(result.duplicate)} уже є такий самий запис`,
    };
  }
  if ('cap' in result) {
    return {
      error: `${nameOf(result.cap)}: не більше ${type.maxPerYear} записів цього показника на рік`,
    };
  }

  revalidatePath('/division-data');
  return { success: true, score: result.score, members: size };
}
