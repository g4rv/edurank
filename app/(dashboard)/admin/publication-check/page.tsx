import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { activeYear } from '@/lib/queries/get-active-template';
import { listPublicationCheck } from '@/lib/queries/list-publication-check';
import { EmptyState } from '@/components/ui/card';
import { LinkTabs } from '@/components/ui/link-tabs';
import { PublicationCheckList, type Mode } from '@/components/admin/publication-check-list';
import { KYIV } from '@/lib/kyiv-time';
import { PageTitle } from '@/components/ui/page-title';

/**
 * «Роки публікацій у рейтингу» (owner, 2026-12-03; rebuilt on the check of
 * 2026-12-05). The rating counts the works of its own year. Each Розділ 3
 * description was read for its year and completeness, co-authors' entries of
 * one work were joined, and the works with no year were searched for in the
 * sources — `publication-check.json`, see `lib/rating/publication-check.ts`.
 * Here ADMIN acts on it: discards what does not belong, accepts what does, puts
 * the corrected description in.
 *
 * ADMIN only. Not the Характеристика's year check (`/admin/kharakterystyka-check`).
 */

const MODES: Mode[] = ['old', 'p3', 'p2', 'p1', 'accepted'];

export default async function PublicationCheckPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await auth();
  if (!session) redirect('/login');
  if (session.user.role !== 'ADMIN') redirect('/');

  const year = await activeYear();
  if (year === null) return <EmptyState>Рейтинговий рік ще не налаштовано.</EmptyState>;

  const { checkedAt, works } = await listPublicationCheck(year);
  const accepted = (w: (typeof works)[number]) => w.members.every((m) => m.verified);
  const of = (mode: Mode) =>
    mode === 'accepted'
      ? works.filter(accepted)
      : works.filter((w) => w.stage === mode && !accepted(w));

  const { tab } = await searchParams;
  const mode = MODES.find((m) => m === tab) ?? 'old';
  const href = (t: Mode) => `/admin/publication-check${t === 'old' ? '' : `?tab=${t}`}`;
  const label: Record<Mode, string> = {
    old: `До ${year - 1} року`,
    p3: 'Без року або неповний опис',
    p2: `${year - 1} рік`,
    p1: `${year} рік`,
    accepted: 'Прийняті',
  };
  const unchecked = works
    .flatMap((w) => w.members)
    .filter((m) => m.state === 'new' || m.state === 'changed').length;

  return (
    <div className="space-y-6">
      <div>
        <PageTitle>Роки публікацій у рейтингу {year}</PageTitle>
        <div className="mt-0.5 max-w-3xl space-y-1.5 text-sm text-foreground-soft">
          <p>
            Рейтинг {year} враховує праці {year} року. Кожен бібліографічний опис розділу 3
            прочитано: рік видання і чи повний опис. Одна робота, яку внесли кілька співавторів,
            показана один раз з усіма авторами. Роботи без року шукали в джерелах (Crossref, сайти
            журналів) — що знайдено, видно в картці з посиланням.
          </p>
          <p>
            «Відхилити» прибирає бали й показує автору причину; запис можна повернути на сторінці
            «Модерація». «Прийняти» ставить «Перевірено» — такий запис скрипт відхилення не чіпає.
          </p>
          <p>
            {checkedAt
              ? `Перевірка від ${checkedAt.toLocaleDateString('uk-UA', KYIV)}.`
              : 'Файл перевірки не знайдено — рік прочитано лише автоматично.'}
            {checkedAt &&
              unchecked > 0 &&
              ` Записів, внесених або змінених після неї: ${unchecked} — їхній рік прочитано автоматично.`}
          </p>
        </div>
      </div>

      <LinkTabs
        tabs={MODES.map((m) => ({
          href: href(m),
          label: label[m],
          active: mode === m,
          count: of(m).length,
        }))}
      />

      <PublicationCheckList key={mode} mode={mode} works={of(mode)} ratingYear={year} />
    </div>
  );
}
