# Glossary

The Ukrainian terms the notes use and their names in the code. «Note» is a file in
`.claude/rules/`. No rules live here.

| Term                         | Meaning                                                 | In code                                                    | Note                     |
| ---------------------------- | ------------------------------------------------------- | ---------------------------------------------------------- | ------------------------ |
| НПП                          | науково-педагогічний працівник, academic staff          | `Staff.isNpp = true`                                       | university-structure.md  |
| факультет / декан            | faculty and its dean                                    | `Faculty`, `Faculty.deanId`                                | university-structure.md  |
| кафедра / завідувач          | department and its head                                 | `Department`, `Department.headId`                          | university-structure.md  |
| відділ                       | university-wide division; its editors hold the rights   | `Division`, `registryKey`                                  | roles-and-permissions.md |
| ННВ                          | навчально-науковий відділ, the division that moderates  | a `Division` row                                           | roles-and-permissions.md |
| сумісник / сумісництво       | a person on an additional кафедра                       | `StaffDepartment`; null `Staff.departmentId`               | university-structure.md  |
| зовнішній сумісник           | part-timer from another institution, outside the rating | `Staff.isExternalPartTimer`                                | external-part-timer.md   |
| ставка                       | work rate a кафедра pays a person, in hundredths        | `StakeAllocation`, `Staff.employmentRate` (the sum)        | stakes.md                |
| Кст / основний фонд          | a кафедра's pool of ставки for a year                   | `DepartmentStake.kstHundredths`                            | stakes.md                |
| бонусний фонд                | the second, later fund for recruitment bonuses          | `DepartmentStake.bonusPoolHundredths`                      | stakes.md                |
| Мін / Макс                   | a person's floor and ceiling on one кафедра             | `StaffStakeLimits`                                         | stakes.md                |
| розподіл / додаток 2         | the head's spread of the pool                           | `StakeDistribution`, `/stakes/[id]`                        | stakes.md                |
| здобувачі / реєстр           | recruited students and the admitted-student register    | `StudentClaim`, `AdmittedStudent`                          | stakes.md                |
| рейтинг / бали               | the yearly rating, scored in points                     | `RatingTemplate`, `Activity`, `RatingEntry`                | rating.md                |
| розділ                       | one of the rating's five sections                       | `RatingSection`, `/achievements/[section]`                 | rating.md                |
| показник                     | one rating indicator (1.6, 3.11, 5.1 …)                 | `ActivityType`                                             | rating-indicators.md     |
| Характеристика / п.38        | the licence document of twenty positions                | `lib/kharakterystyka/`, `ActivityType.licencePositions`    | kharakterystyka.md       |
| Кнпп                         | how many people on a кафедра meet enough positions      | `lib/queries/get-department-knpp.ts` (never stored)        | kharakterystyka.md       |
| заморозка                    | the freeze switches                                     | `FreezeSettings`, `FreezeExemption`, `lib/freeze/`         | freeze.md                |
| Додаток III / наукова робота | science work planned and reported in годинах            | `SciencePlanTemplate`, `ScienceWorkType`                   | science-plan.md          |
| навчальний рік               | academic year, «2026/2027»                              | `SciencePlanTemplate.academicYear`                         | science-plan.md          |
| план / факт                  | hours intended / hours proved                           | `SciencePlan` + `SciencePlanRow` / `ScienceRecord`         | science-records.md       |
| співавтор                    | co-author sharing a work's pool                         | `ScienceRecord`, `ScienceCoauthorShare`                    | science-records.md       |
| аспірант                     | PhD student and their керівник                          | `Aspirant`, `AspirantSupervisor`                           | science-records.md       |
| диплом / освіта              | a person's diplomas                                     | `Diploma`                                                  | diplomas.md              |
| підвищення кваліфікації      | courses and internships                                 | `Qualification`                                            | qualifications.md        |
| мовний сертифікат            | English / Ukrainian language certificate                | `LanguageCertificate`                                      | language-certificates.md |
| перевірка профілів           | ORCID / WoS / Scopus / Scholar check                    | `ProfileCheck`, `ProfileCheckRun`                          | profile-check.md         |
| новачок                      | стаж 0, not expected to have a rating                   | `Staff.pedagogicalExperience = 0`, `lib/staff/newcomer.ts` | newcomer.md              |
| рейтинг кафедри              | the кафедра's own report                                | `DepartmentIndicator`, `DepartmentReport`                  | department-rating.md     |
| перегляд рейтингу            | read-only inspection of rating sections                 | `Staff.ratingInspectSections`                              | rating-inspection.md     |
| освітня програма             | educational programme                                   | `EducationalProgramme`                                     | rating-fields.md         |
