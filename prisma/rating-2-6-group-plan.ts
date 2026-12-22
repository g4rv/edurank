import { EVIDENCE_FIELDS } from '../lib/rating/evidence-fields';

// What one 2.6 row becomes under `pnpm db:rating-2-6-group` (owner,
// 2026-12-18): «Рівень вищої освіти» + «Освітня програма» in place of the one
// «Спеціальність» box (on «Оновлення» picked from the programme list), the
// points split among a group, and out of the bulk group dialog.
//
// A row whose form is still the old single text box `specialty` takes the
// catalogue's form; one already in the catalogue's shape keeps it. Anything
// else an admin built is refused, never overwritten — the field `specialty`
// keeps its name either way, so every saved entry keeps its text.

type Fields = readonly unknown[];

export type GroupSplitPlan =
  | { kind: 'done' }
  | {
      kind: 'update';
      data: { evidenceFields: Fields; splitsAmongGroup: true; entityFirstEntry: false };
      formChanged: boolean;
    }
  | { kind: 'unexpected'; reason: string };

/** Key order ignored: jsonb gives an object back with its keys in its own order */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v as Record<string, unknown>)
        .sort()
        .map((k) => [k, canonical((v as Record<string, unknown>)[k])])
    );
  }
  return v;
}
export const same = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

function isOldForm(fields: unknown): boolean {
  if (!Array.isArray(fields) || fields.length !== 1) return false;
  const f = fields[0] as { kind?: unknown; name?: unknown };
  return f.kind === 'text' && f.name === 'specialty';
}

export function planGroupSplit(row: {
  code: string;
  evidenceFields: unknown;
  splitsAmongGroup: boolean;
  entityFirstEntry: boolean;
}): GroupSplitPlan {
  const target = EVIDENCE_FIELDS[row.code];
  if (!target) return { kind: 'unexpected', reason: `невідомий код ${row.code}` };

  const formDone = same(row.evidenceFields, target);
  if (!formDone && !isOldForm(row.evidenceFields)) {
    return {
      kind: 'unexpected',
      reason: 'форму змінено вручну — перевірте її на /admin/rating і перенесіть самі',
    };
  }
  if (formDone && row.splitsAmongGroup && !row.entityFirstEntry) return { kind: 'done' };
  return {
    kind: 'update',
    data: { evidenceFields: target, splitsAmongGroup: true, entityFirstEntry: false },
    formChanged: !formDone,
  };
}
