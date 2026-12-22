'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { hash } from 'bcryptjs';
import type { Session } from 'next-auth';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { staffUpdateSchema, type StaffUpdateSchema } from '@/validations/staff';
import {
  setPasswordSchema,
  changeRoleSchema,
  ratingInspectSchema,
  type SetPasswordSchema,
  type ChangeRoleSchema,
  type RatingInspectSchema,
} from '@/validations/account';
import { issueAndEmailLink, staffFullName } from '@/lib/mail/invite';
import { mailAllowance, retryMessage } from '@/lib/mail/allowance';
import { unlockEmail } from '@/lib/auth/throttle';
import { allowedSections, sectionListText } from '@/lib/rating/inspection';
import { diffChanges, type DiffValue } from '@/lib/audit';
import { activeYear } from '@/lib/queries/get-active-template';
import { syncEmploymentRate } from '@/lib/stake/employment-rate';
import { DEFAULT_LIMITS, PART_TIME_LIMITS } from '@/lib/stake/formula';
import {
  LimitRaiseNeeded,
  RateRefused,
  describeRaises,
  parseRateSeeds,
  seedAllocations,
  type LimitRaise,
  type RateSeed,
} from '@/lib/stake/seed-allocation';
import {
  canManageAccount,
  canManageEntity,
  canMutateStaffRecord,
  getEditorDivisionId,
  getDivisionFieldGrants,
  hasEntityPermission,
  requireAdmin,
  isEditorWritableField,
  isLastActiveAdmin,
  type AccountAction,
} from '@/lib/permissions';
import { ownEditableFields } from '@/lib/staff/profile-freeze';
import { freezeFor } from '@/lib/freeze/state';
import { formatStake } from '@/lib/stake/units';
import { parseDbError, isForeignKeyViolation } from '@/lib/db-error';
import { emailTaken, EMAIL_TAKEN_MESSAGE } from '@/lib/queries/email-taken';
import { logError } from '@/lib/log';
import { syncProfileDerived, PROFILE_DERIVED_STAFF_FIELDS } from '@/lib/rating/profile-derived';
import {
  ACADEMIC_STORED_SELECT,
  academicAuditValue,
  degreesOf,
  mirrorsForUpdate,
  storedAcademic,
} from '@/lib/staff/academic';
import {
  DIPLOMA_INCOMPLETE_MESSAGE,
  diplomaRefusal,
  prepareDiplomaScans,
  takeDiplomas,
  writeDiplomas,
} from '@/lib/staff/diplomas';
import { adminPostsConflict } from '@/lib/queries/scope';
import { CERTIFICATE_KINDS } from '@/lib/language-certificates/options';
import {
  applyCertificates,
  dropObjects,
  hasCertificateChanges,
  prepareCertificates,
  takeCertificates,
  type PreparedCertificate,
} from '@/lib/staff/language-certificates';
import type { AdminPosition, Prisma } from '@/lib/generated/prisma/client';

export type StaffArchiveState = { error: string } | { success: true; message: string };

/**
 * Take a person off the active roster without losing anything they did.
 *
 * This is the way a person leaves — hard delete is `deleteStaff`, ADMIN only,
 * for a record that should never have existed. Deleting a Staff row
 * cascades their activities and rating entries — closed years included — and
 * those numbers are final university records. Archiving covers the two cases
 * that actually happen: someone leaves (and may come back years later, to find
 * their history intact), and someone goes on декретна відпустка, where they must
 * drop out of the current rating while every past result stays.
 *
 * The STAFF DELETE entity permission governs it: same intent — removing a person
 * from the roster — with none of the loss.
 */
export async function archiveStaff(id: string, reason: string): Promise<StaffArchiveState> {
  const session = await auth();
  if (!session) redirect('/login');

  if (!(await canManageEntity(session.user, 'STAFF', 'DELETE')))
    return { error: 'Недостатньо прав' };

  // An editor holding STAFF DELETE could otherwise archive an admin — the
  // entity permission says they may take staff off the roster, not whom.
  const target = await db.staff.findUnique({
    where: { id },
    select: {
      id: true,
      role: true,
      archivedAt: true,
      lastName: true,
      firstName: true,
      patronymic: true,
    },
  });
  if (!target) return { error: 'Запис не знайдено' };
  if (!canMutateStaffRecord(session.user, target, { allowSelf: false })) {
    return { error: 'Недостатньо прав' };
  }
  if (target.archivedAt) return { error: 'Запис вже архівовано' };

  // Archiving blocks the login, so the last admin would lock the university out
  if (await isLastActiveAdmin(id)) {
    return { error: 'Це єдиний активний адміністратор — спочатку призначте іншого' };
  }

  const trimmedReason = reason.trim();
  if (trimmedReason.length > 500) return { error: 'Причина занадто довга (до 500 символів)' };

  let dbError: string | null = null;
  let headship: string[] = [];

  try {
    await db.$transaction(async (tx) => {
      const archivedAt = new Date();

      // tokenVersion: an archived account cannot sign in, and any session open
      // right now must end too — otherwise the person keeps working until it
      // expires on its own.
      await tx.staff.update({
        where: { id },
        data: {
          archivedAt,
          archiveReason: trimmedReason || null,
          tokenVersion: { increment: 1 },
        },
      });

      // **A завідувач or декан who leaves stops being one** (owner, 2026-10-07).
      // The кафедра kept pointing at an account that cannot sign in, its edit
      // page showed the person's id in place of a name (the head list offers
      // only people on the roster), and nobody held the post. The кафедра reads
      // «—» until ADMIN names somebody; restoring the person does not bring the
      // post back — the кафедра may have a new head by then.
      headship = await clearHeadship(tx, id, session.user.id);

      // The rating rows stay untouched on purpose: the person leaves the lists,
      // the history does not move. syncProfileDerived drops their derived rows
      // for the open year, so the current year stops counting them.
      await syncProfileDerived(tx, id);

      await tx.auditLog.create({
        data: {
          // **`DELETE`, not `UPDATE`** (owner, 2026-09-21: «archiving a person
          // should be considered destructive»). It writes a column rather than
          // removing a row, but archiving IS how a person is deleted here —
          // the doc comment above says so and `canManageEntity(…, 'STAFF',
          // 'DELETE')` is the permission that guards it.
          //
          // The audit log's own action filter is why this has to be the STORED
          // action and not just the rendered label: `where: { action }` reads
          // this column, so while it said `UPDATE`, asking the log for
          // «Видалено» returned every deletion in the app except the one that
          // matters most. `describeAudit` still refines it to «Архівовано»,
          // and still reads the old `UPDATE` rows correctly.
          action: 'DELETE',
          entity: 'Staff',
          entityId: id,
          label: staffFullName(target),
          userId: session.user.id,
          changes: diffChanges(
            { archivedAt: null, archiveReason: null },
            { archivedAt: archivedAt.toISOString(), archiveReason: trimmedReason || null }
          ),
        },
      });
    });
  } catch (e) {
    dbError = parseDbError(
      e,
      'Не вдалося архівувати запис. Зміни не застосовано',
      'staff.archiveStaff',
      {
        userId: session.user.id,
      }
    );
  }

  if (dbError) return { error: dbError };
  revalidatePath('/staff');
  revalidatePath(`/staff/${id}`);
  if (headship.length > 0) {
    revalidatePath('/departments');
    revalidatePath('/faculties');
  }
  return {
    success: true,
    message: headship.length
      ? `Запис архівовано. Без керівника: ${headship.join(', ')}`
      : 'Запис архівовано',
  };
}

