import { db } from '@/lib/db';
import { KYIV } from '@/lib/kyiv-time';
import { shortDivisionName } from '@/lib/rating/activity-types';
import { ACTIVITY_STATUS_LABELS } from '@/lib/rating/labels';
import { snapshotBlocked } from '@/lib/rating/achievement-rows';
import { evidenceItems } from '@/lib/rating/evidence-detail';
import { summarizeEvidence } from '@/lib/rating/evidence-fields';
import { evidenceFieldsSpecSchema } from '@/validations/activity-type-spec';
import type {
  InspectedEntry,
  InspectionIndicator,
  InspectionItem,
  LightEntry,
} from '@/lib/rating/inspection';

// Reads for «Перегляд рейтингу» (owner, 2026-12-21). Read-only by nature:
// nothing here writes, and the page that calls it changes nothing.
//
// An OPEN year is read from the activities themselves, field by field. A CLOSED
// year from `RatingEntry.snapshot`, which is what the rest of the app treats as
// authoritative once a year closes: its lines carry a summary and a score, and
// their ids are not the activity rows' (checked on the 2025 year), so the
// fields of a closed line are not on offer.

/** A closed year's line, as `closeYear` writes it into the snapshot */
interface SnapshotItem {
  id: string;
  itemNumber: string;
  label: string;
  summary: string;
  score: number;
  gating?: boolean;
}

interface SnapshotSection {
  number: number;
  items: SnapshotItem[];
}

function snapshotItems(snapshot: unknown, section: number): SnapshotItem[] {
  const sections = (snapshot as { sections?: SnapshotSection[] } | null)?.sections;
  if (!Array.isArray(sections)) return [];
  return sections.find((s) => s?.number === section)?.items ?? [];
}

/** A closed year has no indicator ids to key on: the number and the wording do */
const closedKey = (itemNumber: string, label: string) => `${itemNumber}|${label}`;

export interface SectionInspection {
  closed: boolean;
  /** «Показники наукової діяльності» — the year's own title for the section */
  title: string;
  indicators: InspectionIndicator[];
  entries: LightEntry[];
}

/** Every line of one section in one year, light — enough to count and sum */
export async function getSectionInspection(
  year: number,
  section: number
): Promise<SectionInspection | null> {
  const template = await db.ratingTemplate.findUnique({
    where: { year },
    select: {
      status: true,
      sections: {
        where: { number: section },
        select: {
          title: true,
          activityTypes: {
            orderBy: { order: 'asc' },
            select: { id: true, itemNumber: true, label: true },
          },
        },
      },
    },
  });
  const own = template?.sections[0];
  if (!template || !own) return null;
  const closed = template.status === 'CLOSED';

  if (!closed) {
    const rows = await db.activity.findMany({
      where: {
        year,
        status: { in: ['APPROVED', 'REMOVED'] },
        activityType: { section: { number: section } },
      },
      select: {
        staffId: true,
        activityTypeId: true,
        score: true,
        status: true,
        activityType: { select: { isActive: true } },
      },
    });
    return {
      closed,
      title: own.title,
      indicators: own.activityTypes.map((t) => ({
        key: t.id,
        itemNumber: t.itemNumber,
        label: t.label,
      })),
      entries: rows.map((r) => ({
        staffId: r.staffId,
        indicatorKey: r.activityTypeId,
        score: r.score,
        counted: r.status === 'APPROVED' && r.activityType.isActive,
        discarded: r.status === 'REMOVED',
      })),
    };
  }

  const snapshots = await db.ratingEntry.findMany({
    // A year closed with nobody's snapshot reads as empty, not as an error
    where: { year },
    select: { staffId: true, snapshot: true },
  });
  const indicators = new Map<string, InspectionIndicator>(
    own.activityTypes.map((t) => [
      closedKey(t.itemNumber, t.label),
      { key: closedKey(t.itemNumber, t.label), itemNumber: t.itemNumber, label: t.label },
    ])
  );
  const entries: LightEntry[] = [];
  for (const s of snapshots) {
    for (const item of snapshotItems(s.snapshot, section)) {
      const key = closedKey(item.itemNumber, item.label);
      // A line whose indicator was renamed after the close still gets a row
      if (!indicators.has(key)) {
        indicators.set(key, { key, itemNumber: item.itemNumber, label: item.label });
      }
      entries.push({
        staffId: s.staffId,
        indicatorKey: key,
        score: item.score,
        counted: true,
        discarded: false,
      });
    }
  }
  return { closed, title: own.title, indicators: [...indicators.values()], entries };
}

