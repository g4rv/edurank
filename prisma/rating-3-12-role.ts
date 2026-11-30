import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../lib/generated/prisma/client';
import type { Prisma } from '../lib/generated/prisma/client';
import { CODE, planEntry, planType } from './rating-3-12-role-plan';

// Rating 3.12 «Захист під керівництвом НПП» separates who enters it (owner,
// 2026-11-30): the SUPERVISOR's entry feeds Характеристика п.6; a DEFENDER who
// enters their own defence gets the rating points only.
//
//   pnpm db:rating-3-12-role           — report only, writes nothing
//   pnpm db:rating-3-12-role --apply   — write
//
// 1. Every OPEN year's 3.12 form gains «Моя роль» (first, required, with a note),
//    and its п.6 link reads «only the supervisor».
// 2. Every entry of those forms gets its role by the owner's rule: the form asked
//    for the defender's name, so whoever entered their OWN surname is the
//    defender; everybody else supervised. Points do not move (they follow the
//    degree). The defenders are listed — they drop out of п.6.
// Running it again changes nothing.

const adapter = new PrismaPg(process.env.DATABASE_URL!);
const prisma = new PrismaClient({ adapter });
const apply = process.argv.includes('--apply');

async function main() {
  const types = await prisma.activityType.findMany({
    where: { code: CODE, template: { status: 'OPEN' } },
    select: {
      id: true,
      label: true,
      evidenceFields: true,
      licencePositions: true,
      template: { select: { year: true } },
    },
    orderBy: { template: { year: 'asc' } },
  });

  console.log('1. Форма 3.12');
  if (types.length === 0) console.log('  показника 3.12 немає у відкритих роках');
  const typeChanges: { id: string; data: Prisma.ActivityTypeUpdateInput }[] = [];
  for (const t of types) {
    const head = `  ${t.template.year} «${t.label}»`;
    const plan = planType(t);
    if (plan.kind === 'done') {
      console.log(`${head}: вже оновлено — пропущено`);
      continue;
    }
    console.log(`${head}: + «Моя роль»; п.6 — лише науковий керівник`);
    typeChanges.push({
      id: t.id,
      data: {
        evidenceFields: plan.evidenceFields as unknown as Prisma.InputJsonValue,
        licencePositions: plan.licencePositions as unknown as Prisma.InputJsonValue,
      },
    });
  }

  console.log('\n2. Записи 3.12 — роль');
  const entries = await prisma.activity.findMany({
    where: { activityTypeId: { in: types.map((t) => t.id) } },
    select: {
      id: true,
      evidence: true,
      staff: { select: { lastName: true, firstName: true } },
    },
    orderBy: [{ staff: { lastName: 'asc' } }],
  });
  const entryChanges: { id: string; who: string; from: unknown; to: Record<string, unknown> }[] =
    [];
  let supervisors = 0;
  let done = 0;
  for (const a of entries) {
    const evidence = a.evidence as Record<string, unknown>;
    const plan = planEntry(evidence, a.staff.lastName);
    if (plan.kind === 'done') {
      done++;
      continue;
    }
    const who = `${a.staff.lastName} ${a.staff.firstName}`;
    if (plan.role === 'defender') {
      console.log(`  здобувач: ${who} — «${String(evidence.candidate ?? '')}» (виходить з п.6)`);
    } else supervisors++;
    entryChanges.push({ id: a.id, who, from: evidence, to: { ...evidence, role: plan.role } });
  }
  console.log(`  науковий керівник: ${supervisors}`);
  if (done > 0) console.log(`  вже з роллю: ${done}`);

  if (!apply) {
    console.log(
      `\nЗвіт: форм ${typeChanges.length}, записів ${entryChanges.length}. --apply, щоб записати.`
    );
    return;
  }
  await prisma.$transaction(async (tx) => {
    for (const c of typeChanges)
      await tx.activityType.update({ where: { id: c.id }, data: c.data });
    for (const c of entryChanges) {
      await tx.activity.update({
        where: { id: c.id },
        data: { evidence: c.to as Prisma.InputJsonValue },
      });
      await tx.auditLog.create({
        data: {
          action: 'UPDATE',
          entity: 'Activity',
          entityId: c.id,
          label: `П. 3.12 ${c.who}: роль «${c.to.role === 'defender' ? 'здобувач' : 'науковий керівник'}» (db:rating-3-12-role)`,
          changes: { role: { from: null, to: c.to.role } } as Prisma.InputJsonValue,
          userId: null,
        },
      });
    }
  });
  console.log(`\nЗаписано: форм ${typeChanges.length}, записів ${entryChanges.length}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
