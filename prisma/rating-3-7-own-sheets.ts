import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../lib/generated/prisma/client';
import type { Prisma } from '../lib/generated/prisma/client';
import { computeScore } from '../lib/specs/scoring';
import type { EvidenceField } from '../lib/rating/evidence-fields';
import type { ScoringSpec } from '../lib/specs/scoring';
import {
  OWN_SHEETS_CODES,
  WHOLE_BOOK_SHEETS,
  planEntry,
  planForm,
} from './rating-3-7-own-sheets-plan';

// Rating 3.7 asks the whole book AND the person's own part (owner, 2026-11-29).
// A chapter in a collective monograph was typed as the whole book (1,7 sheets,
// 1 co-author), so Характеристика п.3 («the book ≥ 5 sheets») failed it.
//
//   pnpm db:rating-3-7-own-sheets           — report only, writes nothing
//   pnpm db:rating-3-7-own-sheets --apply   — write
//
// 1. Every OPEN year's 3.7 form: «Кількість співавторів» → «Мій обсяг (друк.
//    арк.)», «Друкованих аркушів» → «Обсяг усього видання (друк. арк.)», the rule
//    gains `ownShare`.
// 2. Every entry of those forms gets both numbers: the 8 chapters the owner
//    accepted get the whole book's size, the others keep the book as typed. The
//    own part is what each scored on, so no score and no п.3 answer moves —
//    checked, and a mismatch stops it. Without this an old entry would show the
//    book alone, its co-authors count gone from the form that prints it.
// Running it again changes nothing.

const adapter = new PrismaPg(process.env.DATABASE_URL!);
const prisma = new PrismaClient({ adapter });
const apply = process.argv.includes('--apply');

type Rule = { fields: EvidenceField[]; scoring: ScoringSpec };

async function main() {
  const types = await prisma.activityType.findMany({
    where: { code: { in: [...OWN_SHEETS_CODES] }, template: { status: 'OPEN' } },
    select: {
      id: true,
      code: true,
      label: true,
      coefficient: true,
      coefficientNote: true,
      evidenceFields: true,
      scoring: true,
      template: { select: { year: true } },
    },
    orderBy: [{ template: { year: 'asc' } }, { order: 'asc' }],
  });

  console.log('1. Форма 3.7');
  if (types.length === 0) console.log('  показників 3.7 немає у відкритих роках');
  const formChanges: { id: string; data: Prisma.ActivityTypeUpdateInput }[] = [];
  // The rule each type will score with, to check the entries against
  const ruleOf = new Map<string, Rule>();
  for (const t of types) {
    const head = `  ${t.template.year} «${t.label}»`;
    const plan = planForm(t);
    if (plan.kind === 'done') {
      console.log(`${head}: вже оновлено — пропущено`);
      ruleOf.set(t.id, {
        fields: t.evidenceFields as unknown as EvidenceField[],
        scoring: t.scoring as unknown as ScoringSpec,
      });
    } else if (plan.kind === 'unexpected') {
      console.log(`${head}: НЕ ОНОВЛЕНО — ${plan.reason}`);
    } else {
      console.log(`${head}: співавтори → «Мій обсяг»; примітка «${plan.coefficientNote}»`);
      formChanges.push({
        id: t.id,
        data: {
          evidenceFields: plan.evidenceFields as unknown as Prisma.InputJsonValue,
          scoring: plan.scoring as unknown as Prisma.InputJsonValue,
          coefficientNote: plan.coefficientNote,
        },
      });
      ruleOf.set(t.id, { fields: plan.evidenceFields, scoring: plan.scoring });
    }
  }

  console.log('\n2. Записи 3.7 — у два поля');
  const entries = await prisma.activity.findMany({
    where: { activityTypeId: { in: types.map((t) => t.id) } },
    select: {
      id: true,
      evidence: true,
      activityTypeId: true,
      staff: { select: { lastName: true, firstName: true } },
    },
    orderBy: [{ staff: { lastName: 'asc' } }],
  });
  const entryChanges: { id: string; label: string; from: unknown; to: Record<string, unknown> }[] =
    [];
  let stop = false;
  let done = 0;
  for (const a of entries) {
    const accepted = WHOLE_BOOK_SHEETS[a.id];
    const who = `${a.staff.lastName} ${a.staff.firstName}`;
    const head = `  ${who}${accepted ? ' (прийнятий розділ)' : ''}`;
    const rule = ruleOf.get(a.activityTypeId);
    const type = types.find((t) => t.id === a.activityTypeId)!;
    if (!rule) {
      console.log(`${head}: форма не оновлена — пропущено`);
      continue;
    }
    const before = a.evidence as Record<string, unknown>;
    const plan = planEntry(before, accepted?.whole);
    if (plan.kind === 'done') {
      done++;
      continue;
    }
    if (plan.kind === 'unexpected') {
      console.log(`${head}: НЕ ОНОВЛЕНО — ${plan.reason}`);
      continue;
    }
    // Nothing may score differently: the new shape under the new rule against the
    // old shape under the old one (the stored score is frozen and not rewritten)
    const scoreOf = (fields: unknown, scoring: unknown, evidence: unknown) =>
      computeScore(
        {
          code: type.code,
          coefficient: type.coefficient,
          scoring: scoring as ScoringSpec,
          evidenceFields: fields as EvidenceField[],
        },
        evidence
      ).score;
    const was = scoreOf(type.evidenceFields, type.scoring, before);
    const now = scoreOf(rule.fields, rule.scoring, plan.evidence);
    if (was !== now) {
      console.log(`${head}: ! бал змінився б ${was} → ${now} — зупинено`);
      stop = true;
      continue;
    }
    const co = Number(before.coAuthors) > 1 ? `, співавторів було ${before.coAuthors}` : '';
    console.log(
      `${head}: видання ${plan.evidence.sheets}, мій обсяг ${plan.own}${co}; бал ${now} без змін`
    );
    entryChanges.push({
      id: a.id,
      label:
        `П. 3.7 ${who}: обсяг усього видання і мій обсяг` +
        `${accepted ? ', прийнятий розділ' : ''} (db:rating-3-7-own-sheets)`,
      from: before,
      to: plan.evidence,
    });
  }
  if (done > 0) console.log(`  вже оновлено раніше: ${done}`);

  if (stop) {
    console.log('\nЗупинено: бал змінився б. Нічого не записано.');
    process.exitCode = 1;
    return;
  }
  if (!apply) {
    console.log(
      `\nЗвіт: форм ${formChanges.length}, записів ${entryChanges.length}. --apply, щоб записати.`
    );
    return;
  }

  await prisma.$transaction(async (tx) => {
    for (const c of formChanges) {
      await tx.activityType.update({ where: { id: c.id }, data: c.data });
    }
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
          label: c.label,
          changes: { evidence: { from: c.from, to: c.to } } as Prisma.InputJsonValue,
          userId: null,
        },
      });
    }
  });
  console.log(`\nЗаписано: форм ${formChanges.length}, записів ${entryChanges.length}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
