# 0053 — One set of controls: Button, Dropdown and one field style

Date: 2026-11-30 · Status: proposed

## Context

The whole-app critique of 2026-11-29 found many kinds of buttons and fields (P1 3, P2 7). Each area had its own
`.btn` face, Review draft had another, and the browser pane had its own buttons and native selects. A user couldn't
tell the main action from a minor or risky one, and fields behaved differently from place to place. STORY-77 added the
tokens, the styles lint and the focus ring. STORY-82 added the `[data-tip]` tooltip and the `MenuButton` menus.
STORY-78 builds on those, adding no second menu or tooltip.

## Decision

- **Button** (`components/controls/Button.tsx`, `button.css`). This is every action button in the app.
  - Variants: `primary`, `secondary` (the default), `ghost` and `danger`.
  - Sizes: `md` (32 px, 12 px a side) for dialogs, forms and pages; `sm` (28 px, 8 px a side) for rows, the card
    pane and toolbars. The small padding keeps a story's line of session, actions and PR on one row at 1280 px.
  - A docked pane passes `sm` down through `ButtonSizeContext`, and a button can set its own size.
  - An icon-only button must have a `label` (the type requires it). The label is its accessible name and its tooltip,
    unless `tip` gives a shorter tooltip.
  - `shortcut` shows the keys after the tooltip, two spaces apart, and sets `aria-keyshortcuts`.
  - Variants and sizes are `:where()`'d to the weight of `.button`, so an area's class can shape a button (Send is
    round) without out-ranking its states.
  - A Button changes its colours at once, with no transition, so a theme switch or a new state never shows a colour
    half-way that fails contrast while it lasts.
- **Names** (`src/controls.ts`, exported as `@featra/client/controls`).
  - It names the variants and sizes.
  - It also names the few raw buttons that are controls of their own, not actions:
    - row, disclosure, nav, link, thumb, chip;
    - inline-text, menuitem, menu, switch, dropdown.
  - Each of those carries its kind in `data-control`. Tests and journeys read these lists, so they never copy them.
- **Primary**.
  - Each action group (`data-actions`) has one primary at most.
  - Accept, Merge, Approve, Send, Create and Start are primary.
  - Abandon, Discard card and Reject's Delete are danger. Their confirmations are unchanged.
  - Merge is secondary when Accept is offered beside it, so Accept stays the group's one primary.
- **Dropdown** (`components/controls/Dropdown.tsx`).
  - It replaces every native select: a button with a list box, worked by the arrows, Home and End, typeahead, Enter,
    Space and Escape.
  - Choices can sit under group headings.
  - In a form it is a field (`labelledBy`): named by its label and then its choice, and as wide as the form.
  - In a pane it is compact ("Device: Fit").
  - The button exposes the chosen value as `data-value`.
- **Fields** (`fields.css`).
  - `.text-field` (inputs and text areas) and `.dropdown-button` share one rule for each state: rest, hover, focus,
    disabled and error (`aria-invalid`). Open counts as focused.
  - `.text-field.sm` is the 28 px field in a toolbar.
  - Only the composer's box (ADR 0052) and the segmented control frame a field their own way.
  - Editing an inline text makes it a text field.

## Consequences

- A new button is a `Button`, or a raw button that names a kind in `CONTROL_KINDS`. A source scan
  (`one-set-of-controls.test.ts`) and the e2e journey (`one-set-of-controls.spec.ts`) fail otherwise. They also fail on:
  - a native select;
  - a second primary in a group;
  - an icon button with no name or tooltip;
  - a field framed outside `fields.css`.
- A row's line of buttons is 28 px tall (it was 22). New bug is a 28 px button beside the 24 px filter chips.
- Tests choose from a dropdown as a user does: by clicking it or with the keys (`dropdown-steps.ts`, e2e
  `dropdown.ts`). They read the choice from `data-value`.