/** Who entered a line — the inspector's first question after «what» */
function sourceOf(
  role: 'NPP' | 'DIVISION' | 'SYSTEM' | string,
  division: { name: string; registryKey: string | null } | null
): string {
  if (role === 'NPP') return 'НПП';
  if (role === 'DIVISION') return division ? shortDivisionName(division) : 'Відділ';
  return 'З профілю';
}

export interface PersonSection {
  entries: InspectedEntry[];
  /**
   * The year closed without their 5.1, so every total of theirs is 0 while the
   * lines keep their points. The panel has to say so, or the two contradict.
   */
  zeroed: boolean;
}

/** Everything one person has in one section of one year, ready to draw */
export async function getPersonSectionEntries(
  year: number,
  section: number,
  staffId: string,
  closed: boolean
): Promise<PersonSection> {
  if (closed) {
    const entry = await db.ratingEntry.findUnique({
      where: { staffId_year: { staffId, year } },
      select: { snapshot: true },
    });
    const entries = snapshotItems(entry?.snapshot, section).map((item) => ({
      id: item.id,
      indicatorKey: closedKey(item.itemNumber, item.label),
      itemNumber: item.itemNumber,
      label: item.label,
      score: item.score,
      counted: true,
      discarded: false,
      gating: item.gating,
      statusLabel: ACTIVITY_STATUS_LABELS.APPROVED,
      removeReason: null,
      source: null,
      date: null,
      items: [],
      summary: item.summary,
    }));
    return { entries, zeroed: snapshotBlocked(entry?.snapshot) };
  }

  const rows = await db.activity.findMany({
    where: {
      staffId,
      year,
      status: { in: ['APPROVED', 'REMOVED'] },
      activityType: { section: { number: section } },
    },
    select: {
      id: true,
      activityTypeId: true,
      evidence: true,
      score: true,
      status: true,
      removeReason: true,
      submittedByRole: true,
      createdAt: true,
      activityType: {
        select: {
          itemNumber: true,
          label: true,
          isActive: true,
          gatesRating: true,
          evidenceFields: true,
          verifyingDivision: { select: { name: true, registryKey: true } },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  const entries = rows.map((r) => {
    const parsed = evidenceFieldsSpecSchema.safeParse(r.activityType.evidenceFields);
    const fields = parsed.success ? parsed.data : [];
    return {
      id: r.id,
      indicatorKey: r.activityTypeId,
      itemNumber: r.activityType.itemNumber,
      label: r.activityType.label,
      // The points alone: ADMIN's multiplier is ADMIN's to see (.claude/rules/rating.md)
      score: r.score,
      counted: r.status === 'APPROVED' && r.activityType.isActive,
      discarded: r.status === 'REMOVED',
      gating: r.activityType.gatesRating || undefined,
      // «Відхилено» first: it is the one with a reason under it
      statusLabel:
        r.status === 'REMOVED' || r.activityType.isActive
          ? ACTIVITY_STATUS_LABELS[r.status]
          : 'Показник вимкнено',
      removeReason: r.removeReason,
      source: sourceOf(r.submittedByRole, r.activityType.verifyingDivision),
      date: r.createdAt.toLocaleDateString('uk-UA', KYIV),
      items: evidenceItems(fields, r.evidence).map(
        (i): InspectionItem => ({
          label: i.label,
          value: i.value,
          // A stored file is named, never opened: opening is the owner's,
          // ADMIN's and a moderating division's (`mayOpenRatingFile`)
          ...(i.kind === 'file' ? { file: true } : i.href ? { href: i.href } : {}),
          ...(i.multiline && { multiline: true }),
        })
      ),
      summary: summarizeEvidence(fields, r.evidence),
    };
  });
  return { entries, zeroed: false };
}
