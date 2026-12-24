import type {
  AcademicRank,
  AcademicTitle,
  AdminPosition,
  ProofRule,
  Role,
  ScientificDegree,
  StaffPosition,
  StudentDegree,
  StudentFunding,
  StudyForm,
} from '@/lib/generated/prisma/client';

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Адміністратор',
  EDITOR: 'Редактор',
  USER: 'Користувач',
};

export const ACADEMIC_RANK_LABELS: Record<AcademicRank, string> = {
  LECTURER: 'Викладач',
  SENIOR_LECTURER: 'Старший викладач',
  DOCENT: 'Доцент',
  PROFESSOR: 'Професор',
};

/** Посада (owner, 2026-10-06) — the four values the old «вчене звання» held */
export const STAFF_POSITION_LABELS: Record<StaffPosition, string> = {
  LECTURER: 'Викладач',
  SENIOR_LECTURER: 'Старший викладач',
  DOCENT: 'Доцент',
  PROFESSOR: 'Професор',
};

/** Вчене звання proper (owner, 2026-10-06) */
export const ACADEMIC_TITLE_LABELS: Record<AcademicTitle, string> = {
  SENIOR_RESEARCHER: 'Старший дослідник',
  DOCENT: 'Доцент',
  PROFESSOR: 'Професор',
};

export const SCIENTIFIC_DEGREE_LABELS: Record<ScientificDegree, string> = {
  CANDIDATE: 'Кандидат наук',
  DOCTOR: 'Доктор наук',
};

/**
 * «Доцент, Кандидат наук» — a person's rank and degree on one line, «—» when
 * neither is set. Each half stands on its own: a candidate of sciences with no
 * rank yet still shows the degree.
 */
export function rankAndDegree(person: {
  academicRank: AcademicRank | null;
  scientificDegree: ScientificDegree | null;
}): string {
  return (
    [
      person.academicRank && ACADEMIC_RANK_LABELS[person.academicRank],
      person.scientificDegree && SCIENTIFIC_DEGREE_LABELS[person.scientificDegree],
    ]
      .filter(Boolean)
      .join(', ') || '—'
  );
}

/**
 * The three student enums, in the words the claim screens have used since
 * August. Lifted out of components/stake/{claims-review,my-claims}.tsx, which
 * each carried their own copy — /admin/students would have made a third.
 */
export const STUDENT_DEGREE_LABELS: Record<StudentDegree, string> = {
  BACHELOR: 'Бакалавр',
  MASTER: 'Магістр',
};

export const STUDY_FORM_LABELS: Record<StudyForm, string> = {
  FULL_TIME: 'Денна',
  PART_TIME: 'Заочна',
};

export const STUDENT_FUNDING_LABELS: Record<StudentFunding, string> = {
  STATE: 'Бюджет',
  CONTRACT: 'Контракт',
};

/** D47 — how one kind of proof (the link or the file) is treated. */
export const PROOF_RULE_LABELS: Record<ProofRule, string> = {
  REQUIRED: 'Обовʼязково',
  OPTIONAL: 'Необовʼязково',
  NONE: 'Не використовується',
};

export const ADMIN_POSITION_LABELS: Record<AdminPosition, string> = {
  VICE_RECTOR: 'Проректор',
  DEAN: 'Декан',
  VICE_DEAN: 'Заступник декана',
  ACADEMIC_SECRETARY: 'Вчений секретар',
  ADMISSION_SECRETARY: 'Відповідальний секретар приймальної комісії',
  DEPARTMENT_HEAD: 'Завідувач кафедри',
  UNIT_HEAD: 'Керівник відділу',
  DEPUTY_DEPARTMENT_HEAD: 'Заступник завідувача кафедри',
  DEPUTY_ADMISSION_SECRETARY: 'Заступник відповідального секретаря приймальної комісії',
  LAB_HEAD: 'Завідувач лабораторії',
  CENTER_HEAD: 'Керівник центру',
};

