import { round2 } from '@/lib/round';
import { multiplied } from './multiplier';

/**
 * Points split among a development group (owner, 2026-12-18, rating 2.6: the
 * положення prices it «балів / група розробників»). A group of M НПП each gets
 * N ÷ M; somebody who worked alone keeps N. The members of one group share
 * `Activity.groupId`, and every change to the group re-splits all of them —
 * see `saveGroupActivity` in app/(dashboard)/division-data/actions.ts.
 *
 * Rounded to two decimals, so 80 among 3 is 26.67 each and the group holds
 * 80.01 — accepted (owner).
 */
export function groupShare(base: number, members: number): number {
  return round2(base / Math.max(1, members));
}

/**
 * What one member's `score` stores: the rounded share times ADMIN's multiplier
 * on that entry, so `score ÷ multiplier` stays the share (lib/rating/multiplier.ts).
 */
export function memberScore(base: number, members: number, multiplier: number): number {
  return multiplied(groupShare(base, members), multiplier);
}
