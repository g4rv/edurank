import { OF_RATED_STAFF } from '@/lib/staff/external-part-timer';
import { db } from '@/lib/db';
import type { AdminPosition } from '@/lib/generated/prisma/client';
import { ON_ROSTER, onDepartment } from './roster';
import { getKharakterystykaMany } from './get-kharakterystyka';
import { REQUIRED_POSITIONS } from '@/lib/kharakterystyka/positions';
import { isNewcomer } from '@/lib/staff/newcomer';
import { DEFAULT_LIMITS, PART_TIME_LIMITS, formulaShares } from '@/lib/stake/formula';
import { minimumKstHundredths } from '@/lib/stake/units';
import { getSpecialityOwners } from './get-speciality-departments';
import { originOf, type SpecialityOwners } from '@/lib/specialities/origin';
import { EMPTY_BONUS, bonusForStaff, type StaffBonus } from './list-student-claims';
import { ratingYearFor } from '@/lib/stake/rating-year';
import { heldAdminPositions } from '@/lib/staff/academic';

/**
 * Everything the distribution grid for one кафедра needs, in one read.
 *
 * The grid is додаток 2: «Обсяг ставки за формулою» beside «Розподілений обсяг
 * ставки», so both numbers travel together and the formula value is never
 * thrown away.
 *
 * The recruitment bonus is a SEPARATE column and must stay one. `Кст` bounds the
 * pool share only. What the bonus may NOT do is lift somebody above their own
 * Макс (2026-08-12) — that ceiling is applied in `payableStake`, at the edge,
 * because the head is moving «Розподілено» as they look at it.
 */
export interface StakeRow {
  staffId: string;
  name: string;
  rating: number;
  /**
   * Every administrative position they hold, each priced by ADMIN per year and
   * added up: the ones picked on the profile and a headship
   * (`heldAdminPositions`) — a завідувач or декан holds theirs without a pick
   * (owner, 2026-10-06).
   */
  adminPositions: AdminPosition[];
  /**
   * This кафедра is their ADDITIONAL one — they sit primarily elsewhere.
   *
   * Drives three things and nothing else: the «Сумісник» badge, the sort to the
   * bottom, and which default bounds apply. Their rating, their bonus and their
   * place in the formula are exactly the same as anybody else's (2026-08-24).
   */
  isPartTime: boolean;
  /** A зовнішній сумісник: no rating, shown with a badge (owner, 2026-11-10) */
  isExternalPartTimer: boolean;
  /**
   * Is there a stored `StakeAllocation` for this person, or is the number below
   * only what the формула proposes?
   *
   * The two look identical on screen and the grid could not tell them apart, so
   * a кафедра that gained a сумісник after it was spread reported «Розподілено»
   * including a figure stored nowhere. This is what «Зберегти» keys off: a row
   * without an allocation is unsaved work even though nobody typed anything
   * (2026-08-24).
   */
  hasAllocation: boolean;
  /** «позицій із 20» — whether this person counts towards Кнпп */
  positions: number;
  qualifies: boolean;
  minHundredths: number;
  maxHundredths: number;
  /** Has somebody set limits for this person, or are these the defaults? */
  hasOwnLimits: boolean;
  /** What the formula proposes TODAY, clamped and on the 0.05 ladder */
  formulaHundredths: number;
  /**
   * The формула as it stood when a PERSON last saved this row, or null if
   * nobody has saved them yet.
   *
   * This — not `formulaHundredths` — is the «тільки збільшити» floor
   * (2026-08-27). Today's формула moves whenever the кафедра changes, and
   * measuring against it raised the ставка of people nobody had touched.
   * Null means «no saved row», and then today's формула IS the right floor:
   * it is that person's initial automatic ставка.
   */
  savedFormulaHundredths: number | null;
  /** Bumped to a bound — so the grid can explain a row that looks wrong */
  clampedTo: 'min' | 'max' | null;
  /** What the head has decided, falling back to the formula until they touch it */
  proposedHundredths: number;
  /**
   * Term 2 — the recruitment bonus, with the specialities it came from.
   *
   * Only CONFIRMED claims pay, and the value follows the STUDENT's speciality
   * wherever they enrolled. Kept a separate number from the pool share: `Кст`
   * bounds the share alone.
   */
  bonus: StaffBonus;
}

