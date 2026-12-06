import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { logError } from '@/lib/log';
import type { CheckFile } from '@/lib/rating/publication-check';

/**
 * The publication check's result (owner, 2026-12-05) — see
 * `lib/rating/publication-check.ts`. A FILE at the project root, gitignored: it
 * holds descriptions of real people's works. Written by
 * `pnpm tsx prisma/report-section3.ts … --check-file publication-check.json`;
 * on the server it is copied next to the app. Redoing the check means a new file,
 * never a migration.
 *
 * No file, or a file of another rating year, means no check: the page then reads
 * every year automatically. `applyBibliographyFix` takes the corrected text from
 * HERE, never from the browser. Not `server-only`: the decline script reads it too.
 */

export const PUBLICATION_CHECK_FILE = 'publication-check.json';

export function loadPublicationCheck(ratingYear: number): CheckFile | null {
  const file = path.join(process.cwd(), PUBLICATION_CHECK_FILE);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as CheckFile;
    if (raw?.year !== ratingYear || typeof raw.entries !== 'object') return null;
    return { ...raw, same: raw.same ?? [], flagged: raw.flagged ?? [] };
  } catch (e) {
    logError('admin.publicationCheck.loadFile', e, {});
    return null;
  }
}
