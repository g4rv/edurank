import {
  ACTIVITY_TYPES_2026,
  RATING_DIVISIONS,
  SECTION_TITLES,
} from '../lib/rating/activity-types';
import { dbSpecs } from '../lib/rating/db-specs';
import {
  DEPARTMENT_INDICATORS_2026,
  DERIVATIONS_2026,
} from '../lib/department-rating/catalogue-2026';
import { SPECIALITY_NORMS_2026, DEFAULT_CONTRACT_COEFFICIENT } from '../lib/stake/norms';
import { stakeYearOf } from '../lib/science/academic-year';
import {
  SCIENCE_WORK_TYPES_2027,
  SCIENCE_TEMPLATE_2027,
  scienceDbSpecs,
} from '../lib/science/work-types-2027';
import type { PrismaClient } from '../lib/generated/prisma/client';
import { Prisma } from '../lib/generated/prisma/client';

// Everything a REAL university needs before anybody can use the app, and
// nothing a real university would be embarrassed to find in its database.
//
// Split out of `seed.ts` on 2026-08-13, when production became a thing. That
// file writes this plus a demo university — invented faculty, invented кафедра,
// five accounts with published passwords, two people with fabricated ratings.
// Production needs the first half and must never receive the second.
//
// It is one module rather than two copies on purpose: the catalogue is 67
// indicators, 38 specialities and six divisions, and a second copy would drift
// silently. When it drifts, production scores people against indicators the
// вчена рада did not approve — which is the kind of bug nobody notices until an
// argument about somebody's ставка.
//
// Every write is an upsert keyed on something stable, so running it twice
// changes nothing and running it after an admin has edited a value leaves the
// edit alone.

export interface CatalogueResult {
  templateId: string;
  year: number;
  divisionIds: Record<string, string>;
  activityTypeCount: number;
  specialityCount: number;
}

export async function seedCatalogue(prisma: PrismaClient, year = 2026): Promise<CatalogueResult> {
  const divisionIds = await seedDivisions(prisma);
  await seedNnvPermissions(prisma, divisionIds.NNV);
  const { templateId, activityTypeCount } = await seedTemplate(prisma, year, divisionIds);
  const specialityCount = await seedSpecialities(prisma, year);
  await seedSciencePlan(prisma);
  await seedDepartmentIndicators(prisma, year);

  return { templateId, year, divisionIds, activityTypeCount, specialityCount };
}

/**
 * The six rating divisions.
 *
 * Upserted on the catalogue's stable `registryKey` rather than the name: the
 * name is what an admin may rename on /divisions, and re-seeding after a rename
 * must find the same row instead of creating a second one beside it.
 *
 * ННВ is the division that moderates the rating. Its flag is set on update too,
 * so a database seeded before the column existed does not keep a ННВ that
 * cannot moderate anything.
 */
async function seedDivisions(prisma: PrismaClient): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const [key, name] of Object.entries(RATING_DIVISIONS)) {
    const canModerateRating = key === 'NNV';
    // «Перевірка науки» (D43) on CREATE only: the migration that added the
    // column already set it for ННВ, and a re-seed must never undo a switch an
    // ADMIN has since moved on /divisions.
    const canOverseeScience = key === 'NNV';
    const division = await prisma.division.upsert({
      where: { registryKey: key },
      update: { canModerateRating },
      create: { name, registryKey: key, canModerateRating, canOverseeScience },
    });
    ids[key] = division.id;
  }
  return ids;
}

/**
 * What ННВ editors may edit, and which entities they may manage.
 *
 * `employmentRate` and `divisionId` are deliberately absent: the first is
 * confidential and the second decides an editor's own scope, so both are
 * ADMIN-only and `updateDivisionSettings` refuses to grant them. Seeding a row for
 * either would create an inert grant that reads as working.
 */
async function seedNnvPermissions(prisma: PrismaClient, nnvId: string): Promise<void> {
  const fields = [
    'academicRank',
    'scientificDegree',
    'degreeMatchesDepartment',
    'pedagogicalExperience',
    'wosUrl',
    'wosCitationCount',
    'scopusUrl',
    'scopusCitationCount',
    'googleScholarUrl',
    'googleScholarCitationCount',
    'orcidId',
  ];
  for (const fieldName of fields) {
    await prisma.divisionFieldPermission.upsert({
      where: { divisionId_fieldName: { divisionId: nnvId, fieldName } },
      update: {},
      create: { divisionId: nnvId, fieldName },
    });
  }

  const entities = ['STAFF', 'DEPARTMENT', 'FACULTY'] as const;
  const actions = ['CREATE', 'UPDATE', 'DELETE'] as const;
  for (const entity of entities) {
    for (const action of actions) {
      await prisma.divisionEntityPermission.upsert({
        where: { divisionId_entity_action: { divisionId: nnvId, entity, action } },
        update: {},
        create: { divisionId: nnvId, entity, action },
      });
    }
  }
}

