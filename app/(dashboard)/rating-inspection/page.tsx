import { redirect } from 'next/navigation';
import Link from 'next/link';
import { auth } from '@/lib/auth';
import { startPageOf } from '@/lib/divisions/start-page-state';
import { inspectionSectionsFor } from '@/lib/rating/inspection-access';
import {
  groupEntries,
  indicatorStats,
  inspectedPeople,
  neighbours,
  pickSection,
  sectionRank,
  sortPeople,
  type InspectionSort,
} from '@/lib/rating/inspection';
import { inspectionHref, inspectionQuery } from '@/lib/rating/inspection-href';
import { compareItemNumbers } from '@/lib/rating/achievement-rows';
import { getActiveTemplate, listTemplateYears } from '@/lib/queries/get-active-template';
import {
  getPersonSectionEntries,
  getSectionInspection,
} from '@/lib/queries/get-section-inspection';
import { listRatings } from '@/lib/queries/list-ratings';
import { listFaculties } from '@/lib/queries/list-faculties';
import { listDepartments } from '@/lib/queries/list-departments';
import { Button } from '@/components/aurora/ui/button';
import { EmptyState } from '@/components/aurora/ui/card';
import { LinkTabs } from '@/components/aurora/ui/link-tabs';
import { ListHeader } from '@/components/aurora/ui/list-header';
import { SortHead, TableHead, TableRow } from '@/components/aurora/ui/table';
import { RatingFilters } from '@/components/rating/rating-filters';
import { YearSelect } from '@/components/rating/year-select';
import { IndicatorFilter } from '@/components/rating-inspection/indicator-filter';
import { PeopleTable } from '@/components/rating-inspection/people-table';
import { PersonPanel, SectionOverview } from '@/components/rating-inspection/panel';
import { PersonKeys } from '@/components/rating-inspection/person-keys';

/**
 * «Перегляд рейтингу» (owner, 2026-12-21): every НПП's entries and scores in the
 * sections granted to the viewer, in every year — read-only. Built for the
 * проректор з наукової роботи, who inspects Розділ 3 and changes nothing.
 *
 * Master and detail on one screen: the people on the left with their score in
 * the section, the chosen person's lines on the right, field by field. The whole
 * view is the URL (year, section, indicator, search, sort, person), so a
 * reload, a Back or a pasted link lands on exactly the same thing.
 *
 * Nothing on this page writes: it calls no action, and the moderation actions
 * refuse anybody without a moderating division anyway.
 */
