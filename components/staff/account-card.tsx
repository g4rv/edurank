'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { toast } from 'sonner';
import { KeyRound, LockOpen, LogOut, MailPlus, RotateCcw } from 'lucide-react';
import {
  sendInvite,
  resetPassword,
  setPasswordManually,
  forceLogout,
  changeRole,
  unlockLogin,
  type AccountActionState,
} from '@/app/(dashboard)/staff/[id]/actions';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/aurora/ui/alert-dialog';
import { Button } from '@/components/aurora/ui/button';
import { FormField } from '@/components/ui/form-field';
import { PassInput } from '@/components/aurora/ui/pass-input';
import { PasswordRules } from '@/components/ui/password-rules';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/aurora/ui/select';
import { RatingInspectDialog } from '@/components/staff/rating-inspect-dialog';
import { ROLE_LABELS } from '@/lib/labels';
import { setPasswordSchema, type SetPasswordSchema } from '@/validations/account';
import type { Role } from '@/lib/generated/prisma/client';
import type { StaffAccount } from '@/lib/queries/get-staff-account';
// Type only: that module imports `lib/auth` (server), and `import type` is erased.
import type { AccountGrants } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import { RequiredFields } from '@/components/ui/required-fields';
import { KYIV } from '@/lib/kyiv-time';

interface AccountCardProps {
  staffId: string;
  account: StaffAccount;
  isSelf: boolean;
  /** ADMIN sees the role select, unlock and the lockout note; an editor sees none of them */
  isAdmin: boolean;
  /** Which of the three shared actions this viewer may take on this person */
  grants: AccountGrants;
  /**
   * An archived person cannot sign in, so no credential button is drawn for
   * anybody, ADMIN included (owner, 2026-10-12). The role select stays.
   */
  archived?: boolean;
}

/**
 * Can this person sign in — one badge.
 *
 * Exported because it belongs to the IDENTITY BAND rather than to this card
 * (owner, 2026-09-07). «Архівований» is already up there and says almost the
 * same thing, so the two sitting apart was the odd part: whether somebody can
 * get in is a fact about who they are, like НПП or Сумісник, and not a detail
 * of a panel two thirds down the right column.
 *
 * Green and amber — the project's own «ok» and «needs attention», the second
 * being the same amber as «Сумісник».
 */
export function AccountBadge({ account }: { account: StaffAccount }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
        account.isActivated ? 'bg-success-surface text-success' : 'bg-warning-surface text-warning'
      )}
    >
      {account.isActivated ? 'Активовано' : 'Не активовано'}
    </span>
  );
}

/**
 * Everything the viewer can DO to an account. An ADMIN gets the role and the
 * unlock; an EDITOR gets only the invite / password / sessions buttons their
 * division holds (`grants`). Which are drawn is a convenience — the actions
 * re-check the same guard on the server.
 *
 * Two shapes, because it is rendered in two places:
 *
 * - `card` — stacked, full-width buttons. What it has always been, and what
 *   `/staff/[id]` still renders.
 * - `bar` — one row of `h-8` controls, sized to sit beside the tab bar. The
 *   card was far wider than its own contents needed (owner, 2026-09-07): a
 *   column of five full-width buttons carrying two words each, taking half the
 *   page to say what a row says.
 *
 * The notes travel with it either way. An invitation date and a lockout are the
 * context for the buttons beside them, so they must not be left behind in a
 * card the buttons have moved out of.
 */
