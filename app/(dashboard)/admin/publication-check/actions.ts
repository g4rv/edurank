'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/lib/db';
import { diffChanges } from '@/lib/audit';
import { parseDbError } from '@/lib/db-error';
import { requireAdmin } from '@/lib/permissions';
import { activeYear } from '@/lib/queries/get-active-template';
import { loadPublicationCheck } from '@/lib/queries/publication-check-file';
import { textHash } from '@/lib/rating/publication-check';
import { recomputeRatingEntry } from '@/lib/rating/recompute';
import { fullStaffName } from '@/lib/staff-name';

/**
 * `/admin/publication-check` (owner, 2026-12-03) — ADMIN judges the year of the
 * publications in the rating: discard the ones that do not belong, accept the
 * ones that do. ADMIN only; the freeze and the section locks never bind ADMIN.
 *
 * **Discard** is the moderators' discard (status REMOVED + a reason the НПП sees,
 * points gone, totals recomputed, audited), restorable on /moderation.
 * **Accept** sets «Перевірено» (`verifiedAt`) — the existing manual flag, which
 * changes no score — and `pnpm db:rating-decline-old-publications` never touches
 * an accepted entry. The server re-reads every id: the browser says which rows
 * were ticked, never what they are.
 */

export type PublicationCheckState = { error: string } | { success: true; count: number };

const idsSchema = z.array(z.string().min(1)).min(1).max(500);

const SELECT = {
  id: true,
  staffId: true,
  year: true,
  status: true,
  verifiedAt: true,
  activityType: { select: { label: true, template: { select: { status: true } } } },
  staff: { select: { lastName: true, firstName: true, patronymic: true } },
} as const;

const SELECT_WITH_EVIDENCE = { ...SELECT, evidence: true } as const;

export async function declinePublications(input: {
  ids: string[];
  reason: string;
}): Promise<PublicationCheckState> {
  const session = await requireAdmin();
  if (!session) return { error: 'Недостатньо прав' };

  const ids = idsSchema.safeParse(input.ids);
  if (!ids.success) return { error: 'Оберіть записи (до 500 за раз)' };
  const reason = input.reason.trim();
  if (!reason) return { error: 'Вкажіть причину — її побачить автор запису' };
  if (reason.length > 500) return { error: 'Причина занадто довга (до 500 символів)' };

  const rows = await db.activity.findMany({ where: { id: { in: ids.data } }, select: SELECT });
  const todo = rows.filter(
    (r) => r.status === 'APPROVED' && r.activityType.template.status === 'OPEN'
  );
  if (todo.length === 0) return { error: 'Серед обраних немає записів, які можна відхилити' };

  try {
    const touched = new Map<string, number>();
    await db.$transaction(async (tx) => {
      for (const r of todo) {
        await tx.activity.update({
          where: { id: r.id },
          data: {
            status: 'REMOVED',
            removedByUserId: session.user.id,
            removedAt: new Date(),
            removeReason: reason,
          },
        });
        await tx.auditLog.create({
          data: {
            action: 'UPDATE',
            entity: 'Activity',
            entityId: r.id,
            label: `${fullStaffName(r.staff)} — ${r.activityType.label}`,
            userId: session.user.id,
            changes: diffChanges(
              { status: 'APPROVED', removeReason: null },
              { status: 'REMOVED', removeReason: reason }
            ),
          },
        });
        touched.set(r.staffId, r.year);
      }
      for (const [staffId, year] of touched) await recomputeRatingEntry(tx, staffId, year);
    });
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося відхилити. Зміни не застосовано',
        'admin.publicationCheck.decline',
        { userId: session.user.id }
      ),
    };
  }

  revalidatePath('/admin/publication-check');
  revalidatePath('/moderation');
  return { success: true, count: todo.length };
}

/**
 * Put the check's corrected description into entries (owner, 2026-12-05): the
 * description as the source gives it (`found`, the search outside — the same
 * for every co-author of the work) or the ДСТУ form of the person's own text
 * (`dstu`). The text is read from `publication-check.json`, never taken from
 * the browser, and only into an entry whose description is still the one the
 * check read: a person who edited it since keeps their edit.
 */
