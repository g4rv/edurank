import { db } from '@/lib/db';
import { PROGRAMME_LEVELS } from '@/lib/educational-programmes/levels';

/**
 * The освітні програми a form may offer (owner, 2026-12-18): active only, by
 * level in the order of `PROGRAMME_LEVELS`, then by name.
 */
export async function listActiveProgrammes() {
  const rows = await db.educationalProgramme.findMany({
    where: { isActive: true },
    select: { level: true, name: true },
    orderBy: { name: 'asc' },
  });
  const rank = (level: string) => PROGRAMME_LEVELS.findIndex((l) => l.level === level);
  return rows.sort((a, b) => rank(a.level) - rank(b.level));
}
