---
id: STORY-78
type: story
title: One set of buttons, fields and menus
status: In Review
parent: FEAT-21
order: 3
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-78-one-set-of-controls
pr: https://github.com/MPiland/featra/pull/105
created: 2026-11-29T22:30:00Z
history:
  - at: 2026-11-29T22:30:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-11-30T22:16:29Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-01T00:25:25Z
    field: status
    from: In Progress
    to: In Review
    by: session:story-78
---

## Description

As a builder, I can tell at a glance which action is the main one, which is risky, and which is minor, and every field and menu behaves the same.

## Acceptance criteria

- [x] One Button component with primary, secondary, ghost and danger variants at two sizes (28 and 32px). Every button in the app uses it - packages/client/test/components/controls/Button.test.tsx::Button: variants and sizes (AC1) > has primary, secondary, ghost and danger, at sm (28px) and md (32px) - packages/client/test/components/controls/Button.test.tsx::Button: variants and sizes (AC1) > takes its pane's size, unless it gives its own - packages/client/test/one-set-of-controls.test.ts::one Button (AC1) > every raw <button> outside Button is a control of its own, which says what it is - packages/client/test/one-set-of-controls.test.ts::one Button (AC1) > no class of the old buttons is left, in the source or the stylesheets - apps/desktop/e2e/one-set-of-controls.spec.ts::STORY-78: Work, the card, chat, Settings and Inbox use one set of buttons, fields and menus
- [x] Each action group has at most one primary button. Accept, Merge, Approve and Send are primary; Abandon, Delete and Discard are danger - packages/client/test/components/accept-story.test.tsx::AC1: Accept and Send back for a story in Acceptance > Accept is the one primary in its row, pane and session; Send back is secondary (STORY-78 AC2) - packages/client/test/components/merge-story.test.tsx::AC1: Merge on a Verified story > is primary on its own in the row, pane and session (STORY-78 AC2) - packages/client/test/components/merge-story.test.tsx::AC1: Merge on a Verified story > is secondary beside Accept, which stays the one primary (STORY-78 AC2) - packages/client/test/components/draft-review.test.tsx::where Approve and Reject are offered > Approve is the one primary; Reject asks first, and its Delete is danger (STORY-78 AC2) - packages/client/test/components/send-back.test.tsx::AC1: Send back… asks for a reason and can't be sent without one > Send is the form's one primary, beside a secondary Cancel (STORY-78 AC2) - packages/client/test/components/abandon-story.test.tsx::STORY-78 AC2: Abandon and Discard card are danger > Abandon and Discard card are danger, behind the same question as before - packages/client/test/components/standard-composer.test.tsx::AC2: Send is a round icon button with a name; Stop takes its place while the agent works > is an icon with a name and a tooltip, and no text - packages/client/test/one-set-of-controls.test.ts::one primary per group (AC2) > every source that draws a primary marks the action group it sits in - apps/desktop/test/primary-contrast.test.ts::a primary button's colours > the fill meets 3:1 on the window, sidebar, rows and dialogs in the %s theme - apps/desktop/e2e/one-set-of-controls.spec.ts::STORY-78: Work, the card, chat, Settings and Inbox use one set of buttons, fields and menus
- [x] No native select remains; every choice list uses Featra's own dropdown, which works by keyboard - packages/client/test/one-set-of-controls.test.ts::no native select (AC3) > no source draws a <select> or an <option> - packages/client/test/one-set-of-controls.test.ts::no native select (AC3) > no stylesheet styles one - packages/client/test/components/controls/Dropdown.test.tsx::Dropdown > from the keyboard: arrows open and move, Home and End jump, Enter chooses and focus returns - packages/client/test/components/controls/Dropdown.test.tsx::Dropdown: groups, typing, a form's field and off (STORY-78 AC3) > puts choices under their headings, each heading naming its group - packages/client/test/components/controls/Dropdown.test.tsx::Dropdown: groups, typing, a form's field and off (STORY-78 AC3) > moves to the next choice that starts with a typed letter, round to the start - packages/client/test/components/controls/Dropdown.test.tsx::Dropdown: groups, typing, a form's field and off (STORY-78 AC3) > as a form's field, is named by its label and then the choice, and shows only the choice - packages/client/test/components/file-bug.test.tsx::AC1, AC3: New bug in Work > proposes a place again when the suspected cause changes, and files where the user confirmed - apps/desktop/e2e/one-set-of-controls.spec.ts::STORY-78: Work, the card, chat, Settings and Inbox use one set of buttons, fields and menus
- [x] Text fields, text areas and dropdowns share one style for rest, hover, focus, disabled and error - packages/client/test/one-set-of-controls.test.ts::one field style (AC4) > a text field and a dropdown share one %s rule in fields.css - packages/client/test/one-set-of-controls.test.ts::one field style (AC4) > a text area is a text field: it takes the same rules - packages/client/test/one-set-of-controls.test.ts::one field style (AC4) > no other stylesheet frames a field its own way - packages/client/test/one-set-of-controls.test.ts::one field style (AC4) > every text input and text area in the app is a text field, but the composer's
- [x] Icon-only buttons have a tooltip and an accessible name; buttons with a shortcut show it in the tooltip - packages/client/test/components/controls/Button.test.tsx::Button: names and tooltips (AC5) > an icon button is named by its label, which is its tooltip, and shows no text - packages/client/test/components/controls/Button.test.tsx::Button: names and tooltips (AC5) > shows its shortcut after its tooltip, and names the keys for assistive tech - packages/client/test/components/controls/Button.test.tsx::Button: names and tooltips (AC5) > a text button with a shortcut and no tooltip shows the keys alone; its label names it - packages/client/test/components/controls/Button.test.tsx::Button: names and tooltips (AC5) > puts the tooltip together from tip, label and shortcut - packages/client/test/shortcuts.test.ts::a button's shortcut (STORY-78 AC5) > names the keys as aria-keyshortcuts does, from the PC label and from the Mac one - packages/client/test/shortcuts.test.ts::a button's shortcut (STORY-78 AC5) > is the menu's label and its keys on each platform, and none where there is none - apps/desktop/e2e/one-set-of-controls.spec.ts::STORY-78: Work, the card, chat, Settings and Inbox use one set of buttons, fields and menus

