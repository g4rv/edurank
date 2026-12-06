import 'dotenv/config';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { db } from '@/lib/db';
import { diffChanges } from '@/lib/audit';
import { fullStaffName } from '@/lib/staff-name';
import { PUBLICATION_CHECK_FILE } from '@/lib/queries/publication-check-file';
import { stageOfYear, textHash, type CheckFile } from '@/lib/rating/publication-check';

// Put corrected bibliographic descriptions into rating entries, from a file
// (owner, 2026-12-06: Розділ 3's works with no year or a description too thin to
// read one — «fix biblio for each»). The texts were researched by hand (Crossref,
// the journals' sites), so they come in a file, never typed here.
//
//   pnpm db:rating-fix-bibliography --file fixes.json            report + the list
//   pnpm db:rating-fix-bibliography --file fixes.json --apply    write
//   --out <dir>   where the before/after list goes (default: beside the file)
//
// fixes.json: [{ activityId, person, item, before, after, year, source, note, accept? }]
// A row with `after: null` is a work nobody found — listed, never written.
//
// Writes only into an entry still APPROVED, in an OPEN year, whose description is
// still `before`: a person who edited it since keeps their edit. Only the
// `bibliography` text changes — no score moves, nothing is declined here. Each
// write is audited. `accept: true` also marks the entry «Перевірено», which the
// decline script never touches (an old publication the owner decided to keep).
//
// The check file (publication-check.json), when present, is brought in step: the
// entry's hash is the new text's and its stage the found year's — so the page and
// the decline script read the corrected text as checked. A year before the
// previous one makes the entry «До 2025»: run the decline script afterwards.

const apply = process.argv.includes('--apply');
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};

interface Fix {
  work?: number;
  activityId: string;
  person: string;
  item: string;
  before: string;
  after: string | null;
  year: number | null;
  source: string;
  note: string;
  accept?: boolean;
}

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