export default async function RatingInspectionPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const query = inspectionQuery(await searchParams);
  const session = await auth();
  if (!session) redirect('/login');

  const sections = await inspectionSectionsFor(session.user);
  if (sections.length === 0) redirect(await startPageOf(session.user));
  const section = pickSection(sections, query.section)!;

  const [active, templateYears] = await Promise.all([getActiveTemplate(), listTemplateYears()]);
  const years = templateYears.map((t) => t.year);
  if (years.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-[-0.01em]">Перегляд рейтингу</h1>
        <EmptyState>Рейтинговий рік ще не налаштовано.</EmptyState>
      </div>
    );
  }
  const asked = Number(query.year);
  const year = years.includes(asked) ? asked : (active?.year ?? years[0]);

  const [data, ranked, filtered, faculties, departments] = await Promise.all([
    getSectionInspection(year, section),
    // Everybody the year ranks — for the place in the section and the overview
    listRatings({ year }),
    listRatings({ year, q: query.q, facultyId: query.faculty, departmentId: query.dept }),
    listFaculties(),
    listDepartments(),
  ]);
  if (!data) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-[-0.01em]">Перегляд рейтингу</h1>
        <EmptyState>
          У {year} році немає розділу {section}.
        </EmptyState>
      </div>
    );
  }

  const indicator = data.indicators.find((i) => i.key === query.ind) ?? null;
  const sort: InspectionSort =
    query.sort === 'name' || query.sort === 'entries' ? query.sort : 'score';
  const dir =
    query.dir === 'asc' || query.dir === 'desc' ? query.dir : sort === 'name' ? 'asc' : 'desc';
  const people = sortPeople(
    inspectedPeople(filtered, data.entries, section, indicator?.key ?? null),
    sort,
    dir
  );

  const rankedIds = new Set(ranked.map((r) => r.id));
  const stats = indicatorStats(data.indicators, data.entries, rankedIds);

  // Anybody the year ranks may be opened, even if the filters hide them now
  const chosen = query.person ? (ranked.find((r) => r.id === query.person) ?? null) : null;
  const around = neighbours(people, chosen?.id ?? null);
  const { entries, zeroed } = chosen
    ? await getPersonSectionEntries(year, section, chosen.id, data.closed)
    : { entries: [], zeroed: false };
  const groups = groupEntries(
    indicator ? entries.filter((e) => e.indicatorKey === indicator.key) : entries,
    compareItemNumbers
  );

  const personHref = (id: string) => inspectionHref(query, { person: id });
  const personLink = (p: { id: string; name: string } | null) =>
    p ? { href: personHref(p.id), name: p.name } : null;

  // Figures first highest-first, names A→Я; a column already sorted flips
  const sortHref = (col: InspectionSort) => {
    const natural = col === 'name' ? 'asc' : 'desc';
    const next = sort === col ? (dir === 'asc' ? 'desc' : 'asc') : natural;
    return inspectionHref(query, { sort: col, dir: next });
  };
  const head = (
    <TableRow>
      <TableHead numeric align="center">
        №
      </TableHead>
      <SortHead label="ПІБ" href={sortHref('name')} active={sort === 'name'} dir={dir} />
      <SortHead
        label="Записів"
        numeric
        align="center"
        href={sortHref('entries')}
        active={sort === 'entries'}
        dir={dir}
      />
      <SortHead
        // The indicator is named in the filter above; repeating it here wrapped the header
        label={indicator ? 'Бали' : `Р${section}`}
        numeric
        align="center"
        href={sortHref('score')}
        active={sort === 'score'}
        dir={dir}
      />
    </TableRow>
  );

  const filtersOn = !!(query.q || query.faculty || query.dept || indicator);
  const shown = templateYears.find((t) => t.year === year);

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {chosen && (
        <PersonKeys
          prevHref={around.prev ? personHref(around.prev.id) : null}
          nextHref={around.next ? personHref(around.next.id) : null}
        />
      )}

      <ListHeader
        title="Перегляд рейтингу"
        subtitle={
          <>
            Розділ {section}. {data.title} · {people.length} НПП
            {shown?.status === 'CLOSED' && ' · рік закрито'} · лише перегляд
          </>
        }
        actions={<YearSelect years={years} value={year} />}
        filters={
          <div className="space-y-3">
            {sections.length > 1 && (
              <LinkTabs
                tabs={sections.map((n) => ({
                  href: inspectionHref(query, { section: String(n), ind: null }),
                  label: `Розділ ${n}`,
                  active: n === section,
                }))}
              />
            )}
            <RatingFilters
              faculties={faculties.map((f) => ({ id: f.id, name: f.name }))}
              departments={departments.map((d) => ({
                id: d.id,
                name: d.name,
                facultyId: d.facultyId,
              }))}
            />
            <IndicatorFilter
              indicators={stats.map((s) => ({
                key: s.key,
                itemNumber: s.itemNumber,
                label: s.label,
                entries: s.entries,
              }))}
            />
          </div>
        }
      />

      {/* Side by side from `lg`, each scrolling inside the screen; on a phone
          they stack and the page scrolls, the list held to its own height */}
      <div className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(24rem,32rem)_minmax(0,1fr)]">
        <div className="flex h-120 flex-col lg:h-auto lg:min-h-0">
          <PeopleTable
            rows={people}
            head={head}
            selectedId={chosen?.id ?? null}
            hrefFor={personHref}
            emptyAction={
              filtersOn ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={inspectionHref({ year: query.year, section: query.section }, {})}>
                    Скинути фільтри
                  </Link>
                </Button>
              ) : undefined
            }
          />
        </div>

        {/* On a phone the chosen person comes first — the list is one tap back */}
        <div
          className={
            chosen
              ? 'order-first flex flex-col lg:order-none lg:min-h-0'
              : 'flex flex-col lg:min-h-0'
          }
        >
          {chosen ? (
            <PersonPanel
              person={chosen}
              section={section}
              year={year}
              closed={data.closed}
              zeroed={zeroed}
              score={chosen.sections[section - 1] ?? 0}
              rank={sectionRank(ranked, section, chosen.id)}
              groups={groups}
              indicator={indicator}
              allIndicatorsHref={inspectionHref(query, { ind: null })}
              prev={personLink(around.prev)}
              next={personLink(around.next)}
              closeHref={inspectionHref(query, { person: null })}
            />
          ) : (
            <SectionOverview
              section={section}
              title={data.title}
              year={year}
              closed={data.closed}
              ranked={ranked.length}
              withEntries={
                new Set(
                  data.entries
                    .filter((e) => e.counted && rankedIds.has(e.staffId))
                    .map((e) => e.staffId)
                ).size
              }
              stats={stats}
              hrefFor={(key) => inspectionHref(query, { ind: key })}
            />
          )}
        </div>
      </div>
    </div>
  );
}