export async function applyBibliographyFix(input: {
  ids: string[];
  source: 'found' | 'dstu';
}): Promise<PublicationCheckState> {
  const session = await requireAdmin();
  if (!session) return { error: 'Недостатньо прав' };

  const ids = idsSchema.safeParse(input.ids);
  if (!ids.success || (input.source !== 'found' && input.source !== 'dstu')) {
    return { error: 'Оберіть записи (до 500 за раз)' };
  }
  const year = await activeYear();
  const file = year === null ? null : loadPublicationCheck(year);
  if (!file) return { error: 'Файл перевірки не знайдено' };

  const rows = await db.activity.findMany({
    where: { id: { in: ids.data } },
    select: SELECT_WITH_EVIDENCE,
  });
  const todo = rows.flatMap((r) => {
    const entry = file.entries[r.id];
    const text = input.source === 'found' ? entry?.found?.fixed : entry?.dstu?.suggested;
    const evidence = (r.evidence ?? {}) as Record<string, unknown>;
    const before = typeof evidence.bibliography === 'string' ? evidence.bibliography : '';
    const open = r.status === 'APPROVED' && r.activityType.template.status === 'OPEN';
    return open && text && entry.hash === textHash(before)
      ? [{ row: r, evidence, before, text }]
      : [];
  });
  if (todo.length === 0)
    return { error: 'Опис змінено після перевірки або запис не можна змінити' };

  try {
    await db.$transaction(async (tx) => {
      for (const { row, evidence, before, text } of todo) {
        await tx.activity.update({
          where: { id: row.id },
          data: { evidence: { ...evidence, bibliography: text } },
        });
        await tx.auditLog.create({
          data: {
            action: 'UPDATE',
            entity: 'Activity',
            entityId: row.id,
            label: `${fullStaffName(row.staff)} — ${row.activityType.label}`,
            userId: session.user.id,
            changes: diffChanges({ bibliography: before }, { bibliography: text }),
          },
        });
      }
    });
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося зберегти. Зміни не застосовано',
        'admin.publicationCheck.fixBibliography',
        { userId: session.user.id }
      ),
    };
  }

  revalidatePath('/admin/publication-check');
  return { success: true, count: todo.length };
}

export async function acceptPublications(input: {
  ids: string[];
  accepted: boolean;
}): Promise<PublicationCheckState> {
  const session = await requireAdmin();
  if (!session) return { error: 'Недостатньо прав' };

  const ids = idsSchema.safeParse(input.ids);
  if (!ids.success) return { error: 'Оберіть записи (до 500 за раз)' };

  const rows = await db.activity.findMany({ where: { id: { in: ids.data } }, select: SELECT });
  const todo = rows.filter(
    (r) =>
      r.status === 'APPROVED' &&
      r.activityType.template.status === 'OPEN' &&
      (r.verifiedAt !== null) !== input.accepted
  );
  if (todo.length === 0) return { success: true, count: 0 };

  try {
    await db.$transaction(async (tx) => {
      for (const r of todo) {
        await tx.activity.update({
          where: { id: r.id },
          data: input.accepted
            ? { verifiedAt: new Date(), verifiedByUserId: session.user.id }
            : { verifiedAt: null, verifiedByUserId: null },
        });
        await tx.auditLog.create({
          data: {
            action: 'UPDATE',
            entity: 'Activity',
            entityId: r.id,
            label: `${fullStaffName(r.staff)} — ${r.activityType.label}`,
            userId: session.user.id,
            changes: diffChanges({ verified: !input.accepted }, { verified: input.accepted }),
          },
        });
      }
    });
  } catch (e) {
    return {
      error: parseDbError(
        e,
        'Не вдалося зберегти. Зміни не застосовано',
        'admin.publicationCheck.accept',
        { userId: session.user.id }
      ),
    };
  }

  revalidatePath('/admin/publication-check');
  return { success: true, count: todo.length };
}