async function main() {
  const file = arg('--file');
  if (!file) throw new Error('Вкажіть --file <fixes.json>');
  const fixes = JSON.parse(readFileSync(file, 'utf8')) as Fix[];

  const rows = await db.activity.findMany({
    where: { id: { in: fixes.map((f) => f.activityId) } },
    select: {
      id: true,
      status: true,
      evidence: true,
      verifiedAt: true,
      staff: { select: { lastName: true, firstName: true, patronymic: true } },
      activityType: { select: { label: true, template: { select: { year: true, status: true } } } },
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));

  const outcome = new Map<string, string>();
  const todo: { fix: Fix; row: (typeof rows)[number]; evidence: Record<string, unknown> }[] = [];
  for (const fix of fixes) {
    const row = byId.get(fix.activityId);
    const evidence = (row?.evidence ?? {}) as Record<string, unknown>;
    const now = typeof evidence.bibliography === 'string' ? evidence.bibliography : '';
    if (!fix.after) outcome.set(fix.activityId, 'не знайдено — без змін');
    else if (!row) outcome.set(fix.activityId, 'запису немає');
    else if (row.status !== 'APPROVED')
      outcome.set(fix.activityId, `запис ${row.status === 'REMOVED' ? 'відхилено' : row.status}`);
    else if (row.activityType.template.status !== 'OPEN')
      outcome.set(fix.activityId, 'рік закрито');
    else if (flat(now) === flat(fix.after)) outcome.set(fix.activityId, 'вже виправлено');
    else if (flat(now) !== flat(fix.before))
      outcome.set(fix.activityId, 'опис змінено після перевірки — не чіпаю');
    else {
      todo.push({ fix, row, evidence });
      outcome.set(fix.activityId, apply ? 'виправлено' : 'буде виправлено');
    }
  }

  for (const f of fixes) {
    console.log(
      `${(outcome.get(f.activityId) ?? '').padEnd(24)} ${String(f.year ?? '—').padEnd(5)} ${f.item.padEnd(5)} ${f.person}`
    );
  }
  const ratingYear = rows[0]?.activityType.template.year;
  console.log(
    `\nЗаписів: ${fixes.length}; ${apply ? 'виправлено' : 'до виправлення'}: ${todo.length}; не знайдено: ${fixes.filter((f) => !f.after).length}`
  );

  await writeList(
    fixes,
    outcome,
    ratingYear ?? new Date().getFullYear(),
    arg('--out') ?? path.dirname(file)
  );

  if (!apply) {
    console.log(
      '\nЦе звіт. Нічого не змінено. Щоб виправити — додайте --apply (після резервної копії).'
    );
    return;
  }

  for (const { fix, row, evidence } of todo) {
    await db.$transaction(async (tx) => {
      await tx.activity.update({
        where: { id: row.id },
        data: {
          evidence: { ...evidence, bibliography: fix.after as string },
          ...(fix.accept && !row.verifiedAt
            ? { verifiedAt: new Date(), verifiedByUserId: null }
            : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          action: 'UPDATE',
          entity: 'Activity',
          entityId: row.id,
          label: `${fullStaffName(row.staff)} — ${row.activityType.label}`,
          userId: null,
          changes: diffChanges(
            {
              bibliography: fix.before,
              ...(fix.accept ? { verified: row.verifiedAt !== null } : {}),
            },
            { bibliography: fix.after, ...(fix.accept ? { verified: true } : {}) }
          ),
        },
      });
    });
  }

  // The check file follows the corrected texts
  const checkPath = path.join(process.cwd(), PUBLICATION_CHECK_FILE);
  if (existsSync(checkPath) && ratingYear) {
    const check = JSON.parse(readFileSync(checkPath, 'utf8')) as CheckFile;
    if (check.year === ratingYear) {
      for (const { fix } of todo) {
        const entry = check.entries[fix.activityId];
        if (!entry) continue;
        check.entries[fix.activityId] = {
          ...entry,
          hash: textHash(fix.after as string),
          year: fix.year,
          stage: fix.year === null ? 'p3' : stageOfYear(fix.year, ratingYear),
          note: fix.year === null ? entry.note : '',
          problems: [],
        };
      }
      writeFileSync(checkPath, JSON.stringify(check, null, 1));
      console.log(`Файл перевірки оновлено: ${PUBLICATION_CHECK_FILE}`);
    }
  }
  console.log(`\nВиправлено описів: ${todo.length}. Бали не змінено.`);
}

/** The before/after list the owner asked for — real names, so it stays out of git */
async function writeList(
  fixes: Fix[],
  outcome: Map<string, string>,
  ratingYear: number,
  dir: string
) {
  const verdict = (f: Fix) =>
    f.year === null
      ? 'Рік невідомий — залишається на розгляд'
      : f.year >= ratingYear
        ? `${f.year} — зараховується`
        : f.year === ratingYear - 1
          ? `${f.year} — на розгляд (рік перед рейтинговим)`
          : f.accept
            ? `${f.year} — залишено за рішенням (Перевірено)`
            : `${f.year} — відхилити`;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Описи до і після');
  ws.columns = [
    { header: '№', key: 'work', width: 5 },
    { header: 'ПІБ', key: 'person', width: 30 },
    { header: 'Пункт', key: 'item', width: 7 },
    { header: 'Було', key: 'before', width: 70 },
    { header: 'Стало', key: 'after', width: 70 },
    { header: 'Рік', key: 'year', width: 7 },
    { header: 'Що далі', key: 'verdict', width: 30 },
    { header: 'Стан', key: 'state', width: 22 },
    { header: 'Звідки', key: 'source', width: 26 },
    { header: 'Примітка', key: 'note', width: 60 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  for (const f of fixes) {
    const row = ws.addRow({
      work: f.work ?? '',
      person: f.person,
      item: f.item,
      before: flat(f.before),
      after: f.after ?? '—',
      year: f.year ?? '—',
      verdict: verdict(f),
      state: outcome.get(f.activityId) ?? '',
      source: f.source,
      note: f.note,
    });
    row.alignment = { wrapText: true, vertical: 'top' };
    const fill = (argb: string): ExcelJS.Fill => ({
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb },
    });
    if (f.year === null) row.getCell('verdict').fill = fill('FFFFE0E0');
    else if (f.year === ratingYear - 1) row.getCell('verdict').fill = fill('FFFFF2CC');
    else if (f.year < ratingYear - 1)
      row.getCell('verdict').fill = fill(f.accept ? 'FFE0E0E0' : 'FFFFC7CE');
  }
  const out = path.join(dir, '7. Описи без року — до і після.xlsx');
  await wb.xlsx.writeFile(out);
  console.log(`Список: ${out}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
