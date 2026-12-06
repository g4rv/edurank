import 'dotenv/config';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { db } from '@/lib/db';
import { diffChanges } from '@/lib/audit';
import { recomputeRatingEntry } from '@/lib/rating/recompute';
import { listPublicationCheck } from '@/lib/queries/list-publication-check';
import type { CheckedRow } from '@/lib/rating/publication-check';
import { declineReason } from '@/lib/rating/publication-year-audit';

// The rating counts the works of its own year (owner, 2026-12-03). Many people
// entered publications of 2023, 2024 and earlier; this discards them the way
// a moderator does — status REMOVED with a reason the НПП sees, points gone,
// totals recomputed, an audit line each. Nothing is deleted; ADMIN restores one
// with «Повернути» on /moderation.
//
// **It discards what /admin/publication-check shows under «До 2025»** — the same
// read (`listPublicationCheck`): the year the check read from each description
// (`publication-check.json`), or, for an entry entered or edited after the check,
// the automatic reader's, which discards only when sure. Everything else — 2025,
// no year, an unusable description — is a person's decision on that page. An
// entry an administrator marked «Перевірено» is never touched.
//
// Always writes the list of WHO entered what, so it can be acted on:
//   decline-old-publications-<year>.xlsx  (decline + review sheets, by person)
//   decline-old-publications-<year>.json
// Both hold real people's names — gitignored.
//
//   pnpm db:rating-decline-old-publications            reports (writes the files only)
//   pnpm db:rating-decline-old-publications --apply    discards
//   --year 2026   the рейтинговий рік (default: the active one)
//   --out <dir>   where the files go (default: the project root)

const EXEMPT_FILE = 'decline-exempt.txt';
const apply = process.argv.includes('--apply');
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};

async function main() {
  const template = await db.ratingTemplate.findFirst({
    where: arg('--year') ? { year: Number(arg('--year')) } : { isActive: true },
    select: { year: true, status: true },
  });
  if (!template) throw new Error('Рейтинговий рік не знайдено');
  const { year } = template;
  if (template.status === 'CLOSED') throw new Error(`Рік ${year} закрито — нічого не змінюю`);

  const { rows: all, checkedAt } = await listPublicationCheck(year);
  console.log(
    checkedAt
      ? `Перевірка від ${checkedAt.toISOString().slice(0, 10)}`
      : 'Файлу перевірки немає — рік читається лише автоматично'
  );
  const verifiedCount = all.filter((r) => r.verified).length;
  // People the owner keeps out of the discard (owner, 2026-12-03). The list is
  // names, so it lives in a gitignored file: one line per person, a surname or a
  // full ПІБ; a person's name must START with the line.
  const exempt = existsSync(EXEMPT_FILE)
    ? readFileSync(EXEMPT_FILE, 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim().toLowerCase())
        .filter((l) => l && !l.startsWith('#'))
    : [];
  const isExempt = (r: CheckedRow) => exempt.some((e) => r.staffName.toLowerCase().startsWith(e));
  const exemptCount = all.filter((r) => !r.verified && isExempt(r)).length;
  const rows = all.filter((r) => !r.verified && !isExempt(r));
  const decline = rows.filter((r) => r.stage === 'old');
  const review = rows.filter((r) => r.stage === 'p2' || r.stage === 'p3');
  const keep = rows.filter((r) => r.stage === 'p1');

  console.log(`Рік ${year}: ${all.length} записів із бібліографічним описом`);
  console.log(`  залишаю (рік ${year}):      ${keep.length}`);
  console.log(`  на розгляд адміністратора: ${review.length}`);
  console.log(`    з них 2025:              ${review.filter((r) => r.stage === 'p2').length}`);
  console.log(`  відхилити:                 ${decline.length}`);
  console.log(`  вже «Перевірено» (не чіпаю): ${verifiedCount}`);
  console.log(`  у списку винятків (не чіпаю): ${exemptCount}`);

  const byYear = new Map<number, number>();
  for (const r of decline) byYear.set(r.stageYear ?? 0, (byYear.get(r.stageYear ?? 0) ?? 0) + 1);
  console.log(
    '  відхилення за роками:',
    [...byYear]
      .sort((a, b) => a[0] - b[0])
      .map(([y, n]) => `${y}: ${n}`)
      .join(', ') || '—'
  );

  await writeFiles(year, decline, review);

  if (!apply) {
    console.log('\nЦе звіт. Нічого не змінено. Щоб відхилити — додайте --apply.');
    return;
  }

  const reasonOf = (r: CheckedRow) => declineReason(r.stageYear, year);
  const staffIds = new Set<string>();
  let done = 0;
  for (const r of decline) {
    await db.$transaction(async (tx) => {
      // Re-read inside the transaction: someone may have discarded or verified it meanwhile
      const fresh = await tx.activity.findUnique({
        where: { id: r.activityId },
        select: { status: true, verifiedAt: true },
      });
      if (!fresh || fresh.status !== 'APPROVED' || fresh.verifiedAt) return;
      await tx.activity.update({
        where: { id: r.activityId },
        data: {
          status: 'REMOVED',
          removedByUserId: null,
          removedAt: new Date(),
          removeReason: reasonOf(r),
        },
      });
      await tx.auditLog.create({
        data: {
          action: 'UPDATE',
          entity: 'Activity',
          entityId: r.activityId,
          label: `${r.staffName} — ${r.indicator}`,
          userId: null,
          changes: diffChanges(
            { status: 'APPROVED', removeReason: null },
            { status: 'REMOVED', removeReason: reasonOf(r) }
          ),
        },
      });
      staffIds.add(r.staffId);
      done++;
    });
  }
  for (const staffId of staffIds) {
    await db.$transaction((tx) => recomputeRatingEntry(tx, staffId, year));
  }
  console.log(`\nВідхилено ${done} записів у ${staffIds.size} людей, підсумки перераховано.`);
}

