import { cache } from 'react';
import { db } from '@/lib/db';
import { allowedSections } from '@/lib/rating/inspection';
import { emailLockedUntil } from '@/lib/auth/throttle';

// Account state for the staff detail page. Not only the ADMIN card:
// `RecordHeader` reads it for every viewer, and a non-admin is only ever drawn
// the «Активовано» boolean. The controls are gated separately, by the page.
// passwordHash itself never leaves this function — only its presence.
//
// **`cache()`d, for the same reason `getStaff` is** (2026-09-10). Two components
// of one request want this row: `RecordHeader` reads it for the «Активовано»
// badge on the band, and the Профіль tab's `AccountBar` reads it for the
// controls on the tab row. Both pass the id alone, so they share the entry
// instead of each paying for a `findUnique` and a throttle lookup.
export const getStaffAccount = cache(async function getStaffAccount(id: string) {
  const staff = await db.staff.findUnique({
    where: { id },
    select: {
      email: true,
      role: true,
      ratingInspectSections: true,
      passwordHash: true,
      activationToken: { select: { createdAt: true, expiresAt: true } },
    },
  });

  if (!staff) return null;

  return {
    role: staff.role,
    /** «Перегляд рейтингу» — the sections granted; ADMIN's control only */
    inspectSections: allowedSections('USER', staff.ratingInspectSections),
    isActivated: staff.passwordHash !== null,
    invite: staff.activationToken
      ? {
          sentAt: staff.activationToken.createdAt,
          expired: staff.activationToken.expiresAt < new Date(),
        }
      : null,
    /**
     * Locked out of the login by failed attempts, and until when.
     *
     * On the card because until Mailjet is live nobody can reset their own
     * password, so a locked person has no way out but waiting — and the first
     * place anybody looks when «я не можу зайти» arrives is this page.
     */
    lockedUntil: await emailLockedUntil(staff.email),
  };
});

export type StaffAccount = NonNullable<Awaited<ReturnType<typeof getStaffAccount>>>;
