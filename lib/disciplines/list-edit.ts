import { disciplineKey } from './assigned';

// ADMIN edits one person's mandatory 5.1 list on «Дисципліни 5.1» (owner,
// 2026-11-30: «add/remove from UI», «also allow admin to edit existing ones») —
// what `db:discipline-list-edit` did from the server's shell. Pure: the action
// reads the rows, this says what to write.

export const MAX_DISCIPLINE_NAME = 300;

export interface ListRow {
  id: string;
  name: string;
  nameNormalised: string;
}

/** One line of the edited list: an existing row (its `id`) or a new name */
export interface ListItem {
  id?: string;
  name: string;
}

export type ListEditPlan =
  | { error: string }
  | {
      /** Rows renamed IN PLACE — an acceptance on the row stays with it */
      renames: ListRow[];
      removes: string[];
      creates: { name: string; nameNormalised: string }[];
      before: string[];
      after: string[];
      changed: boolean;
    };

const byName = (a: string, b: string) => a.localeCompare(b, 'uk');

export function planListEdit(current: readonly ListRow[], next: readonly ListItem[]): ListEditPlan {
  const rows = new Map(current.map((r) => [r.id, r]));
  const seen = new Set<string>();
  const kept = new Set<string>();
  const renames: ListRow[] = [];
  const creates: { name: string; nameNormalised: string }[] = [];

  for (const item of next) {
    const name = String(item.name ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const key = disciplineKey(name);
    if (!key) return { error: 'Назва дисципліни не може бути порожньою' };
    if (name.length > MAX_DISCIPLINE_NAME) {
      return { error: `Назва дисципліни — не довше ${MAX_DISCIPLINE_NAME} символів` };
    }
    if (seen.has(key)) return { error: `«${name}» уже є у списку` };
    seen.add(key);

    // An id that is not one of THIS person's rows is a new name, never a write
    // into somebody else's row
    const row = item.id ? rows.get(item.id) : undefined;
    if (row && !kept.has(row.id)) {
      kept.add(row.id);
      if (row.name !== name) renames.push({ id: row.id, name, nameNormalised: key });
    } else {
      creates.push({ name, nameNormalised: key });
    }
  }

  const removes = current.filter((r) => !kept.has(r.id)).map((r) => r.id);
  const before = current.map((r) => r.name).sort(byName);
  const after = [
    ...current
      .filter((r) => kept.has(r.id))
      .map((r) => renames.find((x) => x.id === r.id)?.name ?? r.name),
    ...creates.map((c) => c.name),
  ].sort(byName);
  return {
    renames,
    removes,
    creates,
    before,
    after,
    changed: renames.length + removes.length + creates.length > 0,
  };
}