/**
 * Takes the person off every кафедра they head and every факультет they lead,
 * with an audit entry for each — the change is to the кафедра, so it is filed
 * under it. Returns what was left without a head, for the archive message.
 */
async function clearHeadship(
  tx: Prisma.TransactionClient,
  staffId: string,
  userId: string
): Promise<string[]> {
  const [departments, faculties, deputyships] = await Promise.all([
    tx.department.findMany({ where: { headId: staffId }, select: { id: true, name: true } }),
    tx.faculty.findMany({ where: { deanId: staffId }, select: { id: true, name: true } }),
    tx.department.findMany({
      where: { scienceDeputyId: staffId },
      select: { id: true, name: true },
    }),
  ]);
  // Заступник з наукової роботи (2026-10-21): cleared like a headship, but not
  // named in the message — a кафедра without one still has its завідувач.
  for (const d of deputyships) {
    await tx.department.update({ where: { id: d.id }, data: { scienceDeputyId: null } });
    await tx.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Department',
        entityId: d.id,
        label: d.name,
        userId,
        changes: diffChanges({ scienceDeputyId: staffId }, { scienceDeputyId: null }),
      },
    });
  }
  for (const d of departments) {
    await tx.department.update({ where: { id: d.id }, data: { headId: null } });
    await tx.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Department',
        entityId: d.id,
        label: d.name,
        userId,
        changes: diffChanges({ headId: staffId }, { headId: null }),
      },
    });
  }
  for (const f of faculties) {
    await tx.faculty.update({ where: { id: f.id }, data: { deanId: null } });
    await tx.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Faculty',
        entityId: f.id,
        label: f.name,
        userId,
        changes: diffChanges({ deanId: staffId }, { deanId: null }),
      },
    });
  }
  return [...departments, ...faculties].map((x) => `«${x.name}»`);
}

/** Back onto the roster: the login works again and the current year counts them */
export async function restoreStaff(id: string): Promise<StaffArchiveState> {
  const session = await auth();
  if (!session) redirect('/login');

  if (!(await canManageEntity(session.user, 'STAFF', 'DELETE')))
    return { error: 'Недостатньо прав' };

  const target = await db.staff.findUnique({
    where: { id },
    select: {
      id: true,
      role: true,
      archivedAt: true,
      archiveReason: true,
      lastName: true,
      firstName: true,
      patronymic: true,
    },
  });
  if (!target) return { error: 'Запис не знайдено' };
  if (!canMutateStaffRecord(session.user, target, { allowSelf: false })) {
    return { error: 'Недостатньо прав' };
  }
  const archivedAt = target.archivedAt;
  if (!archivedAt) return { error: 'Запис не архівовано' };

  let dbError: string | null = null;

  try {
    await db.$transaction(async (tx) => {
      await tx.staff.update({
        where: { id },
        data: { archivedAt: null, archiveReason: null },
      });

      // Refill the derived indicators the archive dropped, so a returning
      // person's стаж, звання and посада count in the open year again.
      await syncProfileDerived(tx, id);

      await tx.auditLog.create({
        data: {
          // The other half of the pair above: if archiving is the deletion,
          // restoring is the creation. Filtering «Створено» should find the
          // moment somebody came back.
          action: 'CREATE',
          entity: 'Staff',
          entityId: id,
          label: staffFullName(target),
          userId: session.user.id,
          changes: diffChanges(
            {
              archivedAt: archivedAt.toISOString(),
              archiveReason: target.archiveReason,
            },
            { archivedAt: null, archiveReason: null }
          ),
        },
      });
    });
  } catch (e) {
    dbError = parseDbError(
      e,
      'Не вдалося відновити запис. Зміни не застосовано',
      'staff.restoreStaff',
      {
        userId: session.user.id,
      }
    );
  }

  if (dbError) return { error: dbError };
  revalidatePath('/staff');
  revalidatePath(`/staff/${id}`);
  return { success: true, message: 'Запис відновлено' };
}

/**
 * Remove a person's row outright, with everything that hangs off it: their
 * activities, rating entries — closed years included — plans, claims and records.
 *
 * **ADMIN only, only from the archive, only by hand** (owner, 2026-10-08,
 * softening «a person is never deleted»). Two layers on purpose: archiving is the
 * bin, and it loses nothing; this is emptying it. A person who is still active
 * cannot be deleted in one click, so a wrong click costs a restore, not their
 * history. Archiving stays the answer for somebody who left or is on leave; this
 * is for a record that should never have existed. A duplicate is the case that
 * made it necessary: the archived twin still holds the email, so the address
 * stays taken and the sign-in stays ambiguous.
 *
 * Deliberately NOT behind the STAFF DELETE entity permission, which still means
 * «archive»: it is the one action in this file that loses data nobody can bring
 * back, so an editor's division grant does not reach it.
 */
