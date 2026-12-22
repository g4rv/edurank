import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../lib/generated/prisma/client';
import type { Prisma } from '../lib/generated/prisma/client';
import { CODES_2_4, planProgrammeForm } from './rating-2-4-programmes-plan';

// Rating 2.4 (owner, 2026-12-22), every OPEN year: «Освітня програма» is asked
// the way 2.6 asks it — «Рівень вищої освіти», then the programme from the
// university's list (typed on «Розробка»). The points are NOT split.
//
//   pnpm db:rating-2-4-programmes           — report only, writes nothing
//   pnpm db:rating-2-4-programmes --apply   — write
//
// Run AFTER `pnpm db:import-programmes --apply`. No entry and no score moves.

const adapter = new PrismaPg(process.env.DATABASE_URL!);
const prisma = new PrismaClient({ adapter });

const apply = process.argv.includes('--apply');

async function main() {
  const types = await prisma.activityType.findMany({
    where: { code: { in: CODES_2_4 }, template: { status: 'OPEN' } },
    select: {
      id: true,
      code: true,
      itemNumber: true,
      label: true,
      evidenceFields: true,
      template: { select: { year: true } },
      _count: { select: { activities: true } },
    },
    orderBy: [{ template: { year: 'asc' } }, { order: 'asc' }],
  });
  const programmes = await prisma.educationalProgramme.count({ where: { isActive: true } });

  console.log('2.4 — «Рівень вищої освіти» та «Освітня програма» зі списку');
  console.log(`  освітніх програм у базі: ${programmes}`);
  if (programmes === 0) {
    console.log('  (спершу pnpm db:import-programmes --apply — інакше програма лишиться полем)');
  }
  if (types.length === 0) console.log('  показників 2.4 немає у відкритих роках');

  const plans = types.map((t) => ({ type: t, plan: planProgrammeForm(t) }));
  for (const { type, plan } of plans) {
    const head = `  ${type.template.year}, п. ${type.itemNumber} «${type.label}»`;
    if (plan.kind === 'done') console.log(`${head}: вже так — пропущено`);
    else if (plan.kind === 'unexpected') console.log(`${head}: НЕ ОНОВЛЕНО — ${plan.reason}`);
    else console.log(`${head}: нова форма; записів ${type._count.activities}, залишаються як є`);
  }

  if (plans.some((p) => p.plan.kind === 'unexpected')) {
    console.log('\nВідмовлено: є рядок, який скрипт не розуміє (див. вище). Нічого не змінено.');
    process.exitCode = 1;
    return;
  }
  const updating = plans.flatMap(({ type, plan }) =>
    plan.kind === 'update' ? [{ id: type.id, evidenceFields: plan.evidenceFields }] : []
  );
  if (!apply) {
    console.log('\nНічого не змінено. Запустіть з --apply.');
    return;
  }
  if (updating.length === 0) {
    console.log('\nНічого оновлювати.');
    return;
  }

  await prisma.$transaction(
    updating.map((u) =>
      prisma.activityType.update({
        where: { id: u.id },
        data: { evidenceFields: u.evidenceFields as unknown as Prisma.InputJsonValue },
      })
    )
  );
  console.log(`\nГотово: оновлено ${updating.length}. Записи й бали не змінено.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
