import { describe, expect, it } from 'vitest';
import { planListEdit } from './list-edit';

const row = (id: string, name: string) => ({ id, name, nameNormalised: name.toLowerCase() });
const current = [row('a', 'Педагогіка'), row('b', 'Психологія')];

describe('planListEdit (ADMIN edits a person’s 5.1 list, owner 2026-11-30)', () => {
  it('changes nothing when the list comes back as it was', () => {
    const plan = planListEdit(current, [
      { id: 'a', name: 'Педагогіка' },
      { id: 'b', name: 'Психологія' },
    ]);
    if ('error' in plan) throw new Error(plan.error);
    expect(plan).toMatchObject({ renames: [], removes: [], creates: [], changed: false });
  });

  it('renames a row in place, so an acceptance on it stays', () => {
    const plan = planListEdit(current, [
      { id: 'a', name: 'Педагогіка вищої школи' },
      { id: 'b', name: 'Психологія' },
    ]);
    if ('error' in plan) throw new Error(plan.error);
    expect(plan.renames).toEqual([
      { id: 'a', name: 'Педагогіка вищої школи', nameNormalised: 'педагогіка вищої школи' },
    ]);
    expect(plan.changed).toBe(true);
  });

  it('removes a row left out and creates a new one', () => {
    const plan = planListEdit(current, [
      { id: 'a', name: 'Педагогіка' },
      { name: '  Етика   ділового спілкування ' },
    ]);
    if ('error' in plan) throw new Error(plan.error);
    expect(plan.removes).toEqual(['b']);
    expect(plan.creates).toEqual([
      { name: 'Етика ділового спілкування', nameNormalised: 'етика ділового спілкування' },
    ]);
    expect(plan.before).toEqual(['Педагогіка', 'Психологія']);
    expect(plan.after).toEqual(['Етика ділового спілкування', 'Педагогіка']);
  });

  it('may empty the list — the person goes back to the one-entry rule', () => {
    const plan = planListEdit(current, []);
    if ('error' in plan) throw new Error(plan.error);
    expect(plan.removes).toEqual(['a', 'b']);
  });

  it('refuses the same discipline twice', () => {
    expect(
      planListEdit(current, [{ id: 'a', name: 'Педагогіка' }, { name: 'педагогіка.' }])
    ).toEqual({ error: '«педагогіка.» уже є у списку' });
  });

  it('refuses an empty name', () => {
    expect(planListEdit(current, [{ id: 'a', name: '  ' }])).toEqual({
      error: 'Назва дисципліни не може бути порожньою',
    });
  });

  it('refuses a name over 300 characters', () => {
    expect('error' in planListEdit([], [{ name: 'х'.repeat(301) }])).toBe(true);
  });

  it('treats an id that is not this person’s row as a new name', () => {
    const plan = planListEdit(current, [
      { id: 'a', name: 'Педагогіка' },
      { id: 'b', name: 'Психологія' },
      { id: 'someone-else', name: 'Філософія' },
    ]);
    if ('error' in plan) throw new Error(plan.error);
    expect(plan.creates).toEqual([{ name: 'Філософія', nameNormalised: 'філософія' }]);
    expect(plan.renames).toEqual([]);
  });
});