export async function deleteStaff(id: string): Promise<StaffArchiveState> {
  const session = await auth();
  if (!session) redirect('/login');

  if (session.user.role !== 'ADMIN') return { error: 'Недостатньо прав' };
  // Nobody removes themselves — the same rule as archiving
  if (session.user.staffId === id) return { error: 'Недостатньо прав' };

  const target = await db.staff.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      archivedAt: true,
      lastName: true,
      firstName: true,
      patronymic: true,
    },
  });
  if (!target) return { error: 'Запис не знайдено' };

  // The bin first. This also settles the last-admin question: archiving refuses
  // the last active admin, so whoever is archived is never the one holding the
  // university's only working login.
  if (!target.archivedAt) {
    return { error: 'Спершу архівуйте запис — видалити можна лише з архіву' };
  }

  let dbError: string | null = null;
  let headship: string[] = [];

  try {
    await db.$transaction(async (tx) => {
      // The foreign key would null `headId` / `deanId` by itself, but silently:
      // the кафедра's own audit log would not say it lost its head.
      headship = await clearHeadship(tx, id, session.user.id);

      // Before the delete, and carrying the address: once the row is gone the
      // log is the only place that says WHICH of two same-named people went.
      await tx.auditLog.create({
        data: {
          action: 'DELETE',
          entity: 'Staff',
          entityId: id,
          label: staffFullName(target),
          userId: session.user.id,
          changes: diffChanges({ email: target.email }, { email: null }),
        },
      });

      await tx.staff.delete({ where: { id } });
    });
  } catch (e) {
    dbError = isForeignKeyViolation(e)
      ? // `ScienceWork.createdBy` and `ScienceRecordFile.uploadedBy` are required
        // relations with no cascade: deleting their author would leave
        // co-authors' records pointing at nobody.
        'Видалити не вдалося: за цією людиною закріплені наукові роботи чи файли. Запис залишається в архіві'
      : parseDbError(e, 'Не вдалося видалити запис. Зміни не застосовано', 'staff.deleteStaff', {
          userId: session.user.id,
        });
  }

  if (dbError) return { error: dbError };
  revalidatePath('/staff');
  revalidatePath('/dashboard');
  if (headship.length > 0) {
    revalidatePath('/departments');
    revalidatePath('/faculties');
  }
  return {
    success: true,
    message: headship.length
      ? `Запис видалено. Без керівника: ${headship.join(', ')}`
      : 'Запис видалено',
  };
}

export type StaffUpdateState =
  | { error: string; field?: 'email' }
  | { success: true }
  /** A ставка above somebody's Макс: nothing was saved, the form asks and re-sends */
  | { confirmRaise: LimitRaise[] };

