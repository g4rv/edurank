import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getStaff } from '@/lib/queries/get-staff';
import { getActiveTemplate } from '@/lib/queries/get-active-template';
import { listStaffActivities } from '@/lib/queries/list-activities';
import { getRatingEntry } from '@/lib/queries/get-rating';
import { sectionScores } from '@/lib/rating/section-scores';
import { RatingClosedNote } from '@/components/rating/rating-closed-note';
import { NPP_RATING_OPEN } from '@/lib/rating/npp-access';
import { linkedRatingProblem } from '@/lib/kharakterystyka/freeze';
import { freezeFor } from '@/lib/freeze/state';
import { FrozenNote } from '@/components/kharakterystyka/frozen-note';
import { sectionLockProblem } from '@/lib/rating/section-lock';
import { getSciencePlanGate } from '@/lib/queries/get-science-plan-gate';
import { PlanGateNote } from '@/components/rating/plan-gate-note';
import { RatingGateNote } from '@/components/rating/rating-gate-note';
import {
  loadDisciplineProgress,
  loadFilledGate,
  loadRatingGate,
  nonLecturerIds,
  type DisciplineItem,
  type RatingGate,
} from '@/lib/rating/rating-gate';
import { DisciplineChecklist } from '@/components/rating/discipline-checklist';
import { hasDisciplineField, withAssignedDisciplines } from '@/lib/disciplines/assigned';
import { db } from '@/lib/db';
import { AchievementsList } from '@/components/rating/achievements-list';
import { AddAchievementForm } from '@/components/rating/add-achievement-form';
import { SectionHeader } from '@/components/rating/section-header';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { RATING_CRUMBS } from '@/components/rating/section-header';
import { EmptyState } from '@/components/aurora/ui/card';
import { SECTION_TITLES } from '@/lib/rating/activity-types';
import { toAchievementGroups } from '@/lib/rating/achievement-rows';
import type { EvidenceField } from '@/lib/rating/evidence-fields';
import { evidenceFieldsSpecSchema, scoringSpecSchema } from '@/validations/activity-type-spec';
import type { ScoringSpec } from '@/lib/rating/scoring';

/** Field specs off the row's JSON; a malformed row degrades to an empty form */
function fieldsOf(activityType: { evidenceFields: unknown }): EvidenceField[] {
  const parsed = evidenceFieldsSpecSchema.safeParse(activityType.evidenceFields);
  return parsed.success ? parsed.data : [];
}

/** The scoring rule, for the form's rule-level checks. A malformed row falls
 *  back to FIXED, which adds no extra rule — the field checks still run. */
function scoringOf(activityType: { scoring: unknown }): ScoringSpec {
  const parsed = scoringSpecSchema.safeParse(activityType.scoring);
  return parsed.success ? parsed.data : { kind: 'FIXED' };
}

const SECTION_NUMBERS = [1, 2, 3, 4, 5];

/**
 * One section of the rating, as an НПП fills it in.
 *
 * **There is no year picker** (owner, 2026-09-11). This page is data ENTRY, and
 * an НПП only ever fills in the open year — so a control offering 2025 could
 * only ever lead somewhere nothing can be typed. It is the active template's
 * year or nothing.
 *
 * Reading a closed year is a different job and already has a screen:
 * `/profile/rating` shows any year, renders it from the frozen snapshot, and is
 * where a person goes to look rather than to add. Appeals go through ADMIN
 * `reopenYear`.
 */
