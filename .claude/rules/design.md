---
paths:
  - 'app/**/*.tsx'
  - 'app/globals.css'
  - 'components/**/*.tsx'
  - 'lib/rating/pdf-chart.tsx'
---

# UI: design, colour, feedback, Tailwind

**Design direction:** «Аврора» — glass and a colour wash over the university's own
`#4472C4`, Manrope, card-based. **The rules live in `docs/aurora.md`: read the
sections your change touches (table below), and change a rule there rather than deciding per
screen.**
shadcn/ui remains the component base. All UI text in Ukrainian.

Chrome is neutral, and `--brand` marks the primary action, the active tab and nav
item, links and one accent figure. Where this note and `docs/aurora.md` differ,
that document wins.

`docs/aurora.md` is long. A change of text or logic that draws nothing new needs none of it.
Otherwise find the `## N.` heading and read that section:

| Drawing                                       | Section of `docs/aurora.md`        |
| --------------------------------------------- | ---------------------------------- |
| a card, panel or page background; its shadow  | §1 Surfaces, §2 Elevation          |
| any colour, link, status or delete button     | §3 Colour                          |
| text sizes and strengths; an empty value      | §4 Type, §5 Empty values           |
| an animation or transition                    | §6 Motion                          |
| a form, input, checkbox or mask               | §7 Form controls                   |
| a dropdown or picker list; a date             | §8 Lists that float, §9 Calendar   |
| a dialog, popup or tooltip                    | §10 Things that float              |
| a new or shared component                     | §11 Where a shared component lives |
| `globals.css`, or a style that does not apply | §12 Traps                          |
| a scrolling area                              | §13 The scrollbar                  |

Read the whole document only for a new screen or a redesign.

**The PDF charts** come from @react-pdf/renderer at `/api/export/rating-chart`, which needs the TTF in
`public/fonts/` (Geist's woff2 is unreadable to it and has no Cyrillic). No headless
browser: Puppeteer would add ~300MB of Chromium to the image for two bar charts.

**On-screen charts share the circulated reports' palette.** The university's Word PDFs
(`edu-reference/*.pdf`, reproduced by `lib/rating/pdf-chart.tsx`) use `#4472C4` for the
single series on «Рейтинг кафедр», and `#C00000` (total) beside `#0070C0` (розділ) on a
department's staff chart. The app adopts the same family as CSS tokens — `--chart-accent`
(blue `#4472C4`) for a chart series and `--chart-total` (red `#C00000`) for the «Загальний
бал» bar paired with a розділ — so screen and print read as one thing. Red for a total is
not a warning here; it is their house style. Both tokens are stepped lighter in dark mode
so they hold on the `oklch(0.205)` card.

**Colour marks a series, not decoration.** A chart uses one accent for a single series and
lets length do the comparing; it reaches for a second hue only where there are genuinely
two series — the paired кафедра view (total vs розділ), matching the printed sheet. The
score distribution is an `AreaChart` (a continuum, not a ranking): a gradient fill with a
dot per band and a dashed foreground median line. The `--chart-1…5` gray ramp remains for
any future monochrome chart, stepped separately for light and dark because the dark card
sits at `oklch(0.205)` and a flipped light ramp would sink into it.

**Chrome and data stay neutral; small status indicators may carry a hue.** Layout,
tables and text are gray. A small badge or icon that reports **state** is the one
place hue is allowed off the chart palette, because it encodes one condition, not a category:

- **`--success`** — ok / verified / valid (activation done, «Перевірено», a valid DOI/ISBN)
- **`--warning`** — pending / needs attention (not activated, «не вказано», «Сумісник»)
- **`--error`** — destructive / error (delete, discard)

**Always the token, never a Tailwind palette class.** There were 160 hardcoded
`green-*` / `amber-*` / `red-*` classes before these tokens existed, in a dozen
shades that did not agree. Each status is a PAIR — `--x` for the text and
`--x-surface` for the tint it sits on — and red text on a red tint takes
`text-error-strong`, because `--error` measures 3.98 there, under AA. The rules are
§3 of `docs/aurora.md`.

Examples live in `staff-table`, `account-card`, `moderation-list`, `audit-log`,
`admin/rating`, and the `doi-input` / `isbn-input` checkmarks. The «Сумісник»
pill is amber for the same reason (owner, 2026-08-24): that row's ставка comes
out of two pools, it does not count toward this кафедра's `Кнпп`, and it raises
the кафедра's own pool minimum — a head scanning the grid has to notice it. This is deliberately narrow:
anything larger than a pill/icon, and colouring a **table row** by value, still breaks the
rule.

## UI feedback conventions

Feedback must appear as close to its cause as possible:

- **Field-level problems → inline.** Required-but-empty, wrong format, etc. render as red text directly under the field (react-hook-form resolver + `FormField` error). Never a toast for something a field can show itself.
- **Modal (dialog)** — for actions the user must explicitly confirm (destructive, irreversible) or events they must understand before continuing.
- **Toast** — only for quick transient outcomes with no specific element to attach to: save success, unexpected server error.

## Tailwind v4 + shadcn conventions

- No `tailwind.config.js` — configure via `@theme` directive in `app/globals.css`
- Use Tailwind utility classes; avoid arbitrary values (`[value]`) when a standard utility exists
- Follow shadcn/ui patterns for all base UI components
- A media query in `globals.css` goes inside `@layer components`: the v4 build drops a bare top-level one