export async function updateStaff(
  id: string,
  data: StaffUpdateSchema,
  /**
   * A ставка per кафедра, as typed — `{ [departmentId]: '0,75' }`.
   *
   * Only ever ADDS: `seedAllocations` skips any кафедра where this person
   * already has an allocation, so an ADMIN editing a profile cannot reach a
   * number the завідувач decided. The form disables those boxes too, but the
   * guarantee is here, where it cannot be got around.
   */
  options?: {
    rates?: Record<string, string>;
    /** They agreed that a ceiling moves up to meet a typed ставка */
    confirmRaise?: boolean;
  }
): Promise<StaffUpdateState> {
  const session = await auth();
  if (!session) redirect('/login');

  const role = session.user.role;
  const isAdmin = role === 'ADMIN';
  const isOwnProfile = role === 'USER' && session.user.staffId === id;

  if (!isAdmin && !isOwnProfile && role !== 'EDITOR') {
    return { error: 'Недостатньо прав' };
  }

  // Which fields an editor may write is decided further down by their grants;
  // whose record they may write is decided here, before anything is parsed.
  const target = await db.staff.findUnique({
    where: { id },
    select: { id: true, role: true, isNpp: true },
  });
  if (!target) return { error: 'Запис не знайдено' };
  if (!canMutateStaffRecord(session.user, target)) return { error: 'Недостатньо прав' };

  const parsed = staffUpdateSchema.safeParse(data);
  if (!parsed.success) return { error: 'Невірні дані' };

  // `employmentRate` is dropped on the way in, whoever is saving (2026-08-24).
  // It is no longer a field anybody types on this form: `saveDistribution`
  // writes it, as the sum across every кафедра that pays this person, and the
  // edit page shows that number rather than asking for it. Leaving it in the
  // payload would let a profile save overwrite — or with an empty form field,
  // NULL out — a ставка two heads had agreed. It is still accepted when a
  // person is CREATED, where no distribution exists yet to supply it.
  const { partTimeDepartmentIds, employmentRate: _ignored, ...parsedFields } = parsed.data;

  // Only what was actually SENT (2026-10-06). The schema fills every field it
  // knows — an absent badge list becomes [] — so a form that does not carry a
  // field (an old open tab, a narrower form) would otherwise empty it.
  const sent = new Set(Object.keys((data ?? {}) as object));
  const fields = Object.fromEntries(
    Object.entries(parsedFields).filter(([key]) => sent.has(key))
  ) as Partial<typeof parsedFields>;

  // ADMIN only, like the figure itself. An editor's typed rates are dropped
  // rather than refused — they are never shown the fields that produce them.
  const seeded = isAdmin ? parseRateSeeds(options?.rates) : { seeds: [] as RateSeed[] };
  if ('error' in seeded) return { error: seeded.error };
  const seedYear = seeded.seeds.length > 0 ? await activeYear() : null;
  if (seeded.seeds.length > 0 && seedYear === null) {
    return { error: 'Немає активного рейтингового року — ставку зараз не зберегти' };
  }

  let updateData: Record<string, unknown> = {};

  // Сумісництво is not a column on Staff, so it is not in `updateData` and
  // needs its own permission. Grantable since 2026-08-26 (owner): putting
  // somebody on a second кафедра is structure. It looked like money because it
  // decides who appears in that кафедра's ставка grid — but the money guards
  // itself, `employmentRate` being confidential and grantable to nobody and
  // `/stakes/[id]` refusing anyone who is not ADMIN, a head or a декан.
  let canWritePartTime = isAdmin;

  if (isAdmin) {
    updateData = { ...fields };
  } else if (role === 'EDITOR') {
    const divisionId = await getEditorDivisionId(session.user.staffId);
    if (!divisionId) return { error: 'Недостатньо прав' };
    if (!(await hasEntityPermission(divisionId, 'STAFF', 'UPDATE')))
      return { error: 'Недостатньо прав' };

    const allowed = await getDivisionFieldGrants(divisionId);
    canWritePartTime = allowed.has('partTimeDepartmentIds');
    for (const [key, val] of Object.entries(fields)) {
      if (allowed.has(key) && isEditorWritableField(key)) updateData[key] = val;
    }
  } else {
    const editable = ownEditableFields(await freezeFor(session.user));
    for (const [key, val] of Object.entries(fields)) {
      if (editable.has(key)) updateData[key] = val;
    }
  }

  // The language certificates (owner, 2026-10-14) are rows of their own, not
  // Staff columns — so, like сумісництво, they are lifted out of `updateData`
  // AFTER the permission filter above has decided who may write which (ADMIN
  // both, the person their own, an editor only with the grant). Only an НПП has
  // them: for an administrative record they are dropped, not refused.
  const certificates = takeCertificates(updateData);
  const isNppAfter = typeof updateData.isNpp === 'boolean' ? updateData.isNpp : target.isNpp;
  if (!isNppAfter) {
    for (const kind of CERTIFICATE_KINDS) delete certificates[kind];
  }
  const certificatesSent = hasCertificateChanges(certificates);

  // «Освіта» is `Diploma` rows (owner, 2026-10-15), lifted out the same way and
  // for the same reason: AFTER the permission filter, which still knows the list
  // as the `degrees` field grant. Undefined = not sent, the rows stay.
  const diplomas = takeDiplomas(updateData);

  // An editor whose division holds no usable field grants would otherwise get
  // an empty UPDATE, an empty audit row, and a «Збережено» for nothing saved.
  //
  // Сумісництво is checked beside it rather than counted in it: it is a join
  // table, never a key of `updateData`, so a division granted ONLY that field
  // would be told it may edit nothing — which is the opposite of the grant. The
  // certificates are the same case.
  if (
    Object.keys(updateData).length === 0 &&
    !canWritePartTime &&
    !certificatesSent &&
    diplomas === undefined
  ) {
    return { error: 'Немає полів, доступних для редагування' };
  }

  // The address, in any case, against everybody else's. `parsed.data.email` is
  // already folded; the STORED one may still carry capitals from before.
  //
  // Same address in another case is no change, so it is not written: saving a
  // phone number used to rewrite an address nobody had touched and file it in
  // the audit log as the admin's edit (2026-08-31). Folding the schema would
  // bring that back without this.
  if (typeof updateData.email === 'string') {
    const current = await db.staff.findUnique({ where: { id }, select: { email: true } });
    if (current?.email && current.email.toLowerCase() === updateData.email) {
      delete updateData.email;
    } else if (await emailTaken(updateData.email, id)) {
      return { error: EMAIL_TAKEN_MESSAGE, field: 'email' };
    }
  }

  // One leading post at most, a headship counted (owner, 2026-10-06).
  if (Array.isArray(updateData.adminPositions)) {
    const conflict = await adminPostsConflict(id, updateData.adminPositions as AdminPosition[]);
    if (conflict) return { error: conflict };
  }

  // A new or changed diploma must be complete (owner, 2026-10-15); the popup
  // refuses the same, this is the guard.
  if (await diplomaRefusal(id, diplomas)) return { error: DIPLOMA_INCOMPLETE_MESSAGE };

  // The scans are verified from their stored bytes BEFORE the transaction; a
  // refusal has already dropped its object. A save that then FAILS leaves the
  // staged scan where it is — the form still holds its key, and the retry (or the
  // «підвищити максимум» re-send) must find it.
  let prepared: PreparedCertificate[] = [];
  if (certificatesSent) {
    const result = await prepareCertificates({
      staffId: id,
      userId: session.user.id,
      changes: certificates,
      scope: 'staff.updateStaff',
    });
    if ('error' in result) return { error: result.error };
    prepared = result.prepared;
  }
  // A diploma scan, checked the same way (owner, 2026-10-27).
  const scans = await prepareDiplomaScans({
    staffId: id,
    userId: session.user.id,
    records: diplomas,
    scope: 'staff.updateStaff',
  });
  if ('error' in scans) return { error: scans.error };
  // Set by the transaction: R2 objects a replaced or removed scan leaves behind.
  let orphaned: string[] = [];

  let dbError: string | null = null;
  // Every ceiling this save moved, for the audit entry — filled by the cleanup
  // below and by `seedAllocations`
  const raised: LimitRaise[] = [];

  try {
    await db.$transaction(async (tx) => {
      const existing = await tx.staff.findUnique({
        where: { id },
        select: {
          lastName: true,
          firstName: true,
          patronymic: true,
          email: true,
          phone: true,
          isNpp: true,
          employmentRate: true,
          // Every editable academic column (2026-10-06). A writable column
          // missing here reads as null before every save — an existing value
          // logs a phantom «— → …» and clearing one logs nothing (2026-08-28).
          ...ACADEMIC_STORED_SELECT,
          wosUrl: true,
          wosCitationCount: true,
          scopusUrl: true,
          scopusCitationCount: true,
          googleScholarUrl: true,
          googleScholarCitationCount: true,
          orcidId: true,
          departmentId: true,
          divisionId: true,
          // Not a scalar, so `diffChanges` cannot see it — and сумісництво is
          // written further down, outside `updateData`. Without this an edit
          // that only moved somebody's additional кафедра produced an audit row
          // with an EMPTY «Зміни» column: you could see that something changed
          // and never what (2026-08-24).
          partTimeDepartments: {
            // The id as well as the name: the name is for the audit diff, the id
            // decides whether a placement kept its kind — see the allocation
            // cleanup below.
            select: { departmentId: true, department: { select: { name: true } } },
          },
        },
      });

      // `DiffValue` rather than a primitive cast, so a Date column stays a Date
      // all the way into `diffChanges`, which normalises both sides. The old
      // cast claimed `degreeDefenceDate` was a string on both sides and it was
      // a Date on both — two objects that are never `!==`-equal.
      //
      // Badge lists and degree keys go through `academicAuditValue`, so the log
      // reads «Заслужений вчитель», not a key nor an array it cannot diff.
      const beforeFiltered: Record<string, DiffValue> = {};
      const afterFiltered: Record<string, DiffValue> = {};
      for (const key of Object.keys(updateData)) {
        const stored = (existing as Record<string, unknown> | null)?.[key] ?? null;
        beforeFiltered[key] = academicAuditValue(key, stored);
        afterFiltered[key] = academicAuditValue(key, updateData[key]);
      }
      if (diplomas) {
        beforeFiltered.degrees = academicAuditValue('degrees', degreesOf(existing));
        afterFiltered.degrees = academicAuditValue('degrees', diplomas);
      }
      const changes = diffChanges(beforeFiltered, afterFiltered);

      // The old columns the rating still reads (2026-10-06), derived AFTER the
      // diff — bookkeeping, not a change anybody made — and before the write,
      // so the re-score below sees them.
      const mirrors = mirrorsForUpdate(
        storedAcademic(existing as Record<string, unknown> | null),
        diplomas ? { ...updateData, degrees: diplomas } : updateData
      );
      if (mirrors) Object.assign(updateData, mirrors);

      // Сумісництво, as кафедра NAMES rather than ids: the audit is read by a
      // person, and «Кафедра екології → —» says what a pair of cuids does not.
      // Only ADMIN can change it, so only ADMIN's saves are compared.
      if (canWritePartTime) {
        const departmentNames = async (ids: readonly string[]) =>
          ids.length === 0
            ? null
            : (
                await tx.department.findMany({
                  where: { id: { in: [...ids] } },
                  select: { name: true },
                  orderBy: { name: 'asc' },
                })
              )
                .map((d) => d.name)
                .join(', ') || null;

        const before =
          existing?.partTimeDepartments
            .map((p) => p.department.name)
            .sort((a, b) => a.localeCompare(b, 'uk'))
            .join(', ') || null;
        const after = await departmentNames(partTimeDepartmentIds);
        if (before !== after) changes.partTimeDepartmentIds = { from: before, to: after };
      }

      await tx.staff.update({ where: { id }, data: updateData });
      const written = diplomas ? await writeDiplomas(tx, id, diplomas, scans.verified) : null;
      if (written?.scans) changes.diplomaScans = written.scans;

      const appliedCertificates = await applyCertificates(tx, id, prepared);
      Object.assign(changes, appliedCertificates.changes);
      orphaned = [...appliedCertificates.orphaned, ...(written?.orphaned ?? [])];

      // Profile is the source of truth for derived rating indicators — re-sync
      // when any feeding field (or the НПП flag itself) was touched.
      const touchesDerived = Object.keys(updateData).some(
        (key) =>
          key === 'isNpp' ||
          key === 'isExternalPartTimer' ||
          (PROFILE_DERIVED_STAFF_FIELDS as readonly string[]).includes(key)
      );
      if (touchesDerived) await syncProfileDerived(tx, id);

      if (canWritePartTime) {
        await tx.staffDepartment.deleteMany({ where: { staffId: id } });
        if (partTimeDepartmentIds.length > 0) {
          await tx.staffDepartment.createMany({
            data: partTimeDepartmentIds.map((deptId) => ({ staffId: id, departmentId: deptId })),
            skipDuplicates: true,
          });
        }
      }

      {
        // ── A кафедра they left stops paying them, now ──
        //
        // Removing сумісництво used to delete the `StaffDepartment` row and
        // nothing else, so the `StakeAllocation` its завідувач had made
        // survived: the кафедра went on paying somebody who was no longer on
        // it, and their «Ставка» still counted it (2026-08-24, reported from
        // the screen). Deliberate that it is silent — it is in the audit log,
        // and «off the кафедра» and «paid by the кафедра» must not disagree.
        //
        // Scoped to the кафедри whose placement is unchanged — same кафедра AND
        // same kind. Leaving one and changing status on it are the same event
        // as far as the number is concerned: the bounds that produced it are
        // gone either way.
        //
        // Keying on «left the кафедра» alone was not enough (owner, 2026-08-26,
        // seen on screen). Somebody full-time on a кафедра was moved to
        // сумісник on the SAME кафедра; it stayed in `keeps`, and the 0,50 its
        // head had agreed survived under a 0,25 сумісник ceiling — «Ставка»
        // and «Макс» disagreeing on one row, which is the disagreement this
        // whole cleanup exists to prevent.
        //
        // ── Keyed on the PLACEMENT changing, not on who may write сумісництво
        //    (2026-08-27) ──
        //
        // This whole block used to sit inside `if (canWritePartTime)`, which
        // answers a different question: «may this person edit the join table».
        // `departmentId` is a separate grant (see `ALLOWED_FIELD_NAMES`), so a
        // division holding only that one moved somebody's main кафедра and the
        // cleanup never ran — the кафедра they left went on paying them, kept
        // their Мін/Макс, and `employmentRate` was never recomputed. Exactly
        // the bug the 2026-08-24 note above describes, reachable by a different
        // door.
        const primaryBefore = existing?.departmentId ?? null;
        const primaryAfter =
          updateData.departmentId === undefined
            ? primaryBefore
            : ((updateData.departmentId as string | null) ?? null);
        const partTimeBefore = new Set(
          (existing?.partTimeDepartments ?? []).map((p) => p.departmentId)
        );
        // Untouched when this caller may not write it — the join table still
        // holds whatever it held, so those кафедри are all still theirs.
        const partTimeAfter = canWritePartTime ? partTimeDepartmentIds : [...partTimeBefore];

        const keeps = [
          ...(primaryAfter !== null && primaryAfter === primaryBefore ? [primaryAfter] : []),
          ...partTimeAfter.filter((d) => partTimeBefore.has(d)),
        ].filter((d) => d.length > 0);

        // Every кафедра they are on AFTER this save, whatever its kind. A
        // кафедра whose kind CHANGED is in here but not in `keeps`: the person
        // is still there, so the head's ставка stays (owner, 2026-10-08).
        const stillOn = [...(primaryAfter !== null ? [primaryAfter] : []), ...partTimeAfter].filter(
          (d) => d.length > 0
        );
        const changedKind = stillOn.filter(
          (d) => !keeps.includes(d) && (d === primaryBefore || partTimeBefore.has(d))
        );

        // Runs on EVERY save, not only when something moved. `stillOn` spares
        // every кафедра the person is still on, so an unchanged save deletes
        // nothing — but it does sweep up an allocation on a кафедра they are no
        // longer on, whatever put it there. That self-healing is deliberate and
        // is what the «spares a placement whose kind did not change» tests
        // pin down; skipping the block to save two queries would quietly
        // remove it.
        //
        // **Keyed on being LEFT, no longer on changing kind.** Until 2026-10-08
        // flipping «Основне» deleted the ставка too — so somebody who only had
        // the switch turned off, or whose main кафедра was swapped with the
        // additional one, lost their rate without a word (reported from
        // production). The head's decision is not undone by a switch; the
        // ceiling is adjusted to it below instead.
        const year = await activeYear();
        if (year !== null) {
          const removed = await tx.stakeAllocation.deleteMany({
            where: {
              staffId: id,
              distribution: { year, departmentId: { notIn: stillOn } },
            },
          });
          // Only when something actually went: the sum is unchanged otherwise,
          // and this writes to `Staff` inside a transaction that has just
          // written to it.
          if (removed.count > 0) await syncEmploymentRate(tx, [id], year);

          // The bounds go the same way as the number they bounded. A Макс of
          // 1,00 typed while somebody was full-time survived their move to
          // сумісник and overrode the 0,10–0,25 fallback, so a part-time post
          // carried a full-time ceiling (owner, 2026-08-26). An explicit row
          // beats the fallback by design — which is exactly why a stale one is
          // worse here than no row at all.
          await tx.staffStakeLimits.deleteMany({
            where: { staffId: id, year, departmentId: { notIn: keeps } },
          });

          // …and then the ceiling meets the rate that was KEPT. A 0,50 agreed
          // while somebody was full-time cannot sit under the 0,25 an
          // additional кафедра defaults to, or «Ставка» and «Макс» disagree on
          // one row — the very thing the old delete was there to prevent. So
          // the stale bound is gone (above) and exactly enough of a new one is
          // written, never more than the rate needs. Only ever upwards: a rate
          // that fits writes nothing.
          if (changedKind.length > 0) {
            const keptRates = await tx.stakeAllocation.findMany({
              where: {
                staffId: id,
                distribution: { year, departmentId: { in: changedKind } },
              },
              select: {
                proposedHundredths: true,
                distribution: { select: { departmentId: true } },
              },
            });
            const names = new Map(
              (
                await tx.department.findMany({
                  where: { id: { in: changedKind } },
                  select: { id: true, name: true },
                })
              ).map((d) => [d.id, d.name])
            );
            for (const { proposedHundredths, distribution } of keptRates) {
              const departmentId = distribution.departmentId;
              const fallback = departmentId === primaryAfter ? DEFAULT_LIMITS : PART_TIME_LIMITS;
              if (proposedHundredths <= fallback.maxHundredths) continue;

              await tx.staffStakeLimits.upsert({
                where: { staffId_departmentId_year: { staffId: id, departmentId, year } },
                update: { maxHundredths: proposedHundredths },
                create: {
                  staffId: id,
                  departmentId,
                  year,
                  minHundredths: fallback.minHundredths,
                  maxHundredths: proposedHundredths,
                },
              });
              raised.push({
                departmentId,
                departmentName: names.get(departmentId) ?? departmentId,
                fromHundredths: fallback.maxHundredths,
                toHundredths: proposedHundredths,
              });
            }
          }
        }
      }

      // After the sweep above, so a кафедра being left and re-entered in one
      // save is seeded rather than seeded-then-deleted.
      if (seedYear !== null) {
        const refusal = await seedAllocations(tx, id, seeded.seeds, seedYear, {
          raiseLimits: options?.confirmRaise === true,
          raised,
        });
        if (refusal) throw new RateRefused(refusal);
      }

      // A ставка seeded from this form is a change, and `seedAllocations` logs
      // nothing of its own — so without this an ADMIN who set one and touched
      // nothing else left an entry that said «Оновлено» over an empty diff.
      //
      // The SUBMITTED seeds, which is what the form can produce: `seedAllocations`
      // only ever adds, and the form disables the boxes for a кафедра that
      // already has an allocation, so what was sent is what was written.
      if (seeded.seeds.length > 0) {
        const named = await tx.department.findMany({
          where: { id: { in: seeded.seeds.map((r) => r.departmentId) } },
          select: { id: true, name: true },
        });
        const byId = new Map(named.map((d) => [d.id, d.name]));
        changes.seededRates = {
          from: null,
          to: seeded.seeds
            .map(
              (r) => `${byId.get(r.departmentId) ?? r.departmentId} — ${formatStake(r.hundredths)}`
            )
            .join('; '),
        };
      }

      // Every ceiling that moved — a typed ставка above it, or a kept ставка that
      // no longer fitted after a kind change. Nothing else writes it down.
      if (raised.length > 0) changes.raisedLimits = { from: null, to: describeRaises(raised) };

      // **Re-saving a form without touching anything leaves no entry at all**,
      // ADMIN included (owner, 2026-09-21: «what was the change for her?» over a
      // row whose diff was «—»).
      //
      // The `&& !isAdmin` that used to be here had a reason and it expired: the
      // carve-out was «they may have edited the part-time departments, which
      // the field diff does not cover», and the diff covers them a hundred
      // lines above now. What was left was a rule that logged ADMIN doing
      // nothing.
      if (Object.keys(changes).length === 0) return;

      await tx.auditLog.create({
        data: {
          action: 'UPDATE',
          entity: 'Staff',
          entityId: id,
          label: existing
            ? `${existing.lastName} ${existing.firstName} ${existing.patronymic}`
            : undefined,
          userId: session.user.id,
          changes,
        },
      });
    });
  } catch (e) {
    // A refused ставка is the person doing what the rules forbid, not a defect:
    // it carries its own sentence and must not be logged as a stack.
    if (e instanceof RateRefused) return { error: e.message };
    // Rolled back whole. Ask, and let the form send the same save again.
    if (e instanceof LimitRaiseNeeded) return { confirmRaise: e.raises };
    dbError = parseDbError(e, 'Не вдалося зберегти. Зміни не застосовано', 'staff.updateStaff', {
      userId: session.user.id,
    });
  }

  if (dbError) return { error: dbError };

  // After the commit, never inside it: a save the person saw succeed must not
  // roll back because R2 was slow to delete.
  await dropObjects('staff.updateStaff', orphaned, { userId: session.user.id, entityId: id });
  return { success: true };
}

