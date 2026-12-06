import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { db } from '@/lib/db';
import type { Prisma } from '@/lib/generated/prisma/client';
import { diffChanges } from '@/lib/audit';
import { recomputeRatingEntry } from '@/lib/rating/recompute';
import { computeScore } from '@/lib/rating/scoring';
import { parseTypeSpecs } from '@/validations/activity-type-spec';
import { schemaForFields } from '@/validations/activity-evidence';
import { fullStaffName } from '@/lib/staff-name';

// Put rating entries on somebody's behalf, from a file (owner, 2026-12-04: a person
// entered her works into the science plan and not into the rating; the owner decided
// which of them count). It does what «Додати» does for the НПП — the form's own schema
// judges the evidence, the score is computed from the indicator, the entry is
// APPROVED, the person's total is recomputed, an audit line is written — and nothing
// else: no section lock, freeze or plan gate is asked, because this is ADMIN's hand.
//
//   pnpm db:rating-add-entries --file entries.json            report only
//   pnpm db:rating-add-entries --file entries.json --apply    write
//
// entries.json: [{ "email": "...", "code": "conf_ukraine", "evidence": { "title": "..." } }]
// The file names people, so keep it out of git. An entry the person already holds
// (same indicator, same evidence) is skipped, so a second run adds nothing.

const apply = process.argv.includes('--apply');
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};

type Wanted = { email: string; code: string; evidence: Record<string, unknown> };

async function main() {
  const file = arg('--file');
  if (!file) throw new Error('Потрібен --file entries.json');
  const wanted = JSON.parse(readFileSync(file, 'utf8')) as Wanted[];
  console.log(`${wanted.length} записів${apply ? '' : ' (звіт, нічого не записано)'}\n`);

  let added = 0;
  const touched = new Map<string, number>();
  for (const w of wanted) {
    const staff = await db.staff.findFirst({
      where: { email: { equals: w.email, mode: 'insensitive' } },
      select: { id: true, lastName: true, firstName: true, patronymic: true },
    });
    if (!staff) throw new Error(`Не знайдено: ${w.email}`);
    const type = await db.activityType.findFirst({
      where: { code: w.code, isActive: true, template: { isActive: true, status: 'OPEN' } },
      select: {
        id: true,
        code: true,
        label: true,
        itemNumber: true,
        coefficient: true,
        maxPerYear: true,
        inputSource: true,
        evidenceFields: true,
        scoring: true,
        template: { select: { year: true } },
      },
    });
    if (!type) throw new Error(`Показник ${w.code} не знайдено у відкритому році`);
    const year = type.template.year;
    const specs = parseTypeSpecs(type);
    const parsed = schemaForFields(specs.fields, specs.scoring, { ratingYear: year }).safeParse(
      w.evidence
    );
    if (!parsed.success) {
      throw new Error(
        `Невірні дані для ${w.code}: ${JSON.stringify(parsed.error.issues).slice(0, 300)}`
      );
    }
    const { computedValue, score } = computeScore(
      {
        code: type.code,
        coefficient: type.coefficient,
        scoring: specs.scoring,
        evidenceFields: specs.fields,
      },
      parsed.data
    );

    const mine = await db.activity.findMany({
      where: { staffId: staff.id, activityTypeId: type.id, year, status: { not: 'REMOVED' } },
      select: { evidence: true },
    });
    const canon = (v: unknown): string =>
      JSON.stringify(v, (_k, x) =>
        x && typeof x === 'object' && !Array.isArray(x)
          ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => a.localeCompare(b)))
          : x
      );
    const same = mine.some((m) => canon(m.evidence) === canon(parsed.data));
    const overCap = type.maxPerYear !== null && mine.length >= type.maxPerYear;
    const verdict = same
      ? 'вже є — пропускаю'
      : overCap
        ? `ліміт ${type.maxPerYear} — пропускаю`
        : 'ДОДАТИ';
    console.log(
      `${verdict.padEnd(22)} ${type.itemNumber.padEnd(5)} ${String(score).padStart(5)} б.  ${fullStaffName(staff)}  ${String(w.evidence.title ?? '').slice(0, 70)}`
    );
    if (same || overCap || !apply) continue;

    await db.$transaction(async (tx) => {
      const activity = await tx.activity.create({
        data: {
          staffId: staff.id,
          activityTypeId: type.id,
          year,
          evidence: parsed.data as Prisma.InputJsonValue,
          computedValue,
          score,
          status: 'APPROVED',
          submittedByRole: 'NPP',
          approvedAt: new Date(),
        },
      });
      await tx.auditLog.create({
        data: {
          action: 'CREATE',
          entity: 'Activity',
          entityId: activity.id,
          label: `${fullStaffName(staff)} — ${type.label}`,
          userId: null,
          changes: diffChanges({}, { score, status: 'APPROVED' }),
        },
      });
    });
    touched.set(staff.id, year);
    added++;
  }

  for (const [staffId, year] of touched) {
    await db.$transaction((tx) => recomputeRatingEntry(tx, staffId, year));
  }
  console.log(
    apply
      ? `\nДодано: ${added}.`
      : '\nЦе звіт. Щоб записати — додайте --apply (після резервної копії).'
  );
}

main().finally(() => db.$disconnect());
