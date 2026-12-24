import type { StaffDetail } from '@/lib/queries/get-staff';
import { Mail, Phone } from 'lucide-react';
import { formatPhoneDisplay } from '@/lib/phone';
import { Avatar } from '@/components/ui/avatar';
import { avatarSrc } from '@/lib/staff/avatar';
import { CopyButton } from '@/components/ui/copy-button';
import { Badge } from '@/components/ui/badge';
import { fullName } from './primitives';
import { Card } from '@/components/ui/card';
import { PageTitle } from '@/components/ui/page-title';

/**
 * Who this is — the band the whole page hangs from.
 *
 * The old header was a name and a badge. Two things a reader actually wanted
 * were missing:
 *
 * The кафедра and the rank were briefly here too and have gone back to the
 * cards (owner, 2026-09-07). Both were second copies: the кафедра of «Місця
 * роботи» — and a сумісник has TWO, so a band with room for one always
 * misrepresented somebody — and звання/ступінь of «Академічна інформація».
 *
 * What is left is what identifies a person and how you reach them, which is all
 * a header owes anybody.
 * - **Email and phone**, each with a copy button. They had a card of their own
 *   further down the page; they are how you actually reach a person, so they
 *   belong to the name rather than to a section somebody has to scroll to.
 * - **A face.** `Avatar` — round, because a circle means a person. Initials
 *   for now, a photograph the moment uploads exist, with no call site moving.
 *   Not decoration: it gives a page about a person a subject, and makes one
 *   profile tellable from another at a glance in a list of them.
 *
 * `actions` and `badges` are slots — what goes in them depends on permissions
 * this component has no business reading.
 *
 * **Account MANAGEMENT is not here.** It was, for one revision, as a strip
 * along the foot — and it made the band taller and admin-shaped, when what it
 * held was not identity at all (owner, 2026-09-07). It lives on the tab row
 * now, with the other controls for the record. Only the state it reports —
 * «Активовано» — stays, because that is a fact about the person, like
 * «Архівований» beside it.
 */
export function IdentityBand({
  staff,
  actions,
  badges,
}: {
  staff: StaffDetail;
  actions?: React.ReactNode;
  /**
   * Anything to say beside «НПП» that the record itself does not carry —
   * «Активовано» is shown to everyone who can read the record; the route
   * supplies it.
   */
  badges?: React.ReactNode;
}) {
  // A null departmentId IS the сумісник marker: somebody with only an
  // additional кафедра has no primary one. Still worth a badge, because their
  // ставка comes out of two pools and does not count toward this кафедра's Кнпп.
  const isPartTimeOnly = !staff.department && staff.partTimeDepartments.length > 0;

  return (
    <Card className="flex flex-wrap items-center gap-5">
      <Avatar name={fullName(staff)} src={avatarSrc(staff)} size="lg" />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <PageTitle>{fullName(staff)}</PageTitle>
          <Badge tone={staff.isNpp ? 'brand' : 'muted'}>
            {staff.isNpp ? 'НПП' : 'Адміністративний'}
          </Badge>
          {staff.isExternalPartTimer && <Badge tone="warn">Зовнішній сумісник</Badge>}
          {/* Amber, like everywhere else this appears: a сумісник's ставка comes
              out of two pools and does not count toward this кафедра's Кнпп, so
              it is something to notice rather than a neutral fact. */}
          {isPartTimeOnly && <Badge tone="warn">Сумісник</Badge>}
          {staff.archivedAt && <Badge tone="muted">Архівований</Badge>}
          {badges}
        </div>

        {/* Email and phone belong to identity, not to a card of their own. They
            were a «Контакти» box two thirds down the page — the one thing
            somebody looking a colleague up is most likely to have come for, put
            where they had to go looking. */}
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
          {/* NOT links (owner, 2026-09-07). `mailto:` and `tel:` are a promise
              the machine usually cannot keep — on a department desktop they
              open whatever is registered, which is often nothing or the wrong
              client, and the reader is left wondering what they just clicked.
              What anybody actually does with these is paste them somewhere
              else, and the button beside each one does that exactly. */}
          <span className="inline-flex items-center gap-1.5 text-sm">
            <Mail aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            {staff.email}
            <CopyButton value={staff.email} what="email" className="size-6" />
          </span>

          {staff.phone && (
            <span className="inline-flex items-center gap-1.5 text-sm">
              <Phone aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              {formatPhoneDisplay(staff.phone)}
              {/* Copies the STORED form («+380441234567»), not the spaced one on
                  screen: what gets pasted goes into a dialler or another field,
                  and the grouping is for reading, not for machines. */}
              <CopyButton value={staff.phone} what="телефон" className="size-6" />
            </span>
          )}
        </div>

        {staff.archivedAt && (
          <p className="mt-3 text-sm text-muted-foreground">
            Не враховується в рейтингу поточного року, вхід у систему вимкнено
            {staff.archiveReason ? ` — ${staff.archiveReason}` : ''}
          </p>
        )}
      </div>

      {/* Pinned to the top rather than centred with the rest: an action
          belongs to the corner of the card, and dropping it to the middle of a
          tall band leaves it floating with nothing to align to. */}
      {actions && <div className="flex shrink-0 items-center gap-2 self-start">{actions}</div>}
    </Card>
  );
}

/**
 * «Активовано» / «Не активовано» — whether this person can sign in yet.
 *
 * A fact about the person, like «Архівований» beside it, which is why it is a
 * badge on the band rather than part of the account controls on the tab row:
 * those are things you DO, this is something that is true (owner, 2026-09-09).
 *
 * Green for done and amber for pending, the same two the rest of the app uses
 * for exactly this pair — §3 allows a hue on a small indicator that reports one
 * condition. Amber and not red: a person who has not set a password yet is a
 * normal state on a roster of 300, not a fault.
 *
 * The pill itself is `components/ui/badge.tsx` since 2026-09-10, when
 * the claims table became its second caller.
 *
 * Shown to everyone who can read the record, and the ROUTE decides that —
 * `RecordHeader` passes this in and a band that is handed nothing renders
 * nothing.
 */
export function ActivationBadge({ activated }: { activated: boolean }) {
  return (
    <Badge tone={activated ? 'ok' : 'warn'}>{activated ? 'Активовано' : 'Не активовано'}</Badge>
  );
}
