import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../lib/generated/prisma/client';
import type { ProgrammeLevel } from '../lib/generated/prisma/client';

// The university's освітні програми into `EducationalProgramme` (owner,
// 2026-12-18). The list is the owner's «Освітні програми УГСП 2026-2027 н.р.»,
// transcribed once into lib/educational-programmes/programmes-2026-2027.json
// with three fixes: the stray «« before a магістр «Середня освіта
// (Математика)», the Cyrillic «В5» spelled as the Latin «B5» every other code
// uses, and «ОНП Психологія» kept as a programme of its own.
//
//   pnpm db:import-programmes                 — report only, writes nothing
//   pnpm db:import-programmes --apply         — write
//   pnpm db:import-programmes --file <path>   — another year's list
//
// Upserts on (рівень, назва) and NEVER deletes: rating entries store the name
// as text, so nothing breaks when a programme goes. One that is on no new list
// is only reported; making it inactive is a later decision (the coming
// «Освітні програми» page).

interface Row {
  level: ProgrammeLevel;
  name: string;
  specialityCode: string;
}

const adapter = new PrismaPg(process.env.DATABASE_URL!);
const prisma = new PrismaClient({ adapter });

const apply = process.argv.includes('--apply');
const fileArg = process.argv.indexOf('--file');
const file = resolve(
  fileArg > 0 ? process.argv[fileArg + 1] : 'lib/educational-programmes/programmes-2026-2027.json'
);

async function main() {
  const rows = JSON.parse(readFileSync(file, 'utf8')) as Row[];
  const stored = await prisma.educationalProgramme.findMany({
    select: { id: true, level: true, name: true, specialityCode: true, isActive: true },
  });
  const key = (r: { level: string; name: string }) => `${r.level}|${r.name}`;
  const byKey = new Map(stored.map((s) => [key(s), s]));
  const inFile = new Set(rows.map(key));

  const created = rows.filter((r) => !byKey.has(key(r)));
  const changed = rows.filter((r) => {
    const s = byKey.get(key(r));
    return s && (s.specialityCode !== r.specialityCode || !s.isActive);
  });
  const missing = stored.filter((s) => s.isActive && !inFile.has(key(s)));

  console.log(`Файл: ${file} — ${rows.length} програм`);
  console.log(`  нових: ${created.length}`);
  for (const r of created) console.log(`    + ${r.level} «${r.name}» (${r.specialityCode})`);
  console.log(`  змінено (код спеціальності або знову активна): ${changed.length}`);
  for (const r of changed) console.log(`    ~ ${r.level} «${r.name}» (${r.specialityCode})`);
  console.log(`  без змін: ${rows.length - created.length - changed.length}`);
  if (missing.length > 0) {
    console.log(`  у базі, але не у файлі (НЕ змінюються): ${missing.length}`);
    for (const s of missing) console.log(`    ? ${s.level} «${s.name}»`);
  }

  if (!apply) {
    console.log('\nНічого не записано. Запустіть з --apply, щоб записати.');
    return;
  }

  await prisma.$transaction(async (tx) => {
    for (const r of [...created, ...changed]) {
      await tx.educationalProgramme.upsert({
        where: { level_name: { level: r.level, name: r.name } },
        create: { level: r.level, name: r.name, specialityCode: r.specialityCode },
        update: { specialityCode: r.specialityCode, isActive: true },
      });
    }
  });
  console.log(`\nЗаписано: ${created.length + changed.length}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
