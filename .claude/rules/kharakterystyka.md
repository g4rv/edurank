---
paths:
  - 'lib/kharakterystyka/**'
  - 'app/*/{profile,staff,achievements}/**/kharakterystyka/**'
  - 'app/*/admin/kharakterystyka-check/**'
  - 'app/api/export/kharakterystyka/**'
  - 'components/kharakterystyka/**'
  - 'validations/{kharakterystyka,licence-positions}*.ts'
  - 'lib/queries/*{kharakterystyka,knpp}*.ts'
---

# Характеристика (п.38)

Full specification: `docs/kharakterystyka.md`. The п.38 licence document: twenty
positions a person either satisfies or does not, derived from their activities over a
five-year window. `Кнпп` — how many people on a кафедра meet enough of them — is
**never stored**; it is computed in `lib/queries/get-department-knpp.ts`, because
freezing it would go stale the moment somebody submits an achievement.

**An НПП touches their Характеристика only through the rating and п.15 / п.20**
(owner, 2026-11-17): they type and remove lines on those two positions alone
(`SELF_TYPEABLE_POSITIONS`, `removePositionProblem` in
`lib/kharakterystyka/self-entry.ts`); lines typed elsewhere before stay and
count, and only ADMIN removes them. The freeze switch still closes all of it.

**Any line can be removed — final — by ADMIN** (2026-10-06; the НПП only on
п.15 / п.20 since 2026-11-17). An open year's rating line is deleted from the rating too; a
closed year's is only hidden (`KharakterystykaRemovedLine`); an imported one is
hidden (`removedAt`) so a re-import cannot bring it back. The table is
«Removing a line» in `docs/kharakterystyka.md`.

Which indicators satisfy which position is `ActivityType.licencePositions`, a JSON
column and not a list in code — for the same reason `requiresVerification` and
`entityFirstEntry` are columns: a code list silently excludes every indicator an
admin builds themselves, and the вчена рада votes new ones in yearly.