export const FIELD_LABELS: Record<string, string> = {
  // Staff
  lastName: 'Прізвище',
  firstName: "Ім'я",
  patronymic: 'По батькові',
  email: 'Email',
  phone: 'Телефон',
  avatarKey: 'Фото профілю',
  isNpp: 'Тип (НПП / Адм.)',
  isExternalPartTimer: 'Зовнішній сумісник',
  ratingInspectSections: 'Перегляд розділів рейтингу',
  employmentRate: 'Ставка',
  pedagogicalExperience: 'Науково-педагогічний стаж',
  academicRank: 'Вчене звання (старе поле)',
  position: 'Посада',
  academicTitle: 'Вчене звання',
  honoraryTitles: 'Почесні звання',
  adminPositions: 'Адміністративні посади',
  degrees: 'Наукові ступені',
  // Not a column: the names of the diploma scans, before and after a save
  diplomaScans: 'Скани дипломів',
  candidateDegree: 'Науковий ступінь: кандидат / PhD',
  candidateSpecialty: 'Спеціальність за дипломом (кандидат / PhD)',
  candidateDefenceDate: 'Дата захисту (кандидат / PhD)',
  candidateMatchesDepartment: 'Відповідає спеціальності кафедри (кандидат / PhD)',
  doctorDegree: 'Науковий ступінь: доктор наук',
  doctorSpecialty: 'Спеціальність за дипломом (доктор наук)',
  doctorDefenceDate: 'Дата захисту (доктор наук)',
  doctorMatchesDepartment: 'Відповідає спеціальності кафедри (доктор наук)',
  scientificDegree: 'Науковий ступінь',
  degreeMatchesDepartment: 'Відповідність ступеня кафедрі',
  degreeDefenceDate: 'Дата захисту дисертації',
  adminPosition: 'Адміністративна посада',
  basicEducationMatch: 'Базова освіта за спеціальністю кафедри',
  basicEducationSpecialty: 'Спеціальність за дипломом',
  wosUrl: 'WoS профіль',
  wosCitationCount: 'WoS h-індекс',
  scopusUrl: 'Scopus профіль',
  scopusCitationCount: 'Scopus h-індекс',
  googleScholarUrl: 'Google Scholar профіль',
  googleScholarCitationCount: 'Google Scholar h-індекс',
  orcidId: 'ORCID',
  departmentId: 'Кафедра (основна)',
  // Had no label at all, so every сумісництво change ever recorded rendered in
  // the audit log as a raw field name (2026-08-24).
  partTimeDepartmentIds: 'Додаткова кафедра',
  // Not a Staff column: the ставки seeded from the profile form, recorded in the
  // audit diff because `seedAllocations` writes no entry of its own.
  seededRates: 'Призначена ставка',
  raisedLimits: 'Підвищено максимум ставки',
  department: 'Випускова кафедра',
  divisionId: 'Відділ',
  archivedAt: 'Архівовано',
  archiveReason: 'Причина архівування',
  // Faculty / Department / Division / User
  name: 'Назва',
  deanId: 'Декан',
  facultyId: 'Факультет',
  headId: 'Завідувач',
  scienceDeputyId: 'Заступник з наукової роботи',
  role: 'Роль',
  canModerateRating: 'Модерація рейтингу',
  canOverseeScience: 'Перевірка науки',
  canViewQualifications: 'Перегляд підвищення кваліфікації',
  // The language certificates in «Освіта» (owner, 2026-10-14) — a division is
  // granted them under these names, and the audit log prints them.
  englishCertificate: 'Сертифікат з англійської мови',
  ukrainianCertificate: 'Сертифікат з української мови',
  canInviteStaff: 'Надсилання запрошень',
  canSetPasswords: 'Встановлення й скидання паролів',
  canEndSessions: 'Завершення всіх сесій',
  // The pages a division's editors open (owner, 2026-11-25)
  canViewStaff: 'Сторінка «Штат»',
  canViewDepartments: 'Сторінка «Кафедри»',
  canViewFaculties: 'Сторінка «Факультети»',
  canViewRating: 'Сторінка «Рейтинг НПП»',
  canViewCharts: 'Сторінка «Графіки»',
  entityPermissions: 'Дії з сутностями',
  fieldPermissions: 'Доступ до полів',
  registryKey: 'Ключ у довіднику',
  staffId: 'Співробітник',
  password: 'Пароль',
  passwordHash: 'Пароль',
  invitedAt: 'Запрошення надіслано',
  // Rating (Phase 2): Activity
  activityTypeId: 'Тип досягнення',
  year: 'Рік',
  evidence: 'Дані досягнення',
  computedValue: 'Обчислене значення',
  score: 'Бали',
  multiplier: 'Множник балів',
  status: 'Статус',
  submittedByRole: 'Подано',
  approvedAt: 'Підтверджено',
  removedAt: 'Відхилено',
  removeReason: 'Причина відхилення',
  verified: 'Перевірено',
  verifiedAt: 'Перевірено',
  // Rating (Phase 2): ActivityType / RatingTemplate
  label: 'Показник',
  coefficient: 'Коефіцієнт',
  coefficientNote: 'Критерії',
  inputSource: 'Джерело внесення',
  verifyingDivisionId: 'Відповідальний відділ',
  isActive: 'Активний',
  requiresVerification: 'Потребує перевірки',
  entityFirstEntry: 'Внесення групою',
  splitsAmongGroup: 'Бали діляться між учасниками групи',
  groupSize: 'Учасників групи',
  gatesRating: 'Обов’язковий для зарахування року',
  closedAt: 'Рік закрито',
  departmentRatingLocked: 'Рейтинг кафедри закрито для змін',
  code: 'Код показника',
  licencePositions: 'Позиції ліцензійних умов',
  // Характеристика — evidence typed by hand or carried in from the pre-2025
  // files. `text` is deliberately plain: the audit log prints it verbatim, and
  // this is the one place the document's content is editable. Its `position`
  // is «Позиція ліцензійних умов» via ENTITY_FIELD_LABELS — the plain key is
  // the Staff посада (2026-10-06).
  text: 'Дані підтвердження',
  // Which alternative of the position — п.2 alone has more than one. The stored
  // value is the machine name («patent»), which is what the audit log shows; the
  // form is where the reader gets the sentence.
  group: 'Альтернатива позиції',
  // Розподіл ставок. All of these are stored as integer hundredths. The label
  // used to say «(сотих)» and print the raw 135; the audit log now formats the
  // VALUE instead — «1,35» — because a reader should not have to divide by a
  // hundred in their head to check a ставка (2026-08-24). See `resolve` in
  // app/(dashboard)/admin/audit-log/page.tsx; adding a field here means adding
  // it there too.
  kstHundredths: 'Кст',
  minHundredths: 'Мінімальна ставка',
  maxHundredths: 'Максимальна ставка',
  bonusPoolHundredths: 'Бонусний пул',
  valueHundredths: 'Надбавка за посаду',
  base: 'Норматив (бакалавр, денна)',
  contractCoefficient: 'Узгоджуючий коефіцієнт',
  // Реєстр зарахованих (AdmittedStudent). `name` and `year` are shared with
  // other entities above, so their wording for a здобувач lives in
  // ENTITY_FIELD_LABELS below — the audit log printed «Назва: Ковальчук Олена
  // Ігорівна» until it did.
  //
  // `nameNormalised` is deliberately absent: it is derived from `name`, so
  // logging it would show every change twice, the second time in a spelling
  // nobody typed.
  specialityId: 'Спеціальність',
  degree: 'Ступінь',
  form: 'Форма навчання',
  funding: 'Фінансування',
  /** Not a column — the claims a deleted здобувач took down with them */
  claims: 'Заявки НПП',
  /** Not columns either — what one import RUN did, logged as a single entry */
  added: 'Додано',
  skipped: 'Вже було в списку',
  file: 'Файл',
  // SciencePlanRow (Розподіл ставок → план наукової роботи). `workType` is not
  // a column — it stands in for `workTypeId` so the audit log prints the
  // Ukrainian label of the chosen work type, not its id.
  workType: 'Вид роботи',
  plannedHundredths: 'Заплановані години',
  note: 'Примітка',
  // ScienceRecord / ScienceWork — the факт half. `hoursHundredths` is what ONE
  // person drew; `totalHundredths` is the whole pool the work is worth, which
  // is a different number the moment a work has co-authors.
  hoursHundredths: 'Години',
  totalHundredths: 'Загальні години роботи',
  // Co-authors named by the author (2026-09-30): `coauthors` is how many were
  // named when the work was saved, `coauthor` marks a record that was GIVEN to
  // somebody rather than entered by them.
  coauthors: 'Співавторів',
  coauthor: 'Внесено автором роботи',
  // SciencePlan. `lockedAt` is diffed by `lockPlan` and by `unlockPlan` — the
  // audit log printed the bare column name until both had entries here.
  lockedAt: 'План збережено',
  rateHundredths: 'Ставка на кафедрі',
  link: 'Посилання',
  dedupKey: 'Ключ роботи',
  removedReason: 'Причина відхилення',
  fileName: 'Файл підтвердження',
  pageCount: 'Сторінок у файлі',
  // SciencePlanTemplate — the навчальний рік a Додаток III catalogue belongs to.
  academicYear: 'Навчальний рік',
  // ScienceCoauthorShare — a co-author's «Відмітити як уже списану»
  writtenOff: 'Відмічено як уже списану',
  orderRef: 'Наказ',
  minHoursPerRate: 'Мін. годин на ставку',
  // ScienceWorkType — one row of Додаток III's catalogue, edited on
  // /admin/science-plan/[id]. `code` (Код показника), `label` (Показник),
  // `coefficient` (Коефіцієнт), `isActive` (Активний) and `status` (Статус)
  // already have entries above and apply here unchanged.
  itemNumber: 'Номер пункту',
  unitNote: 'Примітка до одиниці',
  reportingForm: 'Форма звітності',
  reuse: 'Повторне використання',
  sharing: 'Розподіл між співавторами',
  identityFields: 'Поля ідентичності роботи',
  // Kept for audit entries written before D47 replaced the column.
  requiresFile: 'Потребує файл',
  linkRule: 'Посилання',
  executedMonth: 'Місяць виконання',
  startedMonth: 'Місяць початку',
  lastExecutionMonth: 'Останній місяць виконання',
  fileRule: 'Файл',
  maxPerYear: 'Максимум на рік',
  // Not columns — a short fingerprint of the JSON evidenceFields/scoring pair
  // and a plan-row count, so the audit log shows something a person can read
  // instead of two blobs of JSON (see `specsFingerprint` in
  // app/(dashboard)/admin/science-plan/[id]/actions.ts).
  specs: 'Специфікації форми',
  plannedRows: 'Запланованих рядків',
};

