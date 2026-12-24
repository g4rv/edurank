---
paths:
  - 'lib/{auth,activation}.ts'
  - 'lib/auth/**'
  - 'lib/mail/**'
  - 'app/*/{login,activate,forgot-password}/**'
  - 'app/*/admin/invites/**'
  - 'app/*/staff/*/actions*.ts'
  - 'components/staff/account-card.tsx'
  - 'validations/{account,login}.ts'
  - 'lib/permissions*.ts'
---

# Accounts: sign-in, invites, passwords, letters

**Auth:** Email + password, no OAuth. NextAuth v5 credentials provider with **JWT sessions — no database adapter**. The `jwt` callback in `lib/auth.ts` re-reads the Staff row on every call so role changes and the `tokenVersion` kill-switch (`forceLogout`) take effect immediately.

**Letters are limited** (owner, 2026-10-12): per person, one per 60 s and three
per 6 h, counted from the `MailSend` table by `lib/mail/allowance.ts`. This covers
every emailed link — invite and reset, including `/forgot-password`. ADMIN is
exempt. A row is written only **after the mail server accepted** the message, so
a failed send costs nothing. `/forgot-password` skips a limited request silently
(no enumeration) and its page text states the rule.

**Account switches (owner, 2026-10-12).** Three booleans on `Division`, set by
ADMIN on the division settings page, audited like the others, all `false` until
ticked: `canInviteStaff` («Надсилання запрошень»), `canSetPasswords` (set a
password **and reset one** — one switch covers both) and `canEndSessions`
(`forceLogout`). Like `canModerateRating` and `canOverseeScience` they are
columns, not entity rows.

- **An editor reaches only `USER` records.** `accountGrantsFor` in
  `lib/permissions.ts` returns the switches for a caller and a target; it is the
  only door. Without the `USER`-only rule «set pass» would be an account takeover
  of an admin or another editor. An editor therefore never acts on themselves.
- **An editor sets a password by hand only for a never-activated person**
  (owner, 2026-10-12; `passwordHash` is null). For an activated person — who may be
  a завідувач, a декан or hold other power — they use «Скинути пароль», which mails
  the person a link. ADMIN may set one for anyone.
- **No credential action on an archived person, ADMIN included** (owner,
  2026-10-12): invite, reset, password by hand, end sessions and unlock are
  refused — an archived account cannot sign in, so a letter is useless and a
  set password would survive a restore. Restore the person first. The buttons
  are not drawn, and `/forgot-password` sends nothing but answers as usual.
  `changeRole` is not a credential action and is unchanged.
- **Stay ADMIN-only:** `unlockLogin`, `changeRole`, bulk invite
  (`/admin/invites`, the invite checkbox on `createStaff`). Archive is still
  `STAFF DELETE`, not a switch.
- **Activation is visible to editors, heads and деканs** («Не активований»
  pill, the badge on `/staff`, `/my-department`, `/my-faculty`). Seeing it is not
  doing anything: heads and деканs get no buttons. Role and ставка stay
  ADMIN-only.
