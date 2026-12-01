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
  - `link` is only for going somewhere: it opens a card, a file or a URL. An action that sits quietly in text
    (Confirm, Reset, Use this) is a `<Button variant="ghost" size="sm">`, not a link.
- **Primary**.
  - Each action group (`data-actions`) has one primary at most.
  - Accept, Merge, Approve, Send, Create and a feature's Start (its card's review) are primary.
  - A story row's Start is secondary: the row's one primary is its Accept or Merge when it has one.
  - Abandon, and every Delete and Discard, are danger: Discard card, Reject's Delete, a role's Delete, an
    annotation's Delete (in the Browser pane and in the composer's chip), the composer's draft Discard and a stale
    copy's Discard. Their confirmations are unchanged.
  - Merge is secondary when Accept is offered beside it, so Accept stays the group's one primary, and primary when it
    is on its own. The user accepts before anything merges.
- **Shortcuts**. A button with an app shortcut passes `shortcut`, so its tooltip shows the keys and it names them in
  `aria-keyshortcuts`: New project and Open folder, and the sidebar's Settings (its tooltip above it, at the window's
  foot).
- **Dropdown** (`components/controls/Dropdown.tsx`).
  - It replaces every native select: a button with a list box, worked by the arrows, Home and End, typeahead, Enter,
    Space and Escape.
  - Typeahead is a native select's: keys typed within 500 ms make one word, matched against the start of each label;
    one letter typed again and again cycles through the labels that start with it. While the list is closed, typing,
    Home and End change the value straight away.
  - A value that is none of the choices shows "Choose…" and selects nothing.
  - The list is at most `min(480px, 90vw)` wide; a longer label ends in an ellipsis and its option's title holds the
    whole of it. With no room below the button, the list opens upward.
  - `invalid` sets `aria-invalid`, which shows the fields' error state.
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
  - a second primary in a group. The source check (`primary-groups.ts`) reads the parsed JSX: each primary's own
    group, a dialog's `actions`, and a component drawn as a primary (AcceptStory, MergeStory) in each place that draws
    it. A variant worked out at run time counts as a primary whenever it can be one; two primaries may share a group
    only when one shows if X and the other unless X;
  - an icon button with no name or tooltip, or a shortcut with no tooltip;
  - a field framed outside `fields.css`;
  - a transition on any rule that styles a `.button`, in any stylesheet.
- A row's line of buttons is 28 px tall (it was 22). The Work toolbar has one height: the filter chips are 28 px, as
  New bug is.
- The sidebar's chat list and a docked pane pass `sm` down, so a chat row's Archive and a pane's Send back are small.
- Tests choose from a dropdown as a user does: by clicking it or with the keys (`dropdown-steps.ts`, e2e
  `dropdown.ts`). They read the choice from `data-value`.