// ─── Account actions (ADMIN, or an EDITOR whose division holds the switch) ───

export type AccountActionState = { error: string } | { success: true; message?: string };

const ARCHIVED_ACCOUNT_ERROR =
  'Обліковий запис архівованої людини змінювати не можна. Спершу відновіть її';

/**
 * ADMIN, or an EDITOR whose division holds the switch for this action AND who
 * is acting on a USER record (`canManageAccount`). A missing person answers
 * «Недостатньо прав» to a non-admin so the answer does not reveal whether the
 * id exists.
 */
async function authorizeAccountAction(
  id: string,
  action: AccountAction
): Promise<{ error: string } | { session: Session }> {
  const session = await auth();
  if (!session) redirect('/login');

  const found = await db.staff.findUnique({
    where: { id },
    select: { id: true, role: true, archivedAt: true },
  });
  if (!found) {
    return {
      error: session.user.role === 'ADMIN' ? 'Запис не знайдено' : 'Недостатньо прав',
    } as const;
  }
  // Rights first, WITHOUT the archive: somebody with no rights over this person
  // must not learn from the answer that the person is archived.
  const target = { id: found.id, role: found.role };
  if (!(await canManageAccount(session.user, target, action))) {
    return { error: 'Недостатньо прав' } as const;
  }
  // Owner, 2026-10-12: no credential action on an archived person, ADMIN
  // included. Before any mail, hash or write.
  if (found.archivedAt) return { error: ARCHIVED_ACCOUNT_ERROR } as const;
  return { session } as const;
}

