import 'dotenv/config';
import { db } from '@/lib/db';
import { diffChanges } from '@/lib/audit';
import { verdictFor, publicationYearOf } from '@/lib/department-rating/publication-year';
import { getDepartmentDerived } from '@/lib/queries/get-department-derived';

// Рейтинг кафедри counts only publications of the year it reports on (owner,
// 2026-12-02). The personal forms ask no publication date, so the year is read
// from each work's bibliographic description (`publicationYearOf`) and a work
// of another year is taken out of the report THE WAY A HEAD DOES IT — a HIDDEN
// `DepartmentReportWork` with a reason, shown under «Прибрані зі звіту» and
// returned with «Повернути». Nobody's own rating entry is touched.
//
// A work whose text names no single year is NEVER hidden: it is listed, for a
// person to look at. Re-running changes nothing — a hidden work is no longer
// found.
//
// Lines: the personal-rating-derived ones that count publications (6.x books,
// 7.x articles, 9 textbooks).
//
//   pnpm db:department-rating-hide-old-publications            reports
//   pnpm db:department-rating-hide-old-publications --apply    writes
//   --year 2026  the рейтинговий рік (default: the active one)

const apply = process.argv.includes('--apply');
const yearArg = process.argv.indexOf('--year');

const LINES = ['6.1', '6.2', '6.3', '7.1', '7.2', '7.3', '7.4', '9'];
const REASON = (year: number) =>
  `Опубліковано не у ${year} році — прибрано автоматично за роком у бібліографічному описі`;

async function main() {
  const template = await db.ratingTemplate.findFirst({
    where: yearArg > -1 ? { year: Number(process.argv[yearArg + 1]) } : { isActive: true },
    select: { year: true, status: true },
  });
  if (!template) throw new Error('Рейтинговий рік не знайдено');
  const { year } = template;
  if (template.status === 'CLOSED') throw new Error(`Рік ${year} закрито — нічого не змінюю`);

  const indicators = await db.departmentIndicator.findMany({
    where: { year, itemNumber: { in: LINES } },
    select: { id: true, itemNumber: true },
  });
  const itemOf = new Map(indicators.map((i) => [i.id, i.itemNumber]));
  const departments = await db.department.findMany({
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });

  let kept = 0;
  const unknown: string[] = [];
  const todo: {
    departmentId: string;
    department: string;
    indicatorId: string;
    item: string;
    workKey: string;
    title: string;
  }[] = [];

  for (const d of departments) {
    const derived = await getDepartmentDerived(d.id, year);
    for (const [indicatorId, line] of Object.entries(derived.lines)) {
      const item = itemOf.get(indicatorId);
      if (!item) continue;
      for (const w of line.works) {
        if (w.correctionId) continue; // typed by a head: theirs to judge
        const verdict = verdictFor(w.title, year);
        if (verdict === 'keep') kept++;
        else if (verdict === 'unknown') {
          unknown.push(`${d.name} · ${item}: ${w.title.slice(0, 140)}`);
        } else {
          todo.push({
            departmentId: d.id,
            department: d.name,
            indicatorId,
            item,
            workKey: w.hideKey,
            title: w.title,
          });
        }
      }
    }
  }

  console.log(
    `Рік ${year}. Залишається: ${kept}. Прибрати: ${todo.length}. Без ясного року: ${unknown.length}.`
  );
  for (const t of todo) {
    const y = publicationYearOf(t.title);
    console.log(
      `  − ${t.department} · ${t.item} · ${y.year ?? y.years.join('/')}: ${t.title.slice(0, 110)}`
    );
  }
  if (unknown.length) {
    console.log('\nНе чіпаю — рік не визначено:');
    for (const u of unknown) console.log(`  ? ${u}`);
  }

  if (todo.length === 0) {
    console.log('\nНічого змінювати.');
    return;
  }
  if (!apply) {
    console.log('\nЗапустіть з --apply, щоб записати.');
    return;
  }

  const reason = REASON(year);
  await db.$transaction(async (tx) => {
    for (const t of todo) {
      const row = await tx.departmentReportWork.create({
        data: {
          departmentId: t.departmentId,
          year,
          indicatorId: t.indicatorId,
          kind: 'HIDDEN',
          description: t.title.slice(0, 1000),
          workKey: t.workKey,
          reason,
          createdById: null,
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          action: 'CREATE',
          entity: 'DepartmentReportWork',
          entityId: row.id,
          label: `${t.department} — ${t.item}, прибрано роботу зі звіту`,
          userId: null,
          changes: diffChanges(
            {},
            {
              kind: 'Прибрано зі звіту',
              indicator: t.item,
              description: t.title.slice(0, 1000),
              reason,
            }
          ),
        },
      });
    }
  });
  console.log(`\nЗаписано: ${todo.length}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