export function AccountControls({
  staffId,
  account,
  isSelf,
  isAdmin,
  grants,
  archived = false,
  variant = 'card',
}: AccountCardProps & { variant?: 'card' | 'bar' }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const bar = variant === 'bar';

  function run(action: () => Promise<AccountActionState>) {
    startTransition(async () => {
      const result = await action();
      if ('error' in result) {
        toast.error(result.error);
        return;
      }
      if (result.message) toast.success(result.message);
      router.refresh();
    });
  }

  return (
    <div className={cn('flex', bar ? 'flex-wrap items-center gap-x-3 gap-y-2' : 'flex-col gap-4')}>
      {isAdmin && (
        <div className={cn('flex', bar ? 'items-center gap-2 pl-2' : 'flex-col')}>
          <span className={cn('text-muted-foreground', bar ? 'text-sm' : 'text-xs')}>Роль</span>
          <div className={bar ? '' : 'mt-1'}>
            <Select
              value={account.role}
              disabled={isPending || isSelf}
              onValueChange={(value) => run(() => changeRole(staffId, { role: value as Role }))}
            >
              <SelectTrigger className={bar ? 'w-40' : 'w-full'}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(ROLE_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      <div className={cn('flex gap-2', bar ? 'flex-wrap items-center' : 'flex-col')}>
        {!archived && isAdmin && account.lockedUntil && (
          <Button
            variant="outline"
            className={bar ? 'rounded-md' : undefined}
            size={bar ? 'default' : 'sm'}
            disabled={isPending}
            onClick={() => run(() => unlockLogin(staffId))}
          >
            <LockOpen />
            Зняти блокування входу
          </Button>
        )}

        {!archived && grants.invite && !account.isActivated && (
          <Button
            variant="outline"
            className={bar ? 'rounded-md' : undefined}
            size={bar ? 'default' : 'sm'}
            disabled={isPending}
            onClick={() => run(() => sendInvite(staffId))}
          >
            <MailPlus />
            {account.invite ? 'Надіслати повторно' : 'Надіслати запрошення'}
          </Button>
        )}

        {!archived && grants.password && account.isActivated && (
          <ConfirmButton
            icon={<RotateCcw />}
            label="Скинути пароль"
            title="Скинути пароль?"
            description="Пароль буде видалено, всі сесії завершено, а на email прийде лист із посиланням для встановлення нового пароля."
            confirmLabel="Скинути"
            size={bar ? 'default' : 'sm'}
            className={bar ? 'rounded-md' : undefined}
            disabled={isPending}
            onConfirm={() => run(() => resetPassword(staffId))}
          />
        )}

        {/* By hand is the fallback for a bounced mailbox: an editor gets it only
            for somebody who never activated (owner, 2026-10-12) — on an
            activated person it would let them sign in as that person. They use
            «Скинути пароль». ADMIN always sees it; the action re-checks. */}
        {!archived && grants.password && (isAdmin || !account.isActivated) && (
          <ManualPasswordDialog
            size={bar ? 'default' : 'sm'}
            className={bar ? 'rounded-md' : undefined}
            disabled={isPending}
            onSubmit={(data) => run(() => setPasswordManually(staffId, data))}
          />
        )}

        {!archived && grants.sessions && account.isActivated && !isSelf && (
          <ConfirmButton
            icon={<LogOut />}
            label="Завершити всі сесії"
            title="Завершити всі сесії?"
            description="Людину буде розлогінено на всіх пристроях при наступному запиті."
            confirmLabel="Завершити"
            size={bar ? 'default' : 'sm'}
            className={bar ? 'rounded-md' : undefined}
            disabled={isPending}
            onConfirm={() => run(() => forceLogout(staffId))}
          />
        )}

        {/* An ADMIN reads every section already, so there is nothing to grant */}
        {!archived && isAdmin && account.role !== 'ADMIN' && (
          <RatingInspectDialog
            staffId={staffId}
            sections={account.inspectSections}
            size={bar ? 'default' : 'sm'}
            className={bar ? 'rounded-md' : undefined}
            disabled={isPending}
          />
        )}
      </div>

      {/* On the bar these take the whole width, so a lockout warning never has
          to compete with a select for a line. */}
      {(archived ||
        (isAdmin && isSelf) ||
        (!archived && grants.invite && !account.isActivated && account.invite) ||
        (!archived && isAdmin && account.lockedUntil)) && (
        <div className={cn('flex flex-col gap-1', bar && 'basis-full px-2 pb-1')}>
          {isAdmin && isSelf && (
            <p className="text-xs text-muted-foreground">Власну роль змінити не можна</p>
          )}

          {archived && (
            <p className="text-xs text-muted-foreground">
              Обліковий запис архівованої людини змінювати не можна
            </p>
          )}

          {!archived && grants.invite && !account.isActivated && account.invite && (
            <p className="text-xs text-muted-foreground">
              Запрошення надіслано {account.invite.sentAt.toLocaleDateString('uk-UA', KYIV)}
              {account.invite.expired && ' — посилання протерміноване'}
            </p>
          )}

          {/* Only while it is actually locked. A permanent «не заблоковано» line
              would be noise on 300 pages to serve the rare one. */}
          {!archived && isAdmin && account.lockedUntil && (
            <p className="rounded-lg border border-warning/40 bg-warning-surface px-3 py-2 text-xs text-warning">
              Вхід заблоковано після невдалих спроб — до{' '}
              {account.lockedUntil.toLocaleTimeString('uk-UA', {
                ...KYIV,
                hour: '2-digit',
                minute: '2-digit',
              })}
              . Людина може зачекати або ви знімаєте блокування зараз.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The card form — still what `/staff/[id]` renders, until that page moves over
 * to the band.
 */
export function AccountCard(props: AccountCardProps) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-sm font-semibold tracking-wide text-foreground uppercase">
          Обліковий запис
        </h2>
        <AccountBadge account={props.account} />
      </div>
      <AccountControls {...props} />
    </div>
  );
}

function ConfirmButton({
  icon,
  label,
  title,
  description,
  confirmLabel,
  size = 'sm',
  className,
  disabled,
  onConfirm,
}: {
  icon: React.ReactNode;
  label: string;
  title: string;
  description: string;
  confirmLabel: string;
  size?: 'sm' | 'default';
  /**
   * Always `outline`, in a `ToolbarGroup` and on the card alike (owner,
   * 2026-09-30, reversing 2026-09-09's «a strip is the object and its contents
   * are not»). Borderless, «Скинути пароль» and «Завершити всі сесії» did not
   * read as buttons at all — they looked like captions in the bar. The bar
   * passes `rounded-md`, the radius of the tab beside it, so the outline sits
   * inside the strip's own corner.
   */
  className?: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size={size} className={className} disabled={disabled}>
          {icon}
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Скасувати</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ManualPasswordDialog({
  size = 'sm',
  className,
  disabled,
  onSubmit,
}: {
  size?: 'sm' | 'default';
  /** `rounded-md` in a `ToolbarGroup` — see the note on `ConfirmButton`. */
  className?: string;
  disabled: boolean;
  onSubmit: (data: SetPasswordSchema) => void;
}) {
  const [open, setOpen] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<SetPasswordSchema>({
    resolver: standardSchemaResolver(setPasswordSchema),
  });
  // `useWatch` rather than `watch()`: the latter returns a fresh function the
  // React Compiler cannot memoize, and it warns about it.
  const password = useWatch({ control, name: 'password' }) ?? '';

  function submit(data: SetPasswordSchema) {
    onSubmit(data);
    setOpen(false);
    reset();
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size={size} className={className} disabled={disabled}>
          <KeyRound />
          Встановити пароль вручну
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Встановити пароль вручну</AlertDialogTitle>
          <AlertDialogDescription>
            Резервний варіант, якщо лист не доходить. Передайте пароль людині особисто.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <RequiredFields schema={setPasswordSchema}>
          <form onSubmit={handleSubmit(submit)} className="space-y-4">
            <FormField htmlFor="manual-password" label="Новий пароль" error={errors.password}>
              <PassInput
                id="manual-password"
                autoComplete="new-password"
                {...register('password')}
              />
              <PasswordRules value={password} className="mt-2" />
            </FormField>
            <FormField
              htmlFor="manual-confirm"
              label="Повторіть пароль"
              error={errors.confirmPassword}
            >
              <PassInput
                id="manual-confirm"
                autoComplete="new-password"
                {...register('confirmPassword')}
              />
            </FormField>
            <AlertDialogFooter>
              <AlertDialogCancel type="button">Скасувати</AlertDialogCancel>
              <Button type="submit">Встановити</Button>
            </AlertDialogFooter>
          </form>
        </RequiredFields>
      </AlertDialogContent>
    </AlertDialog>
  );
}