/** ADMIN sends freely; everyone else is held to the per-person allowance. */
async function mailBlocked(
  session: { user: { role: string } },
  id: string
): Promise<string | null> {
  if (session.user.role === 'ADMIN') return null;
  const allowance = await mailAllowance(id);
  return allowance.ok ? null : retryMessage(allowance.retryAt);
}

// Invite (or re-invite) a not-yet-activated person: new token + email
export async function sendInvite(id: string): Promise<AccountActionState> {
  const gate = await authorizeAccountAction(id, 'invite');
  if ('error' in gate) return { error: gate.error };
  const { session } = gate;

  const staff = await db.staff.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      lastName: true,
      firstName: true,
      patronymic: true,
      passwordHash: true,
    },
  });
  if (!staff) return { error: 'Запис не знайдено' };
  if (staff.passwordHash) return { error: 'Обліковий запис вже активовано' };

  const blocked = await mailBlocked(session, id);
  if (blocked) return { error: blocked };

  try {
    await issueAndEmailLink(staff, 'invite');
  } catch (e) {
    // «Перевірте налаштування пошти» is the right thing to say and useless to
    // act on — the reason SMTP refused only exists here.
    logError('staff.sendInvite', e, { userId: session.user.id, entityId: id });
    return { error: 'Не вдалося надіслати лист. Перевірте налаштування пошти' };
  }

  // Only now that the mail was accepted. The letter is away, so a failed audit
  // write is logged rather than reported as a failed invite.
  try {
    await db.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Staff',
        entityId: id,
        label: `${staffFullName(staff)} — запрошення надіслано`,
        userId: session.user.id,
      },
    });
  } catch (e) {
    logError('staff.sendInvite.audit', e, { userId: session.user.id, entityId: id });
  }

  revalidatePath(`/staff/${id}`);
  return { success: true, message: 'Запрошення надіслано' };
}