/**
 * The year's template, its five sections, and all 67 indicators.
 *
 * **`isActive` is set on CREATE only** (2026-08-17). It used to be forced true
 * on every run, and `deployment.md` says — correctly — that `pnpm db:seed` is
 * safe to re-run after any upgrade. Those two together are a trap the moment a
 * second year exists: activate 2027, re-seed, and 2026 is active again beside
 * it. Nothing in the schema forbids two, and `getActiveTemplate` does
 * `findFirst` with no ordering, so which one wins is whatever Postgres returns
 * first — the whole app silently scoring against the wrong year.
 *
 * Activation belongs to `activateYear` in /admin/rating, which already clears
 * the flag from every other template inside one transaction. A seed must not
 * have an opinion about which year is open.
 */
async function seedTemplate(
  prisma: PrismaClient,
  year: number,
  divisionIds: Record<string, string>
): Promise<{ templateId: string; activityTypeCount: number }> {
  const template = await prisma.ratingTemplate.upsert({
    where: { year },
    update: {},
    create: { year, name: `Рейтинг НПП ${year}`, isActive: true },
  });

  const sectionIds: Record<number, string> = {};
  for (const [number, title] of Object.entries(SECTION_TITLES)) {
    const section = await prisma.ratingSection.upsert({
      where: { templateId_number: { templateId: template.id, number: Number(number) } },
      update: { title },
      create: { templateId: template.id, number: Number(number), title },
    });
    sectionIds[Number(number)] = section.id;
  }

  for (const def of ACTIVITY_TYPES_2026) {
    const specs = dbSpecs(def);
    const data = {
      sectionId: sectionIds[def.section],
      order: def.order,
      label: def.label,
      itemNumber: specs.itemNumber,
      maxPerYear: specs.maxPerYear,
      requiresVerification: specs.requiresVerification,
      entityFirstEntry: specs.entityFirstEntry,
      splitsAmongGroup: specs.splitsAmongGroup,
      gatesRating: specs.gatesRating,
      evidenceFields: specs.evidenceFields as unknown as Prisma.InputJsonValue,
      scoring: specs.scoring as unknown as Prisma.InputJsonValue,
      licencePositions: specs.licencePositions as unknown as Prisma.InputJsonValue,
      coefficient: def.coefficient,
      coefficientNote: def.coefficientNote ?? null,
      inputSource: def.inputSource,
      verifyingDivisionId: def.verifyingDivision ? divisionIds[def.verifyingDivision] : null,
      isActive: true,
    };
    await prisma.activityType.upsert({
      where: { templateId_code: { templateId: template.id, code: def.code } },
      update: data,
      create: { templateId: template.id, code: def.code, ...data },
    });
  }

  const activityTypeCount = await prisma.activityType.count({ where: { templateId: template.id } });
  return { templateId: template.id, activityTypeCount };
}

/**
 * Додаток 5 — the 38 specialities and their норматив, plus the year's
 * узгоджуючий коефіцієнт.
 *
 * Seed data, not constants: the вчена рада re-approves both every year and an
 * admin edits them in the app. `update: {}` on every upsert is what makes that
 * safe — an edited `base` survives a re-seed, and only a missing row is created.
 */
async function seedSpecialities(prisma: PrismaClient, year: number): Promise<number> {
  for (const [name, base] of SPECIALITY_NORMS_2026) {
    const speciality = await prisma.speciality.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    await prisma.specialityNorm.upsert({
      where: { specialityId_year: { specialityId: speciality.id, year } },
      update: {},
      create: { specialityId: speciality.id, year, base },
    });
  }

  await prisma.stakeYearSettings.upsert({
    where: { year },
    update: {},
    create: { year, contractCoefficient: DEFAULT_CONTRACT_COEFFICIENT },
  });

  return prisma.speciality.count();
}

/**
 * Додаток III до наказу №152 — the 2026/2027 planning catalogue.
 *
 * Idempotent and production-safe, like the rating catalogue beside it: the
 * template is upserted on `academicYear`, every work type on
 * `[templateId, code]`. It creates no accounts, writes no plans and overwrites
 * nothing a person typed.
 *
 * `status` (on the template) and `isActive` (on each work type) are set on
 * CREATE only — the same rule `seedTemplate` above already follows for the
 * rating's own `isActive`. An ADMIN who closed 2026/2027, or deactivated one
 * work type in it, must not find either reverted by a deploy that happened to
 * run this seed.
 */
