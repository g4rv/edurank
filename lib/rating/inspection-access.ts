import { cache } from 'react';
import { db } from '@/lib/db';
import { allowedSections } from './inspection';

/**
 * The rating sections the signed-in user may inspect on «Перегляд рейтингу»
 * (owner, 2026-12-21) — ADMIN every one, anybody else what
 * `Staff.ratingInspectSections` grants them, an empty list for everybody else.
 *
 * The one question the page and the nav ask. Read from the database, never the
 * session token, so a grant set or taken away by the script applies on the next
 * page load. Cached per request: the layout and the page both ask.
 */
export async function inspectionSectionsFor(user: {
  role: string;
  staffId?: string | null;
}): Promise<number[]> {
  if (user.role === 'ADMIN') return allowedSections('ADMIN', []);
  if (!user.staffId) return [];
  return grantOf(user.staffId);
}

const grantOf = cache(async function grantOf(staffId: string): Promise<number[]> {
  const row = await db.staff.findUnique({
    where: { id: staffId },
    select: { ratingInspectSections: true, archivedAt: true },
  });
  // An archived account cannot sign in; a stale session must not read either
  if (!row || row.archivedAt) return [];
  return allowedSections('USER', row.ratingInspectSections);
});