// Reset password: clear the hash (deactivates), kill sessions, email a new link
export async function resetPassword(id: string): Promise<AccountActionState> {
  const gate = await authorizeAccountAction(id, 'password');
  if ('error' in gate) return { error: gate.error };
  const { session } = gate;

  const staff = await db.staff.findUnique({
    where: { id },
    select: { id: true, email: true, lastName: true, firstName: true, patronymic: true },
  });
  if (!staff) return { error: 'Запис не знайдено' };

  const blocked = await mailBlocked(session, id);
  if (blocked) return { error: blocked };

  // Mail first, deactivate second: the reset clears the password, so doing it
  // before a failed send would leave the person with neither a working
  // password nor a link — and for a lone admin, no way back in at all.
  try {
    await issueAndEmailLink(staff, 'reset');
  } catch (e) {
    logError('staff.resetPassword', e, { userId: session.user.id, entityId: id });
    return { error: 'Не вдалося надіслати лист. Пароль не скинуто' };
  }

  await db.$transaction(async (tx) => {
    await tx.staff.update({
      where: { id },
      data: { passwordHash: null, tokenVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Staff',
        entityId: id,
        label: staffFullName(staff),
        userId: session.user.id,
        changes: { passwordHash: { from: '***', to: null } },
      },
    });
  });

  revalidatePath(`/staff/${id}`);
  return { success: true, message: 'Пароль скинуто, лист надіслано' };
}

// Manual fallback for a bounced mailbox: admin sets the password directly
export async function setPasswordManually(
  id: string,
  data: SetPasswordSchema
): Promise<AccountActionState> {
  const gate = await authorizeAccountAction(id, 'password');
  if ('error' in gate) return { error: gate.error };
  const { session } = gate;

  const parsed = setPasswordSchema.safeParse(data);
  if (!parsed.success) return { error: 'Некоректні дані' };

  const staff = await db.staff.findUnique({
    where: { id },
    select: { id: true, lastName: true, firstName: true, patronymic: true, passwordHash: true },
  });
  if (!staff) return { error: 'Запис не знайдено' };

  // Owner, 2026-10-12: by hand is the fallback for a bounced mailbox, so an
  // editor gets it only for somebody who never activated. On an activated
  // person (maybe a head, a dean) it would let the editor sign in as them with
  // a password they know; «Скинути пароль» mails the person a link instead.
  // ADMIN is unchanged. Checked before anything is hashed or written.
  if (session.user.role !== 'ADMIN' && staff.passwordHash) {
    return {
      error:
        'Пароль вручну можна задати лише тому, хто ще не активував обліковий запис. Скористайтесь «Скинути пароль»',
    };
  }

  const passwordHash = await hash(parsed.data.password, 10);

  await db.$transaction(async (tx) => {
    await tx.staff.update({
      where: { id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await tx.activationToken.deleteMany({ where: { staffId: id } });
    await tx.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Staff',
        entityId: id,
        label: staffFullName(staff),
        userId: session.user.id,
        changes: { passwordHash: { from: null, to: '***' } },
      },
    });
  });

  revalidatePath(`/staff/${id}`);
  return { success: true, message: 'Пароль встановлено' };
}