async function seedSciencePlan(prisma: PrismaClient): Promise<void> {
  const { academicYear, orderRef, minHoursPerRate } = SCIENCE_TEMPLATE_2027;

  const template = await prisma.sciencePlanTemplate.upsert({
    where: { academicYear },
    update: { orderRef, minHoursPerRate },
    create: {
      academicYear,
      orderRef,
      minHoursPerRate,
      stakeYear: stakeYearOf(academicYear),
      status: 'OPEN',
    },
  });

  for (const { code, shape } of scienceWorkTypeRows()) {
    await prisma.scienceWorkType.upsert({
      where: { templateId_code: { templateId: template.id, code } },
      // `isActive` is deliberately absent from the update: an ADMIN who
      // deactivated a work type must not find it back after a deploy.
      update: shape,
      create: { ...shape, templateId: template.id, code },
    });
  }

  console.log(`  Додаток III: ${SCIENCE_WORK_TYPES_2027.length} видів роботи (${academicYear})`);
}

/**
 * Рейтинг кафедри's scored lines for `year`.
 *
 * `isActive` on CREATE only, like the rating's own indicators: a line an ADMIN
 * switched off must not come back with a deploy that ran this seed.
 */
async function seedDepartmentIndicators(prisma: PrismaClient, year: number): Promise<void> {
  const rows = departmentIndicatorRows(year);
  for (const row of rows) {
    const { isActive, ...shape } = row;
    await prisma.departmentIndicator.upsert({
      where: { year_itemNumber: { year, itemNumber: row.itemNumber } },
      update: shape,
      create: { ...shape, isActive },
    });
  }
  console.log(`  Рейтинг кафедри: ${rows.length} рядків (${year})`);
}

/**
 * The 2026 Рейтинг кафедри lines as database rows — shared by the seed above
 * and `prisma/department-rating-catalogue.ts`, the create-only script that is
 * how PRODUCTION gets them.
 */
export function departmentIndicatorRows(year: number) {
  return DEPARTMENT_INDICATORS_2026.map((def, order) => ({
    year,
    itemNumber: def.itemNumber,
    order,
    label: def.label,
    kind: def.kind,
    coefficient: def.coefficient ?? 0,
    options: (def.options ?? []) as Prisma.InputJsonValue,
    isActive: true,
    // Lines counted from the staff's personal entries (2026-11-16); the rest
    // stay typed by hand. `Prisma.DbNull` is the SQL null a Json? column needs.
    derivation: DERIVATIONS_2026[def.itemNumber]
      ? (DERIVATIONS_2026[def.itemNumber] as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull,
  }));
}

/**
 * The 2026/2027 Додаток III work types as database rows — shared by the seed
 * above and by `prisma/science-catalogue.ts`, the create-only script that is
 * how PRODUCTION gets the catalogue (production is never seeded). One builder,
 * so the two can never write different rows for the same вид роботи.
 */
export function scienceWorkTypeRows() {
  // How many types share each пункт. A пункт with exactly one IS that type, so
  // its heading is the label and nobody has to type it twice; a пункт with
  // several needs the наказ's own heading, which only `itemTitle` can carry.
  const typesPerItem = new Map<string, number>();
  for (const def of SCIENCE_WORK_TYPES_2027) {
    typesPerItem.set(def.itemNumber, (typesPerItem.get(def.itemNumber) ?? 0) + 1);
  }

  return SCIENCE_WORK_TYPES_2027.map((def) => {
    const { evidenceFields, scoring, coefficient } = scienceDbSpecs(def);
    const alone = typesPerItem.get(def.itemNumber) === 1;
    return {
      code: def.code,
      shape: {
        order: def.order,
        itemNumber: def.itemNumber,
        // Never guessed for a shared пункт: an unnamed one shows «Пункт N» in
        // the picker and is still found by searching its types' labels.
        itemTitle: def.itemTitle ?? (alone ? def.label : null),
        label: def.label,
        shortLabel: def.shortLabel ?? null,
        evidenceFields: evidenceFields as unknown as Prisma.InputJsonValue,
        scoring: scoring as unknown as Prisma.InputJsonValue,
        coefficient,
        unitNote: def.unitNote ?? null,
        reportingForm: def.reportingForm ?? null,
        reuse: def.reuse,
        sharing: def.sharing,
        identityFields: [...def.identityFields] as unknown as Prisma.InputJsonValue,
        linkRule: def.linkRule ?? 'OPTIONAL',
        fileRule: def.fileRule ?? 'OPTIONAL',
        sharedFile: def.sharedFile ?? false,
        maxPerYear: def.maxPerYear ?? null,
      },
    };
  });
}
