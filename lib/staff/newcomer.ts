import type { Prisma } from '@/lib/generated/prisma/client';

/**
 * An НПП with **0 years of стаж** (`pedagogicalExperience === 0`) is a newcomer
 * and is not expected to have a rating or a Характеристика (owner, 2026-11-26).
 *
 * - **Hidden** from the open year's rankings, the charts, the bulk Excel files
 *   and `Кнпп`'s licence count — never from the ставка grid (they are paid) nor
 *   from the ставка формула, which still reads their real points.
 * - **Never blocked**: no 5.1 rule at `closeYear`, no science-plan gate. They may
 *   still add entries; nothing is required of them.
 * - **Nothing is deleted** and nothing is stored: the day HR types стаж 1, they
 *   are back everywhere. An EMPTY стаж is not 0 — that person is still rated.
 *
 * Not the same thing as `RATED` (`external-part-timer.ts`): an external
 * part-timer is outside the rating system and every action refuses them.
 */
export function isNewcomer(person: { pedagogicalExperience?: number | null }): boolean {
  return person.pedagogicalExperience === 0;
}

/**
 * The query form of «not a newcomer». Spelled as an OR because Prisma's
 * `{ not: 0 }` is SQL `<> 0`, which drops an empty стаж too.
 */
export const EXPECTED_IN_RATING = {
  OR: [{ pedagogicalExperience: null }, { pedagogicalExperience: { gt: 0 } }],
} satisfies Prisma.StaffWhereInput;

/** `where` AND not a newcomer — wrapped, so an OR already in `where` survives */
export function expectedInRating(where: Prisma.StaffWhereInput): Prisma.StaffWhereInput {
  return { AND: [where, EXPECTED_IN_RATING] };
}
