import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../lib/generated/prisma/client';
import type { Prisma } from '../lib/generated/prisma/client';
import { planGroupSplit } from './rating-2-6-group-plan';

// Rating 2.6 (owner, 2026-12-18), every OPEN year:
//
//   - the points are split among a development group: the Навчальний відділ
//     names the other members on one НПП's cell and each gets N ÷ M
//     (`splitsAmongGroup`); the bulk group dialog is switched off for it;
//   - «Спеціальність» becomes «Рівень вищої освіти» + «Освітня програма» —
//     typed on «Розробка», picked from the programme list on «Оновлення».
//
//   pnpm db:rating-2-6-group           — report only, writes nothing
//   pnpm db:rating-2-6-group --apply   — write
//
// Run AFTER `migrate deploy` and `pnpm db:import-programmes --apply`: without
// a list, «Оновлення» keeps showing a text box. What a row becomes:
// `./rating-2-6-group-plan.ts`.
//
// No entry and no score moves. Saved entries keep their text and their points;
// each is a group of one until an editor opens it and adds members.

const CODES = ['curriculum_development', 'curriculum_update'];

const adapter = new PrismaPg(process.env.DATABASE_URL!);
const prisma = new PrismaClient({ adapter });

const apply = process.argv.includes('--apply');

async function main() {
  const types = await prisma.activityType.findMany({
    where: { code: { in: CODES }, template: { status: 'OPEN' } },
    select: {
      id: true,
      code: true,
      itemNumber: true,
      label: true,
      evidenceFields: true,
      splitsAmongGroup: true,
      entityFirstEntry: true,
      template: { select: { year: true } },
      _count: { select: { activities: true } },
    },
    orderBy: [{ template: { year: 'asc' } }, { order: 'asc' }],
  });
  const programmes = await prisma.educationalProgramme.count({ where: { isActive: true } });

  console.log('2.6 — бали діляться між учасниками групи; «Освітня програма»');
  console.log(`  освітніх програм у базі: ${programmes}`);
  if (programmes === 0) {
    console.log('  (спершу pnpm db:import-programmes --apply — інакше «Оновлення» лишиться полем)');
  }
  if (types.length === 0) console.log('  показників 2.6 немає у відкритих роках');

  const plans = types.map((t) => ({ type: t, plan: planGroupSplit(t) }));
  for (const { type, plan } of plans) {
    const head = `  ${type.template.year}, п. ${type.itemNumber} «${type.label}»`;
    if (plan.kind === 'done') console.log(`${head}: вже так — пропущено`);
    else if (plan.kind === 'unexpected') console.log(`${head}: НЕ ОНОВЛЕНО — ${plan.reason}`);
    else
      console.log(
        `${head}: ${plan.formChanged ? 'нова форма, ' : ''}ділення між учасниками групи; ` +
          `записів ${type._count.activities}, залишаються як є`
      );
  }

  if (plans.some((p) => p.plan.kind === 'unexpected')) {
    console.log('\nВідмовлено: є рядок, який скрипт не розуміє (див. вище). Нічого не змінено.');
    process.exitCode = 1;
    return;
  }
  const updating = plans.flatMap(({ type, plan }) =>
    plan.kind === 'update' ? [{ id: type.id, data: plan.data }] : []
  );
  if (!apply) {
    console.log('\nНічого не змінено. Запустіть з --apply.');
    return;
  }
  if (updating.length === 0) {
    console.log('\nНічого оновлювати.');
    return;
  }

  await prisma.$transaction(async (tx) => {
    for (const u of updating) {
      await tx.activityType.update({
        where: { id: u.id },
        data: {
          evidenceFields: u.data.evidenceFields as unknown as Prisma.InputJsonValue,
          splitsAmongGroup: u.data.splitsAmongGroup,
          entityFirstEntry: u.data.entityFirstEntry,
        },
      });
    }
  });
  console.log(`\nГотово: оновлено ${updating.length}. Бали не змінено.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
