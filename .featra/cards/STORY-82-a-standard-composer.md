---
id: STORY-82
type: story
title: A standard composer
status: In Review
parent: FEAT-21
order: 2
origin: added
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-82-standard-composer
pr: https://github.com/MPiland/featra/pull/104
created: 2026-11-30T00:00:00Z
history:
  - at: 2026-11-30T00:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-11-30T20:32:42Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-11-30T21:09:07Z
    field: status
    from: In Progress
    to: In Review
    by: developer
---

## Description

As a builder, I write to an agent in a composer laid out the way other ADEs lay theirs out: one framed box I type in, with Send inside it, and small session controls underneath.

## Acceptance criteria

- [x] The composer is one framed box. The text area fills it, and the Send button sits inside the box at its bottom right
  - packages/client/test/components/standard-composer.test.tsx::AC1: the composer is one framed box, with Send inside at its bottom right > holds the text first, then a foot whose right end is Send
  - packages/client/test/styles-geometry.test.ts::the standard composer > frames the box, not the text, and rings the box while the text has focus
  - packages/client/test/styles-geometry.test.ts::the standard composer > puts the foot's slots at its two ends, and makes Send a circle
  - apps/desktop/test/field-contrast.test.ts::the composer's frame > is the --field-line token
  - apps/desktop/e2e/standard-composer.spec.ts::the composer is one box with Send inside, Stop in its place while the agent works, and one small row of controls under it
- [x] Send is a round icon button with an accessible name. While the agent works it becomes Stop, in the same place
  - packages/client/test/components/standard-composer.test.tsx::AC2: Send is a round icon button with a name; Stop takes its place while the agent works > is an icon with a name and a tooltip, and no text
  - packages/client/test/components/standard-composer.test.tsx::AC2: Send is a round icon button with a name; Stop takes its place while the agent works > becomes Stop in the same place while a turn runs, and Send again once it ends
  - packages/client/test/styles-geometry.test.ts::the standard composer > puts the foot's slots at its two ends, and makes Send a circle
  - apps/desktop/e2e/standard-composer.spec.ts::the composer is one box with Send inside, Stop in its place while the agent works, and one small row of controls under it
- [x] Enter sends and Shift+Enter starts a new line. Send is disabled while the box is empty
  - packages/client/test/components/standard-composer.test.tsx::AC3: Enter sends, Shift+Enter adds a line, and Send is off while the box is empty > turns Send on once there is text, and off again when it's cleared
  - packages/client/test/components/chat.test.tsx::AC2: the composer, the streamed reply and Stop > sends on Enter, adds a line on Shift+Enter, and clears once sent
  - packages/client/test/components/chat.test.tsx::AC2: the composer, the streamed reply and Stop > doesn't send a blank message
  - apps/desktop/e2e/standard-composer.spec.ts::the composer is one box with Send inside, Stop in its place while the agent works, and one small row of controls under it
- [x] The box keeps a left slot for + and a right slot for the mic, next to Send, so FEAT-22 adds them without moving anything. No dead buttons show until then
  - packages/client/test/components/standard-composer.test.tsx::AC4: the box keeps a slot for + and one for the mic, with no dead buttons > has an empty slot at the foot's left, and only Send at its right
  - packages/client/test/styles-geometry.test.ts::the standard composer > puts the foot's slots at its two ends, and makes Send a circle
  - apps/desktop/e2e/standard-composer.spec.ts::the composer is one box with Send inside, Stop in its place while the agent works, and one small row of controls under it
- [x] Below the box, one small row holds the session controls: one model menu, Mode, Role and the context meter
  - packages/client/test/components/standard-composer.test.tsx::AC5: one small row under the box holds the model menu, Mode, Role and the context meter > lists them in that order, after the box, with no Effort control of its own
  - packages/client/test/composer-menus.test.ts::the row's menus > come in order: the model menu, Mode, then Role
  - apps/desktop/e2e/standard-composer.spec.ts::the composer is one box with Send inside, Stop in its place while the agent works, and one small row of controls under it
