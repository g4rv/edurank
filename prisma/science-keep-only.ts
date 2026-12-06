import 'dotenv/config';
import { db } from '@/lib/db';
import { diffChanges } from '@/lib/audit';
import { dropOrphanFiles } from '@/lib/science/file-share';
import { fullStaffName } from '@/lib/staff-name';

// Leave ONE person's science records with only the works named, and delete the
// rest (owner, 2026-12-05: an НПП entered work into the science plan that does not
// belong there, and only her monograph stays). It does what the author's
// «Видалити» does, work by work (`deleteRecord`): the WHOLE work goes — every
// record, reservation and file connection — and an audit line is written. R2
// objects left without a work are listed, not deleted.
//
//   pnpm db:science-keep-only --email <e> --keep <recordId>[,<recordId>]           report
//   pnpm db:science-keep-only --email <e> --keep <recordId>[,<recordId>] --apply   delete
//
// Only works the person entered herself and holds alone are deleted; a work with a
// co-author is listed and skipped, because its hours are not hers alone to drop.
// Deleting is final: take a backup first.

const apply = process.argv.includes('--apply');
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};

async function main() {
  const email = arg('--email');
  const keep = new Set((arg('--keep') ?? '').split(',').filter(Boolean));
  if (!email || keep.size === 0) throw new Error('Потрібні --email <адреса> і --keep <id запису>');

  const staff = await db.staff.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true, lastName: true, firstName: true, patronymic: true },
  });
  if (!staff) throw new Error(`Не знайдено: ${email}`);

  const records = await db.scienceRecord.findMany({
    where: { staffId: staff.id, template: { status: 'OPEN' } },
    select: {
      id: true,
      hoursHundredths: true,
      work: {
        select: {
          id: true,
          createdById: true,
          evidence: true,
          workType: { select: { label: true } },
          files: { select: { id: true } },
          records: { select: { staffId: true } },
          coauthorShares: { select: { id: true } },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  const missing = [...keep].filter((id) => !records.some((r) => r.id === id));
  if (missing.length) throw new Error(`Таких записів у неї немає: ${missing.join(', ')}`);

  console.log(`${fullStaffName(staff)}${apply ? '' : ' (звіт, нічого не змінено)'}\n`);
  const remove: typeof records = [];
  let keptHours = 0;
  for (const r of records) {
    const ev = (r.work.evidence ?? {}) as Record<string, unknown>;
    const title = String(ev.title ?? ev.candidateLast ?? '')
      .replace(/\s+/g, ' ')
      .slice(0, 60);
    const alone =
      r.work.createdById === staff.id &&
      r.work.records.every((x) => x.staffId === staff.id) &&
      r.work.coauthorShares.length === 0;
    const verdict = keep.has(r.id) ? 'лишаю' : alone ? 'ВИДАЛИТИ' : 'спільна — пропускаю';
    console.log(
      `${verdict.padEnd(20)} ${String(r.hoursHundredths / 100).padStart(6)} год  ${r.work.workType.label.slice(0, 28).padEnd(28)}  ${title}`
    );
    if (verdict === 'ВИДАЛИТИ') remove.push(r);
    else keptHours += r.hoursHundredths;
  }
  const removedHours = remove.reduce((s, r) => s + r.hoursHundredths, 0);
  console.log(
    `\nВидалити: ${remove.length} праць, ${removedHours / 100} год. Лишається: ${records.length - remove.length}, ${keptHours / 100} год.`
  );
  if (!apply) {
    console.log('\nЦе звіт. Щоб видалити — додайте --apply (після резервної копії).');
    return;
  }

  const orphanKeys: string[] = [];
  for (const r of remove) {
    await db.$transaction(async (tx) => {
      await tx.scienceWork.delete({ where: { id: r.work.id } });
      orphanKeys.push(
        ...(await dropOrphanFiles(
          tx,
          r.work.files.map((f) => f.id)
        ))
      );
      await tx.auditLog.create({
        data: {
          action: 'DELETE',
          entity: 'ScienceWork',
          entityId: r.work.id,
          label: `${fullStaffName(staff)} — ${r.work.workType.label}`,
          userId: null,
          changes: diffChanges(
            { workType: r.work.workType.label, hoursHundredths: r.hoursHundredths },
            {}
          ),
        },
      });
    });
  }
  console.log(`\nВидалено праць: ${remove.length}.`);
  if (orphanKeys.length) console.log('Файли в R2 без запису (не видалено):', orphanKeys.join(', '));
}

main().finally(() => db.$disconnect());
