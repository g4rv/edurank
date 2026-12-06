import { listPublicationAudit } from '@/lib/queries/list-publication-audit';
import { loadPublicationCheck } from '@/lib/queries/publication-check-file';
import { checkRows, groupWorks } from '@/lib/rating/publication-check';

/**
 * Розділ 3's publications of a rating year as WORKS, each with the stage the
 * check gave it (owner, 2026-12-05). One read for `/admin/publication-check` and
 * the decline script, so they never disagree.
 */
export async function listPublicationCheck(ratingYear: number) {
  const file = loadPublicationCheck(ratingYear);
  const rows = checkRows(await listPublicationAudit(ratingYear), file, ratingYear);
  return {
    checkedAt: file ? new Date(file.createdAt) : null,
    rows,
    works: groupWorks(rows, file, ratingYear),
  };
}