export interface StakeDistributionView {
  departmentId: string;
  departmentName: string;
  facultyName: string;
  year: number;
  rows: StakeRow[];
  /** `Кст`, or null when ADMIN has not set a pool for this кафедра */
  kstHundredths: number | null;
  /** The second pool, or null until the проректор allocates it. The formula never reads it. */
  bonusPoolHundredths: number | null;
  /**
   * Which year's rating this split was ranked on — usually `year - 1`.
   *
   * On the view rather than implied, because an all-zero rating column is only
   * explainable once the screen says which year it came from.
   */
  ratingYear: number;
  /** 0.1 × headcount — the pool's own minimum */
  minimumKstHundredths: number;
  knpp: number;
  headcount: number;
  averageRating: number;
  /** False when `Кнпп` is zero or nobody has a rating — the grid says why */
  computable: boolean;
  /** Σ of the formula's own proposal. Rarely equals `Кст` — see the note below. */
  formulaTotalHundredths: number;
  /** Σ of what the head has decided */
  proposedTotalHundredths: number;
  /** Null until somebody has saved this кафедра's distribution */
  filledAt: Date | null;
  filledBy: string | null;
}

/**
 * Decides `origin` on every speciality chip in one bonus, against the кафедра
 * being viewed. `owners` is `SpecialityOwners` — a спеціальність NAME to
 * department-id map — loaded once per call, not per row.
 */
function withOrigin(bonus: StaffBonus, owners: SpecialityOwners, departmentId: string): StaffBonus {
  return {
    ...bonus,
    bySpeciality: bonus.bySpeciality.map((entry) => ({
      ...entry,
      origin: originOf(owners, entry.speciality, departmentId),
    })),
  };
}

