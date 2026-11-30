import { DEFENSE_ROLE_HINT, opt, select, type EvidenceField } from '../lib/rating/evidence-fields';
import type { LicencePositionLink } from '../lib/kharakterystyka/positions';

// What `db:rating-3-12-role` does to one 3.12 form and one entry — pure, so the
// tests drive it. See the script for the why.

export const CODE = 'defense_supervision';
const ROLE = 'role';

export type Role = 'supervisor' | 'defender';

/** The «Моя роль» box — the same one the catalogue builds */
export function roleField(): EvidenceField {
  return select(
    ROLE,
    'Моя роль',
    [
      opt('supervisor', 'науковий керівник (консультант)'),
      opt('defender', 'здобувач — захист моєї дисертації'),
    ],
    { hint: DEFENSE_ROLE_HINT }
  );
}

export type TypePlan =
  | { kind: 'done' }
  | { kind: 'change'; evidenceFields: EvidenceField[]; licencePositions: LicencePositionLink[] };

/** «Моя роль» first; п.6 only for the supervisor */
export function planType(type: { evidenceFields: unknown; licencePositions: unknown }): TypePlan {
  const fields = type.evidenceFields as EvidenceField[];
  if (fields.some((f) => f.name === ROLE)) return { kind: 'done' };
  const links = (type.licencePositions as LicencePositionLink[]) ?? [];
  return {
    kind: 'change',
    evidenceFields: [roleField(), ...fields],
    licencePositions: links.map((l) =>
      l.position === 6 && !l.when ? { ...l, when: { field: ROLE, in: ['supervisor'] } } : l
    ),
  };
}

export type EntryPlan = { kind: 'done' } | { kind: 'change'; role: Role };

/**
 * The owner's rule (2026-11-30): the form asked for the defender's name, so
 * whoever entered their OWN name is the defender; everybody else supervised.
 */
export function planEntry(evidence: Record<string, unknown>, ownLastName: string): EntryPlan {
  if (typeof evidence[ROLE] === 'string') return { kind: 'done' };
  const named = String(evidence.candidate ?? evidence.student ?? '').toLowerCase();
  const self = ownLastName.trim() !== '' && named.includes(ownLastName.trim().toLowerCase());
  return { kind: 'change', role: self ? 'defender' : 'supervisor' };
}
