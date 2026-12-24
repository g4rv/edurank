---
name: verify
description: Check a finished change in the running EduRank app. Use after changing a page, form, server action or permission, or when asked whether something really works.
---

# Verify a change in the running app

Goal: see the changed behaviour work, and see it refuse what it should refuse.
One pass over what changed is enough. Go deeper only when a mistake would be
silent and costly: saved points, hours, ставки, permissions, deleted data.

## 1. Find out what you are connected to

- The owner runs `pnpm dev` (http://localhost:3000) and Docker. If the app does
  not answer, ask them to start it.
- The local database may be a copy of production with real people in it. Print
  only its name, never the rest of `.env`:
  `node -e "require('dotenv/config'); const u = new URL(process.env.DATABASE_URL); console.log(u.hostname, u.pathname)"`
- Continue only when the host is `localhost`. Create, edit and delete only
  records you made for the check, and remove them afterwards.
- Sign in with a test account. If you have no login for this database, ask for
  one; do not reset a real person's password.

## 2. Check

1. Do what the change is for, as the role that uses it, with the Playwright tools.
2. Reload the page and confirm the result was saved.
3. Try one thing that must be refused: a wrong value, another role, a closed year.
4. For UI, look at a screenshot at desktop and phone width, light and dark.

## When it looks wrong but the code is right

- `Unknown argument …`, or an old `.env` value: the dev server started before
  `pnpm db:generate` or the edit. Ask the owner to restart it.
- A style is missing: the dev server did not see a shell write to `globals.css`.
  Save the file again with the Edit tool, then check the stylesheet it serves.
- Every page is a 404: `.next/dev` is broken. Ask the owner to stop the server,
  move that folder aside and start again.

## No server or browser, as in a cloud session

Run `pnpm install --frozen-lockfile`, `pnpm db:generate` and `pnpm check`, and
say plainly that the change was not seen in a browser.

## Report

What you did, as which role, what you saw, and what you did not check.