export default async function AchievementsSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section: sectionParam } = await params;
  const section = Number(sectionParam);
  if (!SECTION_NUMBERS.includes(section)) notFound();

  const session = await auth();
  if (!session) redirect('/login');

  const staffId = session.user.staffId;
  // **Being an НПП is what grants this, not the USER role** (2026-08-17). These
  // are a person's own record, and the role decides what somebody may do to
  // OTHER people — not whether they can see their own rating. A проректор who
  // teaches, or a division editor who teaches, is ordinary here; `create-admin`
  // already says «flip isNpp on their profile later if the person is also an
  // НПП», and the pages used to bounce exactly that person.
  if (!staffId) redirect('/profile');

  const staff = await getStaff(staffId, true);
  // A зовнішній сумісник is outside the rating system (owner, 2026-11-10)
  if (!staff?.isNpp || staff.isExternalPartTimer) redirect('/profile');

  // Frozen for НПП while `NPP_RATING_OPEN` is false. The note keeps this page's
  // own heading rather than redirecting to /profile, so a bookmark still lands
  // somewhere that explains itself.
  if (!NPP_RATING_OPEN)
    return <RatingClosedNote title={`Розділ ${section}. ${SECTION_TITLES[section]}`} />;

  const template = await getActiveTemplate();

  if (!template) {
    return (
      <div className="space-y-5">
        <Breadcrumbs items={[...RATING_CRUMBS, { label: `Розділ ${section}` }]} />
        <SectionHeader section={section} />
        <EmptyState>Рейтинговий рік ще не налаштовано. Зверніться до адміністратора.</EmptyState>
      </div>
    );
  }

  // Only an OPEN year can be added to. A template that exists but is closed
  // still shows what is already in it — the list is the person's own record —
  // and simply offers no way to add.
  const canManage = template.status === 'OPEN';

  // The rating waits for a saved science plan (owner, 2026-10-05). The whole
  // section goes — list and form — because deleting is filling it in too, and
  // `deleteActivity` refuses on its own. Heading and trail stay, so the person
  // sees where they are and why it is empty.
  //
  // Only while the year can be filled in: a CLOSED year is read-only anyway,
  // and hiding a person's own finished record behind «save your plan» would
  // block nothing and only take the list away (owner, 2026-10-05).
  let ratingGate: RatingGate = { open: true };
  let disciplines: DisciplineItem[] = [];
  if (canManage) {
    const gate = await getSciencePlanGate(staffId);
    if (!gate.open) {
      return (
        <div className="space-y-5">
          <Breadcrumbs items={[...RATING_CRUMBS, { label: `Розділ ${section}` }]} />
          <SectionHeader section={section} />
          <PlanGateNote unsaved={gate.unsaved} />
        </div>
      );
    }

    // 5.1 blocks nothing (owner, 2026-10-19): it is judged when the year
    // closes. The section that holds it warns while it is empty.
    ratingGate = await loadRatingGate(db, staffId, template.year);
    // The disciplines assigned to them, and which already have an entry (2026-11-19)
    disciplines = await loadDisciplineProgress(db, staffId, template.year);
  }
  const warnHere = ratingGate.open
    ? []
    : ratingGate.missing.filter((t) => t.sectionNumber === section);

  // The SAME stored row the sidebar reads, not a sum of the rows below. A
  // deactivated indicator still has rows on screen and scores nothing, so
  // adding up what is listed could disagree with the record — one source.
  const totals = sectionScores(await getRatingEntry(staffId, template.year));

  const activities = await listStaffActivities(staffId, template.year, section);
  // What is closed to this viewer (lib/freeze): the delete buttons, the form's
  // indicator list and the note below all read the same answer.
  const freeze = await freezeFor(session.user);
  // The section closed before the year (owner, 2026-12-01): read-only for all but ADMIN
  const sectionRow = await db.ratingSection.findFirst({
    where: { template: { year: template.year }, number: section },
    select: { lockedAt: true },
  });
  const sectionClosed =
    canManage &&
    !!sectionLockProblem(session.user.role, {
      number: section,
      lockedAt: sectionRow?.lockedAt ?? null,
    });
  const groups = toAchievementGroups(
    activities,
    undefined,
    canManage && !sectionClosed,
    undefined,
    freeze
  );

  const submittableTypes = canManage
    ? template.activityTypes
        .filter((t) => t.section.number === section)
        // The Характеристика is frozen: an indicator that feeds it cannot be
        // added to (lib/kharakterystyka/freeze.ts). The action refuses it too.
        .filter((t) => !linkedRatingProblem(freeze, t.licencePositions))
        .map((t) => ({
          id: t.id,
          label: t.label,
          itemNumber: t.itemNumber,
          coefficientNote: t.coefficientNote,
          fields: fieldsOf(t),
          scoring: scoringOf(t),
          gatesRating: t.gatesRating,
        }))
        // With disciplines assigned, the discipline is chosen from ALL of them —
        // a second group is another entry — and the answered ones carry a «✓»
        .map((t) => {
          if (disciplines.length === 0 || !hasDisciplineField(t.fields)) return t;
          const done = new Set(disciplines.filter((d) => d.done).map((d) => d.name));
          return {
            ...t,
            fields: withAssignedDisciplines(
              t.fields,
              disciplines.map((d) => d.name),
              done
            ),
          };
        })
    : [];

  // A section made only of 5.1 has nothing to add up (2026-10-16): its header
  // says whether it is FILLED. Not `ratingGate` — that one is open for a newcomer
  // (стаж 0), of whom nothing is required, and «Виконано» would be untrue.
  const gatingOnly = submittableTypes.length > 0 && submittableTypes.every((t) => t.gatesRating);
  const done = gatingOnly ? (await loadFilledGate(db, staffId, template.year)).open : undefined;

  // Not «section 5»: whichever section holds the indicator that asks for them
  // Nothing of 5.1 is asked of a «не лектор» (owner, 2026-11-30), so no list of what is owed
  const holdsDisciplines =
    template.activityTypes.some(
      (t) => t.section.number === section && hasDisciplineField(fieldsOf(t))
    ) && !(await nonLecturerIds(db, [staffId], template.year)).has(staffId);

  const frozenHere = canManage
    ? template.activityTypes.filter(
        (t) => t.section.number === section && linkedRatingProblem(freeze, t.licencePositions)
      ).length
    : 0;

  return (
    <div className="space-y-5">
      {/* «Мої здобувачі» next door has had a trail since it was rebuilt; this
          page never got one, so the two siblings answered «where am I»
          differently. Three levels because that is the sidebar's own shape —
          Особисте › Заповнення рейтингу › Розділ N. */}
      <Breadcrumbs items={[...RATING_CRUMBS, { label: `Розділ ${section}` }]} />
      <SectionHeader
        section={section}
        score={totals?.sections[section - 1] ?? 0}
        done={done}
        action={
          <AddAchievementForm
            types={sectionClosed ? [] : submittableTypes}
            title={`Розділ ${section}. ${SECTION_TITLES[section]}`}
            ratingYear={template.year}
          />
        }
      />

      {sectionClosed && (
        <FrozenNote>
          Розділ {section} закрито для змін: записи можна переглядати, але не додавати й не
          видаляти.
        </FrozenNote>
      )}

      {frozenHere > 0 && (
        <FrozenNote>
          Частину показників цього розділу тимчасово закрито: вони входять до характеристики, яка
          зараз доступна лише для перегляду.
        </FrozenNote>
      )}

      {holdsDisciplines && <DisciplineChecklist items={disciplines} />}

      {warnHere.length > 0 && disciplines.length === 0 && <RatingGateNote missing={warnHere} />}

      <AchievementsList groups={groups} />
    </div>
  );
}
