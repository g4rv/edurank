import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../lib/generated/prisma/client';
import { parseSectionList, sectionListText } from '../lib/rating/inspection';

// «Перегляд рейтингу» (owner, 2026-12-21): who may read which rating sections,
// read-only, every НПП, every year. A personal grant on the Staff row, not a
// role and not a division switch — one person asked for it (the проректор з
// наукової роботи, Розділ 3), and V2 redoes permissions. ADMIN sets
// it on the person's page (owner, 2026-12-22); this lists every grant at once
// and is the way in when nobody can reach the page.
//
//   pnpm db:rating-inspector                                     — who has a grant now
//   pnpm db:rating-inspector --email x@uhsp.edu.ua --sections 3  — report what would change
//   pnpm db:rating-inspector --email x@uhsp.edu.ua --sections 3 --apply
//   pnpm db:rating-inspector --email x@uhsp.edu.ua --clear --apply  — take it away
//
// Audited as an UPDATE of the person, like any other change to their record.
// The page reads the grant on every load, so it applies at once.

const adapter = new PrismaPg(process.env.DATABASE_URL!);
const prisma = new PrismaClient({ adapter });

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const clear = args.includes('--clear');
const valueOf = (flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main() {
  const email = valueOf('--email')?.trim().toLowerCase();

  if (!email) {
    const granted = await prisma.staff.findMany({
      where: { NOT: { ratingInspectSections: { isEmpty: true } } },
      select: {
        email: true,
        lastName: true,
        firstName: true,
        ratingInspectSections: true,
        archivedAt: true,
      },
      orderBy: { lastName: 'asc' },
    });
    console.log('Перегляд рейтингу — у кого є доступ:');
    if (granted.length === 0) console.log('  ні в кого');
    for (const g of granted) {
      console.log(
        `  ${g.lastName} ${g.firstName} <${g.email}>: ${sectionListText(g.ratingInspectSections)}` +
          (g.archivedAt ? ' (архівовано — не діє)' : '')
      );
    }
    console.log('\nЩоб змінити: --email <адреса> --sections 3 (або --clear), потім --apply.');
    return;
  }

  let wanted: number[];
  if (clear) wanted = [];
  else {
    const text = valueOf('--sections');
    if (!text) {
      console.error('Вкажіть --sections (наприклад 3 або 3,4) чи --clear.');
      process.exitCode = 1;
      return;
    }
    const parsed = parseSectionList(text);
    if ('error' in parsed) {
      console.error(`--sections: ${parsed.error}. Нічого не змінено.`);
      process.exitCode = 1;
      return;
    }
    wanted = parsed;
  }

  const person = await prisma.staff.findFirst({
    // Case-insensitive: rows saved before 2026-10-08 may still hold capitals
    where: { email: { equals: email, mode: 'insensitive' } },
    select: {
      id: true,
      email: true,
      lastName: true,
      firstName: true,
      patronymic: true,
      role: true,
      archivedAt: true,
      ratingInspectSections: true,
    },
  });
  if (!person) {
    console.error(`Немає працівника з адресою ${email}. Нічого не змінено.`);
    process.exitCode = 1;
    return;
  }
  const name = `${person.lastName} ${person.firstName} ${person.patronymic}`;
  const before = [...person.ratingInspectSections].sort((a, b) => a - b);

  console.log(`${name} <${person.email}>`);
  console.log(`  зараз: ${sectionListText(before)}`);
  console.log(`  буде:  ${sectionListText(wanted)}`);
  if (person.role === 'ADMIN') console.log('  (адміністратор і так бачить усі розділи)');
  if (person.archivedAt)
    console.log('  (запис архівовано: доступ не діятиме, доки його не відновлять)');

  if (before.join(',') === wanted.join(',')) {
    console.log('\nВже так — нічого не змінено.');
    return;
  }
  if (!apply) {
    console.log('\nНічого не змінено. Запустіть з --apply.');
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.staff.update({
      where: { id: person.id },
      data: { ratingInspectSections: wanted },
    });
    await tx.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'Staff',
        entityId: person.id,
        label: `${name}: перегляд розділів рейтингу (db:rating-inspector)`,
        changes: {
          ratingInspectSections: { from: sectionListText(before), to: sectionListText(wanted) },
        },
        userId: null,
      },
    });
  });
  console.log('\nГотово.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
