import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { canModerateRating } from '@/lib/rating/moderation';
import { canOverseeScience } from '@/lib/science/oversight';
import { canEnterDivisionData } from '@/lib/divisions/start-page-state';
import { pageAccessFor } from '@/lib/divisions/page-access-state';
import { deanOf, scienceDeputyOf, scopeOf } from '@/lib/queries/scope';
import { activeYear } from '@/lib/queries/get-active-template';
import { getRatingEntry } from '@/lib/queries/get-rating';
import { sectionScores } from '@/lib/rating/section-scores';
import { gatingSectionMarks } from '@/lib/rating/rating-gate';
import { NPP_RATING_OPEN } from '@/lib/rating/npp-access';
import { Sidebar } from '@/components/sidebar';
import { inspectionSectionsFor } from '@/lib/rating/inspection-access';
import { NavDrawer } from '@/components/nav-drawer';
import { Toaster } from '@/components/ui/sonner';
import { SavingOverlay } from '@/components/ui/saving-overlay';
import { AuroraWash } from '@/components/ui/aurora-wash';
import { takesPartInRating } from '@/lib/staff/external-part-timer';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session) redirect('/login');

  const canModerate = await canModerateRating(session.user);
  const canEnterData = await canEnterDivisionData(session.user);
  // Which of Штат, Кафедри, Факультети, Рейтинг НПП, Графіки this person's
  // division opens (owner, 2026-11-25); each page checks it again.
  const pageAccess = await pageAccessFor(session.user);

  // «Перевірка науки» — see lib/science/oversight.ts. The pages enforce it
  // again server-side regardless of what the nav shows.
  const canOverseeSciencePlans = await canOverseeScience(session.user);
  // «Перегляд рейтингу» — a personal grant of sections (owner, 2026-12-21)
  const canInspectRating = (await inspectionSectionsFor(session.user)).length > 0;

  // Headship is derived from Department.headId / Faculty.deanId rather than
  // from a Role, so the nav has to ask rather than read it off the session.
  const [scope, deanFaculties, deputyships] = await Promise.all([
    scopeOf(session.user.staffId),
    deanOf(session.user.staffId),
    scienceDeputyOf(session.user.staffId),
  ]);
  const headsDepartment = scope.length > 0;
  // A декан's own screen is the факультет, not a кафедра (owner, 2026-09-24).
  const isDean = deanFaculties.length > 0;
  // Заступник з наукової роботи — «Рейтинг кафедри» (2026-10-21) and a
  // read-only «Моя кафедра» without ставки (2026-11-16)
  const isScienceDeputy = deputyships.length > 0;

  // Fresh from DB, not the session token: an admin may flip НПП/адміністративний
  // mid-session, and the rating nav must follow immediately.
  const staff = session.user.staffId
    ? await db.staff.findUnique({
        where: { id: session.user.staffId },
        select: { isNpp: true, isExternalPartTimer: true },
      })
    : null;

  // The year's score per section, for the nav. Two indexed single-row queries,
  // measured at 2.5ms against a 169-357ms response — but they are behind this
  // gate anyway, so somebody with no rating group to hang them on pays nothing.
  // `NPP_RATING_OPEN` is in the condition because the group itself disappears
  // when the rating is closed, and numbers for a nav that is not drawn are
  // two queries spent on nothing.
  // The nav's «rating half» (students, science, the year's scores) is for people in
  // the rating system: a зовнішній сумісник keeps «Мій профіль» only (owner, 2026-11-10)
  const isNpp = staff ? takesPartInRating(staff) : false;
  const year = isNpp && NPP_RATING_OPEN ? await activeYear() : null;
  const ratingTotals =
    year && session.user.staffId
      ? sectionScores(await getRatingEntry(session.user.staffId, year))
      : null;
  // Розділ 5 is 5.1 alone and scores nothing: it shows a mark, not «0»
  const ratingMarks =
    year && session.user.staffId ? await gatingSectionMarks(db, session.user.staffId, year) : {};

  // Built once and handed to both the rail and the drawer, so the two can never
  // be given different answers about who may see what.
  const nav = {
    user: session.user,
    isNpp,
    canModerate,
    canEnterData,
    pageAccess,
    headsDepartment,
    isDean,
    isScienceDeputy,
    canOverseeSciencePlans,
    canInspectRating,
    ratingTotals,
    ratingMarks,
    ratingYear: year,
  };

  return (
    // No `bg-background` here any more: it would paint over the wash, which
    // sits behind everything at `-z-10`. The wash carries the same tint, so the
    // ground is unchanged for anything that cannot render it.
    <div className="flex h-screen">
      <AuroraWash />
      <Sidebar {...nav} />
      {/* `min-w-0`, or a wide child — the rating table, a long heading — sets
          this column's floor and pushes the page sideways instead of scrolling
          inside its own container. A flex item's default `min-width: auto` is
          the content, not zero. */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Below `md` only; the rail above it. Same props, same component. */}
        <NavDrawer {...nav} />
        {/* `p-4` on a phone: `p-6` spent 48 of 400px on margin.

            `relative`: the scroll box must also be the containing block of
            anything absolutely positioned inside it. Radix renders a hidden
            native <select> beside every Select in a form, absolutely placed;
            with no positioned ancestor it measured against the page, and a
            select low on a long form (the «Освіта» card) stretched the window
            past the shell — a second scrollbar over an empty band
            (2026-10-06). */}
        <main className="relative flex-1 overflow-auto p-4 md:p-6">{children}</main>
      </div>
      <Toaster position="bottom-right" richColors />
      <SavingOverlay />
    </div>
  );
}