/**
 * Labels that apply to ONE entity, consulted before `FIELD_LABELS`.
 *
 * `FIELD_LABELS` is keyed by column name across every model, so a name shared
 * by two of them can only have one wording. «Назва» is right for a кафедра and
 * wrong for a person: the audit log printed «Назва: Ковальчук Олена Ігорівна».
 * Rather than rename the column or reword it for everybody, an entity may
 * override the few keys that mean something different to it.
 */
export const ENTITY_FIELD_LABELS: Record<string, Record<string, string>> = {
  KharakterystykaEntry: {
    position: 'Позиція ліцензійних умов',
    removedAt: 'Приховано',
    removedReason: 'Причина приховування',
  },
  FreezeSettings: {
    allFrozen: 'Заморозити все',
    kharakterystykaFrozen: 'Характеристика',
    linkedRatingFrozen: 'Показники рейтингу, що входять до характеристики',
    profileFrozen: 'Профіль НПП',
  },
  FreezeExemption: {
    exempt: 'Виняток',
  },
  // Corrections to the works behind a Рейтинг кафедри hint (owner, 2026-12-02)
  DepartmentReportWork: {
    kind: 'Дія',
    indicator: 'Пункт',
    description: 'Опис роботи',
    authors: 'Автори',
    reason: 'Причина',
  },
  AssignedDiscipline: {
    list: 'Список дисциплін',
    accepted: 'Зараховано без запису',
  },
  NonLecturer: {
    nonLecturer: 'Не лектор',
  },
  // A part of the year closed before the year (owner, 2026-12-01)
  RatingSection: {
    locked: 'Закрито для змін',
  },
  AdmittedStudent: {
    name: 'ПІБ',
    year: 'Рік вступу',
  },
  // Qualification. Plain words like `kind` and `number` are too
  // generic for the global table, so this entity owns its whole vocabulary.
  Qualification: {
    kind: 'Вид',
    institution: 'Заклад',
    documentType: 'Вид документа',
    series: 'Серія',
    number: 'Номер',
    url: 'Посилання',
    topic: 'Тема / спеціальність',
    issuedOn: 'Дата видачі',
    credits: 'Кредити',
    fileName: 'Файл',
  },
};

export const ENTITY_TYPE_LABELS: Record<string, string> = {
  STAFF: 'Штат',
  DEPARTMENT: 'Кафедра',
  FACULTY: 'Факультет',
};

export const ENTITY_ACTION_LABELS: Record<string, string> = {
  CREATE: 'Створення',
  UPDATE: 'Редагування',
  DELETE: 'Видалення',
};
