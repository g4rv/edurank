import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../lib/generated/prisma/client';
import type { Prisma } from '../lib/generated/prisma/client';
import { OPTION_CODES, planOption } from './rating-1-7-2-6-plan';

// Two rating changes the owner asked for together (2026-11-26):
//
//   1.7 — both rows (гарант, член групи) gain a third «Період», «здійснення
//         акредитації освітньої програми за спрощеною процедурою»: 300 / 200.
//   2.6 — both rows (розробка, оновлення навчального плану) are entered by the
//         Навчальний відділ instead of ННЦЗЯО.
//
//   pnpm db:rating-1-7-2-6           — report only, writes nothing
//   pnpm db:rating-1-7-2-6 --apply   — write both
//
// Open years only: a closed year renders from its snapshot and keeps its words.
// The catalogue has both changes for a seeded database; this is for one that is
// never seeded again. What a 1.7 row becomes: `./rating-1-7-2-6-plan.ts`.
//
// No entry and no score moves. Entries of 2.6 stay where they are and count as
// before; from now on Навчальний відділ edits and clears them on /division-data.

const DIVISION_CODES = ['curriculum_development', 'curriculum_update'];
const DIVISION_KEY = 'NAVCH';

const adapter = new PrismaPg(process.env.DATABASE_URL!);
const prisma = new PrismaClient({ adapter });

const apply = process.argv.includes('--apply');

async function main() {
  // ── 1.7: the new option ──
  const optionTypes = await prisma.activityType.findMany({
    where: { code: { in: [...OPTION_CODES] }, template: { status: 'OPEN' } },
    select: {
      id: true,
      code: true,
      itemNumber: true,
      label: true,
      coefficientNote: true,
      evidenceFields: true,
      scoring: true,
      template: { select: { year: true } },
    },
    orderBy: [{ template: { year: 'asc' } }, { order: 'asc' }],
  });
  console.log('1.7 — «за спрощеною процедурою»');
  if (optionTypes.length === 0) console.log('  показників 1.7 немає у відкритих роках');
  const plans = optionTypes.map((t) => ({ type: t, plan: planOption(t) }));
  for (const { type, plan } of plans) {
    const head = `  ${type.template.year}, п. ${type.itemNumber} «${type.label}»`;
    if (plan.kind === 'done') console.log(`${head}: вже є — пропущено`);
    else if (plan.kind === 'unexpected') console.log(`${head}: НЕ ОНОВЛЕНО — ${plan.reason}`);
    else
      console.log(
        `${head}: + варіант, ${plan.points} б.` +
          (plan.keptNote ? `; підказку адміністратора збережено: «${type.coefficientNote}»` : '')
      );
  }
  const adding = plans.flatMap(({ type, plan }) =>
    plan.kind === 'add' ? [{ id: type.id, data: plan.data }] : []
  );

  // ── 2.6: the division ──
  const navch = await prisma.division.findFirst({
    where: { registryKey: DIVISION_KEY },
    select: { id: true, name: true },
  });
  const divisionTypes = await prisma.activityType.findMany({
    where: { code: { in: DIVISION_CODES }, template: { status: 'OPEN' } },
    select: {
      id: true,
      itemNumber: true,
      label: true,
      verifyingDivisionId: true,
      verifyingDivision: { select: { name: true } },
      template: { select: { year: true } },
      _count: { select: { activities: true } },
    },
    orderBy: [{ template: { year: 'asc' } }, { order: 'asc' }],
  });
  console.log(`\n2.6 — вносить ${navch ? `«${navch.name}»` : 'Навчальний відділ'}`);
  if (!navch) console.log(`  НЕ ЗНАЙДЕНО відділ з ключем ${DIVISION_KEY}`);
  if (divisionTypes.length === 0) console.log('  показників 2.6 немає у відкритих роках');
  const moving = divisionTypes.filter((t) => navch && t.verifyingDivisionId !== navch.id);
  for (const t of divisionTypes) {
    const head = `  ${t.template.year}, п. ${t.itemNumber} «${t.label}»`;
    if (navch && t.verifyingDivisionId === navch.id) console.log(`${head}: вже так — пропущено`);
    else
      console.log(
        `${head}: «${t.verifyingDivision?.name ?? 'немає'}» → «${navch?.name ?? '?'}»; ` +
          `записів ${t._count.activities}, залишаються`
      );
  }

  if (plans.some((p) => p.plan.kind === 'unexpected') || !navch) {
    console.log('\nВідмовлено: є рядок, який скрипт не розуміє (див. вище). Нічого не змінено.');
    process.exitCode = 1;
    return;
  }
  if (!apply) {
    console.log('\nНічого не змінено. Запустіть з --apply.');
    return;
  }
  if (adding.length === 0 && moving.length === 0) {
    console.log('\nНічого оновлювати.');
    return;
  }

  await prisma.$transaction(async (tx) => {
    for (const a of adding) {
      await tx.activityType.update({
        where: { id: a.id },
        data: {
          coefficientNote: a.data.coefficientNote,
          evidenceFields: a.data.evidenceFields as unknown as Prisma.InputJsonValue,
        },
      });
    }
    for (const t of moving) {
      await tx.activityType.update({
        where: { id: t.id },
        data: { verifyingDivisionId: navch.id },
      });
    }
  });
  console.log(
    `\nГотово: 1.7 оновлено ${adding.length}, 2.6 передано ${moving.length}. Бали не змінено.`
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
