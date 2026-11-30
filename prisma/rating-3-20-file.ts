import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../lib/generated/prisma/client';
import type { Prisma } from '../lib/generated/prisma/client';
import { CODE, planForm } from './rating-3-20-file-plan';

// Rating 3.20 «Наукове консультування установ, організацій» is proved by a link,
// a PDF, both or neither (owner, 2026-11-30).
//
//   pnpm db:rating-3-20-file           — report only, writes nothing
//   pnpm db:rating-3-20-file --apply   — write
//
// Every OPEN year's 3.20 form: the link box becomes optional and an optional
// «Підтвердний документ (PDF)» box follows it (owner, 2026-11-30: both optional).
// A form the first version of this script changed (link hidden, PDF required) is
// brought to the same shape. No entry or score moves. Needs the `RatingFile`
// migration (20261130120000) deployed first.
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
      template: { select: { year: true } },
      _count: { select: { activities: true } },
    },
    orderBy: { template: { year: 'asc' } },
  });

  console.log('3.20 — посилання і PDF, обидва необов’язкові');
  if (types.length === 0) console.log('  показника 3.20 немає у відкритих роках');
  const changes: { id: string; evidenceFields: Prisma.InputJsonValue }[] = [];
  for (const t of types) {
    const head = `  ${t.template.year} «${t.label}» (записів: ${t._count.activities}, не змінюються)`;
    const plan = planForm(t.evidenceFields);
    if (plan.kind === 'done') console.log(`${head}: вже оновлено — пропущено`);
    else if (plan.kind === 'unexpected') console.log(`${head}: НЕ ОНОВЛЕНО — ${plan.reason}`);
    else {
      console.log(`${head}: посилання і «Підтвердний документ (PDF)» — необов’язкові`);
      changes.push({
        id: t.id,
        evidenceFields: plan.evidenceFields as unknown as Prisma.InputJsonValue,
      });
    }
  }

  if (!apply) {
    console.log(`\nЗвіт: форм ${changes.length}. --apply, щоб записати.`);
    return;
  }
  await prisma.$transaction(async (tx) => {
    for (const c of changes) {
      await tx.activityType.update({
        where: { id: c.id },
        data: { evidenceFields: c.evidenceFields },
      });
    }
  });
  console.log(`\nЗаписано: форм ${changes.length}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
