import 'dotenv/config';
import { db } from '@/lib/db';
import { diffChanges } from '@/lib/audit';
import { fullStaffName } from '@/lib/staff-name';

// Cut ONE person's science plan down to the norm (owner, 2026-12-04: she planned
// 9 622 h, so the fact owed 9 622 h; her real norm is 500 × 0,75 = 375 h).
//
//   pnpm db:science-plan-shrink --email <e> --keep "<вид роботи, початок назви>"           report
//   pnpm db:science-plan-shrink --email <e> --keep "<…>" --apply                          write
//
// Rows of the kept вид stay and are scaled in proportion so the plan totals EXACTLY
// 500 × ставка (largest remainder, integer hundredths); every other row is deleted.
// Records point at no row here, and a row delete would only null `planRowId` anyway.
// The plan stays locked and its `rateHundredths` is untouched. Take a backup first.

const apply = process.argv.includes('--apply');
const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i > -1 ? process.argv[i + 1] : undefined;
};

async function main() {
  const email = arg('--email');
  const keep = arg('--keep');
  if (!email || !keep) throw new Error('Потрібні --email і --keep');
  const staff = await db.staff.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true, lastName: true, firstName: true, patronymic: true },
  });
  if (!staff) throw new Error(`Не знайдено: ${email}`);
  const plans = await db.sciencePlan.findMany({
    where: { staffId: staff.id, lockedAt: { not: null }, template: { status: 'OPEN' } },
    select: {
      id: true,
      rateHundredths: true,
      rows: {
        select: { id: true, plannedHundredths: true, workType: { select: { label: true } } },
        orderBy: { order: 'asc' },
      },
    },
  });
  console.log(`${fullStaffName(staff)}${apply ? '' : ' (звіт, нічого не змінено)'}\n`);
  for (const plan of plans) {
    if (plan.rateHundredths === null) {
      console.log('Немає ставки — пропускаю');
      continue;
    }
    const target = 500 * plan.rateHundredths; // hundredths of an hour
    const kept = plan.rows.filter((r) => r.workType.label.startsWith(keep));
    const dropped = plan.rows.filter((r) => !r.workType.label.startsWith(keep));
    const sum = kept.reduce((s, r) => s + r.plannedHundredths, 0);
    if (kept.length === 0 || sum === 0) throw new Error('Немає рядків для збереження');
    const raw = kept.map((r) => (r.plannedHundredths * target) / sum);
    const next = raw.map(Math.floor);
    const left = target - next.reduce((a, b) => a + b, 0);
    [...raw.keys()]
      .sort((a, b) => raw[b] - Math.floor(raw[b]) - (raw[a] - Math.floor(raw[a])))
      .slice(0, left)
      .forEach((i) => next[i]++);
    console.log(
      `Норма: ${target / 100} год. Було: ${plan.rows.reduce((s, r) => s + r.plannedHundredths, 0) / 100} год.`
    );
    dropped.forEach((r) =>
      console.log(
        `ВИДАЛИТИ  ${String(r.plannedHundredths / 100).padStart(7)}  ${r.workType.label.slice(0, 70)}`
      )
    );
    kept.forEach((r, i) =>
      console.log(
        `ЗМЕНШИТИ  ${String(r.plannedHundredths / 100).padStart(7)} → ${String(next[i] / 100).padStart(7)}  ${r.workType.label.slice(0, 50)}`
      )
    );
    if (!apply) continue;
    await db.$transaction(async (tx) => {
      await tx.sciencePlanRow.deleteMany({ where: { id: { in: dropped.map((r) => r.id) } } });
      for (const [i, r] of kept.entries()) {
        await tx.sciencePlanRow.update({
          where: { id: r.id },
          data: { plannedHundredths: next[i] },
        });
      }
      await tx.auditLog.create({
        data: {
          action: 'UPDATE',
          entity: 'SciencePlan',
          entityId: plan.id,
          label: fullStaffName(staff),
          userId: null,
          changes: diffChanges(
            { plannedHundredths: plan.rows.reduce((s, r) => s + r.plannedHundredths, 0) },
            { plannedHundredths: target }
          ),
        },
      });
    });
    console.log(`\nГотово: план = ${target / 100} год.`);
  }
  if (!apply) console.log('\nЦе звіт. Щоб записати — додайте --apply (після резервної копії).');
}

main().finally(() => db.$disconnect());