- [x] The model menu shows the model and reasoning level together, like "Opus · High". It lists the models first, then the reasoning levels in their own section; one pick changes one value
  - packages/client/test/components/standard-composer.test.tsx::AC6: the model menu shows the model and effort together, and lists models, then effort levels > shows both on its button, with a tooltip
  - packages/client/test/components/standard-composer.test.tsx::AC6: the model menu shows the model and effort together, and lists models, then effort levels > lists the provider's models, then its effort levels in their own section, the chosen ones checked
  - packages/client/test/components/standard-composer.test.tsx::AC6: the model menu shows the model and effort together, and lists models, then effort levels > changes only the model on a model pick, and only the effort on an effort pick
  - packages/client/test/components/standard-composer.test.tsx::AC6: the model menu shows the model and effort together, and lists models, then effort levels > moves through both sections with the arrow keys, and Escape closes it back to its button
  - packages/client/test/composer-menus.test.ts::the row's menus > put the models, then the effort levels in their own section, in one menu named for both
  - packages/client/test/composer-menus.test.ts::the row's menus > change one value per pick
  - packages/client/test/composer-menus.test.ts::the row's menus > keep a value the provider didn't list, first and checked
  - packages/client/test/composer-menus.test.ts::the row's menus > hold only the effort levels when the provider has no models, named for effort
  - packages/client/test/composer-menus.test.ts::the row's menus > hold only the models when the provider has no effort levels
  - packages/client/test/composer-menus.test.ts::the row's menus > leave out the model menu and Mode when the provider has none of them
  - packages/client/test/styles-geometry.test.ts::the standard composer > opens the row's menus upward, over their buttons
  - apps/desktop/e2e/standard-composer.spec.ts::the composer is one box with Send inside, Stop in its place while the agent works, and one small row of controls under it
- [x] Role and Mode are small menus in that row, with the same behaviour as today (Role only changes where it can today)
  - packages/client/test/components/standard-composer.test.tsx::AC7: Role and Mode are small menus in the row, as before > picks a mode and a role from their menus, each a change of its own
  - packages/client/test/composer-menus.test.ts::the row's menus > offer Role only when the chat's agent has another role to change to
  - packages/client/test/composer-menus.test.ts::the row's menus > mark a full-access mode in its name, on the menu and the button
  - packages/client/test/components/chat-composer.test.tsx::AC1: role, model, effort and mode change from the composer > sends a change to the server, shows the setting it answers, and the header follows
  - packages/client/test/components/chat-composer.test.tsx::AC1: role, model, effort and mode change from the composer > changes the role to another of the same agent, and relabels the chat
  - packages/client/test/components/chat-composer.test.tsx::AC1: role, model, effort and mode change from the composer > marks a full-access mode in the picker, and the composer warns once the chat is in it
  - packages/client/test/components/chat-composer.test.tsx::AC1: role, model, effort and mode change from the composer > says why a change wasn't taken, and keeps the setting as it was
  - apps/desktop/e2e/composer.spec.ts::a chat's role, model, effort and mode change from the composer for the next turn, and the meter follows each turn
- [x] The controls row and the box share the chat's reading column, and nothing in the row wraps at 1280px
  - packages/client/test/styles-geometry.test.ts::the standard composer > stacks the box and the row in the composer's column, and keeps the row on one line
  - apps/desktop/e2e/standard-composer.spec.ts::the composer is one box with Send inside, Stop in its place while the agent works, and one small row of controls under it

## Tasks

- [x] One framed box with the text and a foot: an empty start slot, and an end slot with Send or Stop (round icon buttons, named, with tooltips)
- [x] The ring drawn round the box while the text has focus (`data-focus-frame`); the text grows with what is typed
- [x] `MenuNode` group kind (a labelled section), kept in keyboard order by `MenuButton`
- [x] One model menu (models, then effort levels), and Mode and Role as menus, in one row under the box with the context meter
- [x] Unit, layout and e2e tests; spec-changed tests updated
- [x] ADR 0051, CONTEXT.md and decisions.md

## Notes

- Added 2026-11-30 at the user's request: "model picker, mode, and role should be small below chat box similar to Codex and Claude. +, enter/stop button, and mic go inside the chat box with + on left."
- Featra's own styling; the layout is the common pattern, not a copy of any one product's look.
- Built after STORY-77 (tokens, reading column, composer frame). The + and mic come in FEAT-22.
- Spec-changed tests (STORY-82 changes what they check, no assertion weakened): `chat-composer.test.tsx` and `e2e/composer.spec.ts` pick from menus (`menuitemradio`, was `option`) and pick effort from the model menu, reading model and effort from one button; `field-contrast.test.ts` reads the 3:1 frame from `.composer-box` (was the textarea) and checks the text has none; `e2e/readable-chat.spec.ts` measures the box's border for 3:1, and the accent ring check reads the box through `data-focus-frame`; `styles-lint.ts` gains an `OUTLINE_OFF` entry for `.composer-box textarea:focus-visible` (the box draws the ring); `project-menu.test.ts` handles the new `group` node kind (types only).
- The section is named Effort, as elsewhere in the app, rather than "reasoning"; the button reads "sonnet · high" in the provider's own names.
- Screenshots: `feat21-composer` and `feat21-composer-working` in the ux-screens artifacts.