export async function getStakeDistribution(
  departmentId: string,
  year: number
): Promise<StakeDistributionView | null> {
  const department = await db.department.findUnique({
    where: { id: departmentId },
    select: { id: true, name: true, faculty: { select: { name: true } } },
  });
  if (!department) return null;

  // The ставки are for `year`; the work they reward was done in this one.
  const ratingYear = await ratingYearFor(year);

  const staff = await db.staff.findMany({
    where: { ...ON_ROSTER, isNpp: true, ...onDepartment(departmentId) },
    select: {
      id: true,
      // Compared against the кафедра being viewed — this is what tells a
      // primary row from a сумісник's, and no extra column is needed for it.
      departmentId: true,
      isExternalPartTimer: true,
      // A newcomer (стаж 0) is left out of Кнпп — `lib/staff/newcomer.ts`
      pedagogicalExperience: true,
      lastName: true,
      firstName: true,
      patronymic: true,
      // Drives the «Статуси» column. Read from the profile rather than ticked
      // per year: the position is already recorded there and already drives the
      // Характеристика (2026-08-17).
      adminPositions: true,
      headOfDepartment: { select: { id: true } },
      deanOfFaculty: { select: { id: true } },
      ratingEntries: {
        where: { year: ratingYear, ...OF_RATED_STAFF },
        select: { totalScore: true },
      },
      // Scoped to THIS кафедра: bounds are per-кафедра since 2026-08-24, and an
      // unscoped read would hand a сумісник their own кафедра's 1,00 ceiling.
      stakeLimits: {
        where: { year, departmentId },
        select: { minHundredths: true, maxHundredths: true },
      },
    },
  });

  const [stake, distribution, documents, bonuses, owners] = await Promise.all([
    db.departmentStake.findUnique({
      where: { departmentId_year: { departmentId, year } },
      select: { kstHundredths: true, bonusPoolHundredths: true },
    }),
    db.stakeDistribution.findUnique({
      where: { departmentId_year: { departmentId, year } },
      select: {
        filledAt: true,
        filledBy: { select: { lastName: true, firstName: true, patronymic: true } },
        allocations: {
          select: { staffId: true, proposedHundredths: true, formulaHundredths: true },
        },
      },
    }),
    getKharakterystykaMany(
      staff.map((s) => s.id),
      year
    ),
    // Every id, сумісники included — and that is the whole rule (2026-08-24).
    // A сумісник's recruited students show on BOTH кафедри's grids, because the
    // bonus is a signal about the person rather than a fixed sum, and a head who
    // sees that this person filled their OWN programmes can weigh it. The
    // green/amber colouring resolves against the кафедра being viewed, so both
    // heads get the right picture from the same data. Do not add a per-кафедра
    // bonus rule; there deliberately is none.
    bonusForStaff(
      staff.map((s) => s.id),
      year
    ),
    getSpecialityOwners(),
  ]);

  const kstHundredths = stake?.kstHundredths ?? null;
  /** The second pool. The formula never reads it — it is spread by hand. */
  const bonusPoolHundredths = stake?.bonusPoolHundredths ?? null;
  /** Is this кафедра their additional one? */
  const isPartTime = (s: (typeof staff)[number]) => s.departmentId !== departmentId;

  // Primary кафедра only — Кнпп is the п.38 licence figure and one person
  // cannot be claimed by two кафедри. `headcount` below deliberately differs.
  // A newcomer is not expected to have a Характеристика (getDepartmentKnpp too).
  const knpp = staff.filter(
    (s) =>
      !isPartTime(s) && !isNewcomer(s) && (documents.get(s.id)?.metCount ?? 0) >= REQUIRED_POSITIONS
  ).length;

  /**
   * This person's bounds on THIS кафедра — their own row, or the defaults.
   *
   * The fallback differs by row type and never crosses кафедри: a сумісник with
   * no row of their own gets 0,10–0,25, not whatever ADMIN typed for them on
   * their primary кафедра.
   */
  function boundsFor(s: (typeof staff)[number]) {
    const own = s.stakeLimits[0];
    const fallback = isPartTime(s) ? PART_TIME_LIMITS : DEFAULT_LIMITS;
    return {
      minHundredths: own?.minHundredths ?? fallback.minHundredths,
      maxHundredths: own?.maxHundredths ?? fallback.maxHundredths,
      /** Dimming keys off this: «somebody decided this for this person» */
      hasOwnLimits: !!own,
    };
  }

  const formula = formulaShares({
    people: staff.map((s) => ({
      staffId: s.id,
      rating: s.ratingEntries[0]?.totalScore ?? 0,
      ...boundsFor(s),
    })),
    kstHundredths: kstHundredths ?? 0,
  });
  const shareByStaff = new Map(formula.shares.map((s) => [s.staffId, s]));
  const allocationByStaff = new Map((distribution?.allocations ?? []).map((a) => [a.staffId, a]));

  const rows: StakeRow[] = staff
    .map((s) => {
      const share = shareByStaff.get(s.id)!;
      const allocation = allocationByStaff.get(s.id);
      const metCount = documents.get(s.id)?.metCount ?? 0;

      return {
        staffId: s.id,
        name: `${s.lastName} ${s.firstName} ${s.patronymic}`,
        rating: share.rating,
        adminPositions: heldAdminPositions({
          adminPositions: s.adminPositions,
          isHead: s.headOfDepartment !== null,
          isDean: s.deanOfFaculty !== null,
        }),
        isPartTime: isPartTime(s),
        isExternalPartTimer: s.isExternalPartTimer,
        hasAllocation: !!allocation,
        positions: metCount,
        qualifies: metCount >= REQUIRED_POSITIONS,
        ...boundsFor(s),
        formulaHundredths: share.hundredths,
        savedFormulaHundredths: allocation?.formulaHundredths ?? null,
        clampedTo: share.clampedTo,
        // Until somebody touches a row, the formula's proposal IS the proposal —
        // the screen opens on a defensible split rather than on a column of
        // blanks somebody has to fill in from nothing.
        proposedHundredths: allocation?.proposedHundredths ?? share.hundredths,
        // The decision is per-chip but the кафедра being viewed is the same for
        // every row, so `owners` and `departmentId` are read once above and
        // applied here rather than inside `bonusForStaff`, which has no
        // department to decide against.
        bonus: withOrigin(bonuses.get(s.id) ?? EMPTY_BONUS, owners, departmentId),
      };
    })
    // Сумісники last as a block, then the order the formula spreads in — which
    // is the order a head already thinks in. Display only: the formula does not
    // read this. Name as the final tie-break so it never wobbles.
    .sort(
      (a, b) =>
        Number(a.isPartTime) - Number(b.isPartTime) ||
        b.rating - a.rating ||
        a.name.localeCompare(b.name, 'uk')
    );

  const filledBy = distribution?.filledBy;

  return {
    departmentId: department.id,
    departmentName: department.name,
    facultyName: department.faculty.name,
    year,
    ratingYear,
    rows,
    kstHundredths,
    bonusPoolHundredths,
    minimumKstHundredths: minimumKstHundredths(staff.length),
    knpp,
    headcount: staff.length,
    averageRating: formula.averageRating,
    computable: formula.computable,
    formulaTotalHundredths: formula.totalHundredths,
    proposedTotalHundredths: rows.reduce((sum, r) => sum + r.proposedHundredths, 0),
    filledAt: distribution?.filledAt ?? null,
    filledBy: filledBy ? `${filledBy.lastName} ${filledBy.firstName} ${filledBy.patronymic}` : null,
  };
}