// Bump tokenVersion — every live session for this person dies on next request
export async function forceLogout(id: string): Promise<AccountActionState> {
  const gate = await authorizeAccountAction(id, 'sessions');
  if ('error' in gate) return { error: gate.error };
  const { session } = gate;

  const staff = await db.staff.findUnique({
    where: { id },
    select: { lastName: true, firstName: true, patronymic: true },
  });
  if (!staff) return { error: 'Запис не знайдено' };

  await db.$transaction(async (tx) => {
    await tx.staff.update({ where: { id }, data: { tokenVersion: { increment: 1 } } });
    await tx.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Staff',
        entityId: id,
        label: `${staffFullName(staff)} — завершено всі сесії`,
        userId: session.user.id,
      },
    });
  });

  revalidatePath(`/staff/${id}`);
  return { success: true, message: 'Всі сесії завершено' };
}

/**
 * Clears a person's failed-login lockout.
 *
 * Needed because the lockout escalates to an hour and, until mail works,
 * nobody can reset their own password — so «я не можу зайти» has no answer
 * except waiting. Audited: it is a security control being switched off for
 * somebody, and «who unlocked this account» is a question worth being able to
 * answer.
 *
 * Only the email counter is cleared, never the IP one. An admin unlocking a
 * colleague must not also clear the counter for whatever address has been
 * grinding the login all morning.
 */
export async function unlockLogin(id: string): Promise<AccountActionState> {
  const session = await requireAdmin();
  if (!session) return { error: 'Недостатньо прав' };

  const staff = await db.staff.findUnique({
    where: { id },
    select: {
      email: true,
      lastName: true,
      firstName: true,
      patronymic: true,
      archivedAt: true,
    },
  });
  if (!staff) return { error: 'Запис не знайдено' };
  if (staff.archivedAt) return { error: ARCHIVED_ACCOUNT_ERROR };

  try {
    await unlockEmail(staff.email);
    await db.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Staff',
        entityId: id,
        label: `${staffFullName(staff)} — знято блокування входу`,
        userId: session.user.id,
      },
    });
  } catch (e) {
    return {
      error: parseDbError(e, 'Не вдалося зняти блокування', 'staff.unlockLogin', {
        userId: session.user.id,
        entityId: id,
      }),
    };
  }

  revalidatePath(`/staff/${id}`);
  return { success: true, message: 'Блокування знято' };
}

export async function changeRole(id: string, data: ChangeRoleSchema): Promise<AccountActionState> {
  const session = await requireAdmin();
  if (!session) return { error: 'Недостатньо прав' };

  if (session.user.id === id) return { error: 'Не можна змінити власну роль' };

  const parsed = changeRoleSchema.safeParse(data);
  if (!parsed.success) return { error: 'Некоректні дані' };

  const staff = await db.staff.findUnique({
    where: { id },
    select: { id: true, role: true, lastName: true, firstName: true, patronymic: true },
  });
  if (!staff) return { error: 'Запис не знайдено' };
  if (staff.role === parsed.data.role) return { success: true };

  if (parsed.data.role !== 'ADMIN' && (await isLastActiveAdmin(id))) {
    return { error: 'Це єдиний активний адміністратор — спочатку призначте іншого' };
  }

  await db.$transaction(async (tx) => {
    await tx.staff.update({
      where: { id },
      data: { role: parsed.data.role, tokenVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Staff',
        entityId: id,
        label: staffFullName(staff),
        userId: session.user.id,
        changes: { role: { from: staff.role, to: parsed.data.role } },
      },
    });
  });

  revalidatePath(`/staff/${id}`);
  return { success: true, message: 'Роль змінено' };
}

/**
 * Which rating sections a person may READ on «Перегляд рейтингу» (owner,
 * 2026-12-22, replacing «only by the script»). ADMIN only, never a division's
 * grant. The page reads the column on every load, so no session has to end.
 */
export async function setRatingInspectSections(
  id: string,
  data: RatingInspectSchema
): Promise<AccountActionState> {
  const session = await requireAdmin();
  if (!session) return { error: 'Недостатньо прав' };

  const parsed = ratingInspectSchema.safeParse(data);
  if (!parsed.success) return { error: 'Некоректні дані' };

  const staff = await db.staff.findUnique({
    where: { id },
    select: {
      role: true,
      archivedAt: true,
      lastName: true,
      firstName: true,
      patronymic: true,
      ratingInspectSections: true,
    },
  });
  if (!staff) return { error: 'Запис не знайдено' };
  if (staff.archivedAt) return { error: 'Запис архівовано — спершу відновіть людину' };
  if (staff.role === 'ADMIN') return { error: 'Адміністратор і так бачить усі розділи' };

  const before = allowedSections('USER', staff.ratingInspectSections);
  const after = allowedSections('USER', parsed.data.sections);
  const changes = diffChanges(
    { ratingInspectSections: sectionListText(before) },
    { ratingInspectSections: sectionListText(after) }
  );
  if (Object.keys(changes).length === 0) return { success: true, message: 'Змін немає' };

  try {
    await db.$transaction(async (tx) => {
      await tx.staff.update({ where: { id }, data: { ratingInspectSections: after } });
      await tx.auditLog.create({
        data: {
          action: 'UPDATE',
          entity: 'Staff',
          entityId: id,
          label: staffFullName(staff),
          userId: session.user.id,
          changes,
        },
      });
    });
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося зберегти. Зміни не застосовано',
        'staff.setRatingInspectSections',
        { userId: session.user.id, entityId: id }
      ),
    };
  }

  revalidatePath(`/staff/${id}`);
  return {
    success: true,
    message: after.length === 0 ? 'Доступ до перегляду рейтингу забрано' : 'Доступ збережено',
  };
}