async function writeFiles(year: number, decline: CheckedRow[], review: CheckedRow[]) {
  const dir = arg('--out') ?? process.cwd();
  mkdirSync(dir, { recursive: true });
  const base = path.join(dir, `decline-old-publications-${year}`);

  const plain = (r: CheckedRow) => ({
    activityId: r.activityId,
    person: r.staffName,
    faculty: r.faculty,
    department: r.department,
    item: r.itemNumber,
    indicator: r.indicator,
    yearFound: r.stageYear,
    reason:
      r.stage === 'p3'
        ? r.why
        : r.stage === 'p2'
          ? `${year - 1} рік`
          : declineReason(r.stageYear, year),
    score: r.score,
    enteredAt: r.createdAt.toISOString(),
    bibliography: r.bibliography,
    link: r.link,
    doi: r.doi,
  });
  writeFileSync(
    `${base}.json`,
    JSON.stringify({ year, decline: decline.map(plain), review: review.map(plain) }, null, 2)
  );

  const wb = new ExcelJS.Workbook();
  const COLS = [
    { header: 'ПІБ', key: 'person', width: 34 },
    { header: 'Факультет', key: 'faculty', width: 28 },
    { header: 'Кафедра', key: 'department', width: 34 },
    { header: 'Пункт', key: 'item', width: 8 },
    { header: 'Рік у описі', key: 'yearFound', width: 12 },
    { header: 'Причина', key: 'reason', width: 40 },
    { header: 'Бали', key: 'score', width: 8 },
    { header: 'Внесено', key: 'enteredAt', width: 20 },
    { header: 'Бібліографічний опис', key: 'bibliography', width: 100 },
    { header: 'Посилання', key: 'link', width: 40 },
  ];
  const sheet = (name: string, list: CheckedRow[]) => {
    const ws = wb.addWorksheet(name);
    ws.columns = COLS;
    ws.getRow(1).font = { bold: true };
    const sorted = [...list].sort((a, b) => a.staffName.localeCompare(b.staffName, 'uk'));
    for (const r of sorted) ws.addRow(plain(r));
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.getColumn('bibliography').alignment = { wrapText: true, vertical: 'top' };
  };
  sheet('Відхилені', decline);
  sheet('На розгляд', review);

  // Who, and how many — the list the owner asked for
  const people = new Map<string, { name: string; department: string; n: number }>();
  for (const r of decline) {
    const p = people.get(r.staffId) ?? { name: r.staffName, department: r.department, n: 0 };
    p.n++;
    people.set(r.staffId, p);
  }
  const ws = wb.addWorksheet('Хто вніс');
  ws.columns = [
    { header: 'ПІБ', key: 'name', width: 34 },
    { header: 'Кафедра', key: 'department', width: 34 },
    { header: 'Кількість відхилених', key: 'n', width: 22 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const p of [...people.values()].sort((a, b) => b.n - a.n)) ws.addRow(p);
  await wb.xlsx.writeFile(`${base}.xlsx`);
  console.log(`\nФайли: ${base}.xlsx, ${base}.json`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
