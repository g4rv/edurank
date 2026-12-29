'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { updateDivisionSettings } from '@/app/(dashboard)/divisions/actions';
import { ENTITY_ACTIONS, ENTITY_ROWS, FIELD_GROUPS, entityKey } from '@/lib/divisions/field-grants';
import {
  forcedPagesOfSettings,
  settingsEqual,
  type DivisionSettings,
} from '@/lib/divisions/settings';
import { PAGE_COLUMNS, type ForceReason, type PageKey } from '@/lib/divisions/page-access';
import { ENTITY_TYPE_LABELS, FIELD_LABELS } from '@/lib/labels';
import { Card, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table';

/** Column headings of the entity table — verbs, unlike the audit wording. */
const ACTION_HEADINGS = { CREATE: 'Створювати', UPDATE: 'Редагувати', DELETE: 'Видаляти' } as const;

const SWITCHES: {
  key: keyof Pick<
    DivisionSettings,
    | 'canModerateRating'
    | 'canOverseeScience'
    | 'canViewQualifications'
    | 'canInviteStaff'
    | 'canSetPasswords'
    | 'canEndSessions'
  >;
  label: string;
  help: string;
}[] = [
  {
    key: 'canModerateRating',
    label: 'Модерація рейтингу',
    help: 'Редактори цього відділу зможуть відхиляти подання НПП із зазначенням причини та позначати публікації як перевірені',
  },
  {
    key: 'canOverseeScience',
    label: 'Перевірка науки',
    help: 'Редактори цього відділу бачитимуть плани й виконання наукової роботи всіх НПП, відкриватимуть файли підтвердження та зможуть відхиляти записи',
  },
  {
    key: 'canViewQualifications',
    label: 'Перегляд підвищення кваліфікації',
    help: 'Редактори цього відділу бачитимуть записи про підвищення кваліфікації та стажування всіх НПП і відкриватимуть їхні файли — лише для перегляду',
  },
  {
    key: 'canInviteStaff',
    label: 'Надсилання запрошень',
    help: 'Редактори цього відділу зможуть надіслати запрошення людині, яка ще не активувала обліковий запис',
  },
  {
    key: 'canSetPasswords',
    label: 'Встановлення й скидання паролів',
    help: 'Редактори зможуть задати пароль вручну (лише тому, хто ще не активував обліковий запис) або скинути його (пароль видаляється, а на пошту йде посилання)',
  },
  {
    key: 'canEndSessions',
    label: 'Завершення всіх сесій',
    help: 'Редактори зможуть вийти за людину з усіх пристроїв',
  },
];

/** The pages this division's editors open (owner, 2026-11-25) */
const PAGES: { key: PageKey; label: string; help: string }[] = [
  { key: 'staff', label: 'Штат', help: 'Список працівників і профіль кожного' },
  { key: 'departments', label: 'Кафедри', help: 'Список кафедр і сторінка кожної' },
  { key: 'faculties', label: 'Факультети', help: 'Список факультетів і сторінка кожного' },
  {
    key: 'rating',
    label: 'Рейтинг НПП',
    help: 'Рейтинг усіх НПП; у картці працівника — вкладки «Рейтинг» і «Характеристика»; їх вивантаження в Excel',
  },
  { key: 'charts', label: 'Графіки', help: 'Графіки рейтингу та їх вивантаження' },
];

/** What a right lets the division do — «Увімкнено, бо відділ може …» */
const FORCE_REASON_LABELS: Record<ForceReason, string> = {
  staffEntity: 'створювати, редагувати чи архівувати працівників',
  fieldGrants: 'змінювати поля працівників',
  accountSwitches: 'керувати обліковими записами',
  qualifications: 'переглядати підвищення кваліфікації',
  science: 'перевіряти науку',
  moderation: 'модерувати рейтинг',
  departmentEntity: 'змінювати кафедри',
  facultyEntity: 'змінювати факультети',
};

function toggle(list: string[], value: string, on: boolean): string[] {
  const without = list.filter((v) => v !== value);
  return on ? [...without, value] : without;
}

export function DivisionSettingsForm({
  divisionId,
  initial,
}: {
  divisionId: string;
  initial: DivisionSettings;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [value, setValue] = useState<DivisionSettings>(initial);

  const changed = !settingsEqual(value, initial);
  const forced = forcedPagesOfSettings(value);
  const nameMissing = value.name.trim() === '';

  function save() {
    startTransition(async () => {
      try {
        const result = await updateDivisionSettings(divisionId, value);
        if ('error' in result) {
          toast.error(result.error);
          return;
        }
        toast.success('Збережено');
        router.refresh();
      } catch {
        toast.error('Не вдалося зберегти. Зміни не застосовано');
      }
    });
  }

  return (
    <div className="space-y-6">
      <Card as="section" className="space-y-5">
        <div className="space-y-2">
          <label htmlFor="division-name" className="text-sm font-medium">
            Назва *
          </label>
          <Input
            id="division-name"
            value={value.name}
            disabled={isPending}
            aria-invalid={nameMissing}
            onChange={(e) => setValue({ ...value, name: e.target.value })}
          />
          {nameMissing && <p className="text-sm text-error">Обов&apos;язкове поле</p>}
        </div>
      </Card>

      <Card as="section" className="space-y-5">
        <CardTitle>Сторінки</CardTitle>
        <p className="text-xs text-muted-foreground">
          Які сторінки відкриваються редакторам цього відділу. Якщо відділ може щось змінювати на
          сторінці, вона відкривається сама.
        </p>
        {PAGES.map((page) => {
          const column = PAGE_COLUMNS[page.key];
          const reasons = forced[page.key];
          return (
            <label
              key={page.key}
              className={`flex items-start gap-3 ${reasons ? '' : 'cursor-pointer'}`}
            >
              <Switch
                checked={value[column] || !!reasons}
                disabled={isPending || !!reasons}
                onCheckedChange={(on) => setValue({ ...value, [column]: on })}
              />
              <span className="text-sm">
                {page.label}
                <span className="block text-xs text-muted-foreground">{page.help}</span>
                {reasons && (
                  <span className="block text-xs text-foreground-soft">
                    Увімкнено, бо відділ може{' '}
                    {reasons.map((r) => FORCE_REASON_LABELS[r]).join(', ')}
                  </span>
                )}
              </span>
            </label>
          );
        })}
        <p className="text-xs text-muted-foreground">
          «Дані відділу» відкриваються самі, якщо відділ вносить показники рейтингу.
        </p>
      </Card>

      <Card as="section" className="space-y-5">
        <CardTitle>Права відділу</CardTitle>
        {SWITCHES.map((s) => (
          <label key={s.key} className="flex cursor-pointer items-start gap-3">
            <Switch
              checked={value[s.key]}
              disabled={isPending}
              onCheckedChange={(on) => setValue({ ...value, [s.key]: on })}
            />
            <span className="text-sm">
              {s.label}
              <span className="block text-xs text-muted-foreground">{s.help}</span>
            </span>
          </label>
        ))}
        <p className="text-xs text-muted-foreground">
          Керування обліковими записами — лише для звичайних співробітників. Облікові записи
          адміністраторів і редакторів змінює тільки адміністратор.
        </p>
      </Card>

      <Table
        title="Дії з сутностями"
        // One table under other content: the page scrolls, so the table does
        // not cap its own height and open a second scrollbar inside it.
        containerClassName="max-h-none"
        columns={[null, ...ENTITY_ACTIONS.map(() => '9rem')]}
        minWidth="40rem"
        head={
          <TableRow>
            <TableHead>Сутність</TableHead>
            {ENTITY_ACTIONS.map((a) => (
              <TableHead key={a} align="center">
                {ACTION_HEADINGS[a]}
              </TableHead>
            ))}
          </TableRow>
        }
      >
        <TableBody>
          {ENTITY_ROWS.map((entity) => (
            <TableRow key={entity}>
              <TableCell className="font-medium">{ENTITY_TYPE_LABELS[entity]}</TableCell>
              {ENTITY_ACTIONS.map((action) => {
                const key = entityKey(entity, action);
                return (
                  <TableCell key={action} align="center">
                    <Checkbox
                      aria-label={`${ENTITY_TYPE_LABELS[entity]}: ${ACTION_HEADINGS[action]}`}
                      checked={value.entityPermissions.includes(key)}
                      disabled={isPending}
                      onCheckedChange={(on) =>
                        setValue({
                          ...value,
                          entityPermissions: toggle(value.entityPermissions, key, on === true),
                        })
                      }
                    />
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <section className="space-y-4">
        <CardTitle>Доступ до полів</CardTitle>
        <p className="text-sm text-foreground-soft">
          Які поля працівників редактори цього відділу можуть змінювати
        </p>
        {FIELD_GROUPS.map((group) => (
          <Card padding="none" key={group.label}>
            <div className="border-b px-5 py-3">
              <p className="text-sm font-medium">{group.label}</p>
            </div>
            <div className="divide-y">
              {group.fields.map((field) => (
                <label
                  key={field}
                  className="flex cursor-pointer items-center gap-3 px-5 py-3 hover:bg-muted/30"
                >
                  <Checkbox
                    checked={value.fieldPermissions.includes(field)}
                    disabled={isPending}
                    onCheckedChange={(on) =>
                      setValue({
                        ...value,
                        fieldPermissions: toggle(value.fieldPermissions, field, on === true),
                      })
                    }
                  />
                  <span className="text-sm">{FIELD_LABELS[field] ?? field}</span>
                </label>
              ))}
            </div>
          </Card>
        ))}
      </section>

      <div className="flex items-center gap-3">
        <Button disabled={isPending || !changed || nameMissing} onClick={save}>
          {isPending ? 'Збереження...' : 'Зберегти'}
        </Button>
        <Button
          variant="outline"
          disabled={isPending || !changed}
          onClick={() => setValue(initial)}
        >
          Скасувати зміни
        </Button>
      </div>
    </div>
  );
}