## Tasks

- [x] One Button (variants, sizes, pane size, label as name and tooltip, shortcut in the tooltip); every action button moved to it, the old faces removed
- [x] One primary per action group (`data-actions`); Accept, Merge, Approve, Send primary; Abandon, Discard card and Delete danger; Merge secondary beside Accept
- [x] Every native select moved to the Dropdown (Place it, Suspected cause, Send to, Device), with groups, typeahead and a form's field mode
- [x] One field style in fields.css; toolbar fields `.text-field.sm`; inline text, Send back's reason, the annotation comment and New role as text fields
- [x] Primary fill 3:1 in both themes (carried over from the STORY-82 review)
- [x] Unit tests, the source and stylesheet scan, and the e2e journey with feat21-controls shots in light and dark; spec-changed tests updated
- [x] ADR 0053 and decisions.md

## Notes

From the whole-app critique of 2026-11-29 (P1 3, P2 7).

- Built on STORY-77 (tokens, styles lint, focus ring) and STORY-82 (`[data-tip]` tooltip, `MenuButton`); no second menu or tooltip.
- Merge beside Accept is secondary, so Accept stays the group's one primary; Merge alone is primary. A developer call, put to the Dev Lead.
- Spec-changed tests (STORY-78 changes what they look at; no assertion weakened):
  - Choosing from a dropdown:
    - `file-bug.test`, `browser-pane.test`, `browser-pane-states.test`, `send-annotations.test`, `browser-steps` and `send-steps` choose from the Dropdown and read `data-value` (were a select's value).
    - So do `e2e/file-bug`, `e2e/browser-pane`, `e2e/annotate-pages` and `e2e/send-annotations`.
  - `file-bug.test` lists the card's buttons with the place's dropdown first.
  - `browser-annotate.test` expects Discard to be danger.
  - `review-screen.test` reads Back's `.button` rule; the `review-draft` margin checks went with that class.
  - `standard-composer.test` expects Send's `button icon composer-send tip-above tip-end` class and the primary variant.
  - `chat-draft.test` looks for Review draft by its name.
  - `e2e/work-layout`: the row's line of marks is at most 28 px (was 22), and New bug is 28 px beside the 24 px chips (was one 24 px height).
- Found by the first CI run of the journey, and fixed:
  - Settings' Save (Checks and Proof) was a primary in no action group. Every primary now sits in a marked group (Save, project setup, roles, New role, Send to), and the source scan fails on a primary drawn with no group.
  - The Browser pane's agent bar grew from 36 to 37 px when Hand back showed: its 28 px Button plus the bar's padding. The bar keeps its 36 px height with no padding above or below.
  - A story's line of session, actions and PR wrapped at 1280 px with the card pane open, about 1 px over. A small Button's padding is 8 px a side (was 10), which gives that line room.
  - The dark contrast check on macOS sampled a title bar icon at 2.31:1, part-way through a colour transition: the Button faded its colours, which the title bar's buttons never did before. A Button now changes its colours at once, and the source scan fails on a transition in button.css.
- Screenshots: the `feat21-controls-*` shots (work, new-bug, chat, settings and inbox, each light and dark), plus the retaken ux-screens shots of the specs above, in the ux-screens artifacts.