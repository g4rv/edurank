import 'dotenv/config';
import { db } from '@/lib/db';
import { diffChanges } from '@/lib/audit';
import { recomputeRatingEntry } from '@/lib/rating/recompute';
import { computeScore } from '@/lib/specs/scoring';
import { multiplied } from '@/lib/rating/multiplier';
import { parseTypeSpecs } from '@/validations/activity-type-spec';
import { fullStaffName } from '@/lib/staff-name';

// Rating 3.8 «Квартиль» chosen against the journal's real quartile (owner,
// 2026-12-06). Each co-author picks the quartile on their own entry and nothing
// compares them: two co-authors of Eastern-European Journal of Enterprise
// Technologies articles picked Q2, the others Q3-4. The journal was Q2 only in
// 2019 and 2021 (owner) — ННВ's list of 2026-11-17 says Q3 too.
//
//   pnpm tsx prisma/rating-cat-a-journal-quartile.ts          — report only
//   pnpm tsx prisma/rating-cat-a-journal-quartile.ts --apply  — write
//
// Open years only. Each entry gets the journal's quartile, its score is computed
// again from the row's own scoring (an admin's multiplier kept), an audit line
// is written and the person's totals are recomputed. Another journal is one more
// line in JOURNALS.

const CODE = 'publication_cat_a';

/** DOI prefix → the quartile option it must carry */
const JOURNALS: { name: string; doiPrefix: string; option: string }[] = [
  {
    name: 'Eastern-European Journal of Enterprise Technologies',
    doiPrefix: '10.15587/1729-4061.',
    option: 'q3_4',
  },
];

const apply = process.argv.includes('--apply');
const bareDoi = (d: unknown) =>
  typeof d === 'string'
    ? d
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\/(dx\.)?doi\.org\//, '')
    : '';

async function main() {
  const types = await db.activityType.findMany({
    where: { code: CODE, template: { status: 'OPEN' } },
    select: {
      id: true,
      code: true,
      coefficient: true,
      evidenceFields: true,
      scoring: true,
      template: { select: { year: true } },
    },
  });
  let wrong = 0;
  const staffYears = new Set<string>();
  for (const type of types) {
    const specs = parseTypeSpecs(type);
    const options = new Map(
      (
        specs.fields.find((f) => f.name === 'option') as
          | { options?: { value: string; label: string }[] }
          | undefined
      )?.options?.map((o) => [o.value, o.label]) ?? []
    );
    const entries = await db.activity.findMany({
      where: { activityTypeId: type.id, status: 'APPROVED' },
      select: {
        id: true,
        staffId: true,
        evidence: true,
        score: true,
        multiplier: true,
        staff: { select: { lastName: true, firstName: true, patronymic: true } },
      },
    });
    console.log(`${type.template.year}: записів 3.8 — ${entries.length}`);
    for (const j of JOURNALS) {
      if (!options.has(j.option))
        throw new Error(`${type.template.year}: немає варіанта «${j.option}» у 3.8`);
      const of = entries.filter((e) =>
        bareDoi((e.evidence as Record<string, unknown>)?.doi).startsWith(j.doiPrefix)
      );
      const off = of.filter((e) => (e.evidence as Record<string, unknown>).option !== j.option);
      console.log(
        `  ${j.name}: записів ${of.length}, з іншим квартилем ${off.length} → «${options.get(j.option)}»`
      );
      for (const e of off) {
        const ev = e.evidence as Record<string, unknown>;
        const evidence = { ...ev, option: j.option };
        const { computedValue, score: base } = computeScore(
          {
            code: type.code,
            coefficient: type.coefficient,
            scoring: specs.scoring,
            evidenceFields: specs.fields,
          },
          evidence
        );
        const score = multiplied(base, e.multiplier);
        const name = fullStaffName(e.staff);
        console.log(
          `    ${name} | ${options.get(String(ev.option)) ?? ev.option} → ${options.get(j.option)} | бал ${e.score} → ${score} | ${bareDoi(ev.doi)}`
        );
        wrong++;
        if (!apply) continue;
        await db.$transaction(async (tx) => {
          await tx.activity.update({
            where: { id: e.id },
            data: { evidence, computedValue, score },
          });
          await tx.auditLog.create({
            data: {
              action: 'UPDATE',
              entity: 'Activity',
              entityId: e.id,
              label: `${name} — 3.8, квартиль журналу ${j.name}`,
              userId: null,
              changes: diffChanges(
                { option: String(ev.option), score: e.score },
                { option: j.option, score }
              ),
            },
          });
        });
        staffYears.add(`${e.staffId}|${type.template.year}`);
      }
    }
  }
  if (!apply) {
    console.log(
      `\nЦе звіт. Нічого не змінено. Записів до виправлення: ${wrong}. Щоб виправити — додайте --apply.`
    );
    return;
  }
  for (const key of staffYears) {
    const [staffId, year] = key.split('|');
    await db.$transaction((tx) => recomputeRatingEntry(tx, staffId, Number(year)));
  }
  console.log(`\nВиправлено ${wrong} записів, підсумки перераховано для ${staffYears.size} людей.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
