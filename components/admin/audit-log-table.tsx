import { EmptyState } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { ENTITY_FIELD_LABELS, FIELD_LABELS } from '@/lib/labels';
import { AUDIT_ENTITY_LABELS, describeAudit, type AuditChanges } from '@/lib/audit/describe';
import { KYIV } from '@/lib/kyiv-time';
import { Badge, type BadgeTone } from '@/components/ui/badge';

/**
 * One CSS width per column. **`null` is «Зміни»**, the only column whose
 * content has no bound — a diff can be one field or eight.
 *
 * 10.5 + 8 + 15 + 13rem declared = 46.5rem, plus a 16rem floor for the diff =
 * 62.5rem (1000px), inside the ~1007px a 1280px window leaves (2026-12-29).
 * The fixed columns were wider than what they hold — «Дія» is a badge of at
 * most 68px in 176 — so they gave the room back rather than the diff losing
 * any: at 1280 it gets about the 270px it had, and the table no longer scrolls
 * sideways. Measured: the time 134px, the object 206, the user 175.
 */
const TIME_COLUMN = '10.5rem';
const ACTION_COLUMN = '8rem';
const OBJECT_COLUMN = '15rem';
const USER_COLUMN = '13rem';
const CHANGES_FLOOR = '16rem';

/** §3's status trio. «delete» is the one the old page never showed. */
const TONES = {
  create: 'ok',
  update: 'brand',
  delete: 'destructive',
} as const satisfies Record<string, BadgeTone>;

export type AuditEntry = {
  id: string;
  createdAt: Date;
  action: string;
  entity: string;
  entityId: string;
  label: string | null;
  changes: unknown;
  user: { email: string } | null;
};

/**
 * «Журнал аудиту» — every mutation in the app, newest first.
 *
 * The badge says what the entry DID, not which column moved: see
 * `describeAudit`, which is where «Архівовано» stops being «Оновлено».
 */
export function AuditLogTable({
  entries,
  head,
  footer,
  resolveName,
  resolveValue,
}: {
  entries: AuditEntry[];
  /** Built by the page, which owns the sort links — see `SortHead` */
  head: React.ReactNode;
  /** The pager, pinned under the rows */
  footer?: React.ReactNode;
  /** id → a human name, for the entities that have one */
  resolveName: (entity: string, entityId: string) => string | null;
  /** field + raw value → what a person reads */
  resolveValue: (field: string, value: unknown) => string;
}) {
  if (entries.length === 0) {
    return <EmptyState>Записів не знайдено</EmptyState>;
  }

  return (
    <Table
      columns={[TIME_COLUMN, ACTION_COLUMN, OBJECT_COLUMN, null, USER_COLUMN]}
      minWidth={`calc(${TIME_COLUMN} + ${ACTION_COLUMN} + ${OBJECT_COLUMN} + ${CHANGES_FLOOR} + ${USER_COLUMN})`}
      head={head}
      footer={footer}
      // Neutral: that strip holds a pager, not a grand total.
      footerClassName="bg-card"
      fill
    >
      <TableBody>
        {entries.map((entry) => {
          // An EMPTY object counts as no diff. Some actions log the event
          // without a field change — «знято блокування входу» is one — and
          // `{}` fell through the null check to render an empty cell, which
          // reads as a rendering fault rather than as «nothing changed».
          const raw =
            entry.changes && typeof entry.changes === 'object' && !Array.isArray(entry.changes)
              ? (entry.changes as AuditChanges)
              : null;
          const changes = raw && Object.keys(raw).length > 0 ? raw : null;
          const { label: actionLabel, tone } = describeAudit(entry.entity, entry.action, changes);
          const name = resolveName(entry.entity, entry.entityId) ?? entry.label;

          return (
            <TableRow key={entry.id} hoverable>
              <TableCell className="whitespace-nowrap">
                {entry.createdAt.toLocaleString('uk-UA', KYIV)}
              </TableCell>

              <TableCell>
                <Badge tone={TONES[tone]}>{actionLabel}</Badge>
              </TableCell>

              <TableCell>
                {/* The entity's Ukrainian name — all twenty-four of them now
                    have one, so the `?? entity` fallback that used to print
                    «ScienceRecord» never fires. */}
                <span className="block font-medium">
                  {AUDIT_ENTITY_LABELS[entry.entity] ?? entry.entity}
                </span>
                {name && <span className="mt-0.5 block text-muted-foreground">{name}</span>}
              </TableCell>

              <TableCell>
                {changes ? (
                  <ChangesDisplay changes={changes} entity={entry.entity} resolve={resolveValue} />
                ) : (
                  // «—» is right for a CREATE or a DELETE, where there is no
                  // before-and-after to show.
                  //
                  // An UPDATE is different: the diff is empty because nothing
                  // was WRITTEN into it, which is not the same as nothing
                  // happening. One such row turned out to share its second with
                  // a ставка of 0,25 on a second кафедра (owner, 2026-09-21).
                  // «Не записано» is what the log actually knows; «Без змін»
                  // would be a claim it cannot make.
                  //
                  // Only history reaches this — `updateStaff` records the
                  // seeded rates now and writes no entry when the diff is
                  // genuinely empty.
                  <span className="text-muted-foreground">
                    {entry.action === 'UPDATE' ? 'Не записано' : '—'}
                  </span>
                )}
              </TableCell>

              <TableCell className="break-all">{entry.user?.email ?? '—'}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * The diff, one field per line.
 *
 * **`text-sm` and ink**, like every other cell — this was `text-xs` on
 * `--muted-foreground` with the arrow at `/50`, which put the evidence the page
 * exists to show in the faintest thing on it. The field NAME is what recedes,
 * because it is the label and the values are the data.
 */
function ChangesDisplay({
  changes,
  entity,
  resolve,
}: {
  changes: AuditChanges;
  entity: string;
  resolve: (field: string, value: unknown) => string;
}) {
  const entries = Object.entries(changes);
  if (entries.length === 0) return null;
  const visible = entries.slice(0, 8);
  const rest = entries.length - 8;

  return (
    <dl className="space-y-0.5">
      {visible.map(([key, { from, to }]) => (
        <div key={key} className="flex flex-wrap items-baseline gap-x-1.5">
          <dt className="text-muted-foreground">
            {ENTITY_FIELD_LABELS[entity]?.[key] ?? FIELD_LABELS[key] ?? key}:
          </dt>
          {/* Wraps, and breaks inside a word if it must: a bibliography line
              is one long value with no column to give it, and unwrapped it ran
              past the cell into the next one. */}
          <dd className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 [overflow-wrap:anywhere]">
            {from !== null && from !== undefined && <span>{resolve(key, from)}</span>}
            {from !== null && from !== undefined && to !== null && to !== undefined && (
              <span className="text-muted-foreground">→</span>
            )}
            {to !== null && to !== undefined && (
              <span className="font-medium">{resolve(key, to)}</span>
            )}
          </dd>
        </div>
      ))}
      {rest > 0 && <div className="text-muted-foreground">+{rest} полів</div>}
    </dl>
  );
}
