# 0052 — The standard composer: one box, a row of menus, labelled choices

Date: 2026-11-30 · Status: proposed

## Context

STORY-82 lays the composer out the common way: one framed box with Send inside it, and small session controls
underneath. FEAT-22 adds a + and a mic to the box later, and STORY-78 restyles the app's other pickers. Featra stays
provider-neutral (ADR 0006): the choices are the provider's, and a turn runs with the provider's own names.

## Decision

- **Box.** One framed box (`--field-line`, ADR 0051) holds the text and a foot. The foot has an empty
  `data-slot="start"` for the + and a `data-slot="end"` holding Send, a round icon button; Stop takes Send's place,
  keyed as its own button, while a turn runs. The mic goes before Send. After a send, focus stays in the text.
- **Focus ring.** The box draws the text's ring (`:has(textarea:focus-visible)`). The text names its frame,
  `data-focus-frame=".composer-box"`; any other control reads its own ring, so FEAT-22's buttons need no marker.
- **Text.** It grows with what is typed (`field-sizing: content`), up to 40% of the window, then scrolls.
- **Row.** One line under the box, in the same reading column: the model menu, Mode, Role and the context meter.
- **Menus.** These are `MenuButton` menus with radio items. `MenuNode` gains a `group` kind, a labelled section
  (`role="group"`) whose items belong to the menu's keyboard order. The model menu lists models, then effort levels in
  their own group, and one pick changes one setting. A menu of choices opens on the checked item; Up on its button opens
  it on the last. The row's menus open upward. STORY-78 can adopt the same menu.
- **Labels.** Each choice has a `value` (the provider's name, what a change sends) and a `label` (what the UI shows,
  in sentence case: "Opus", "High", "Ask", "Accept edits"). The provider's adapter owns both; a value it has no label
  for, like a role's own model, shows as it is. The header uses the same labels.
- **Tooltips.** One `data-tip` rule (tooltip.css), on hover and keyboard focus, below by default, with `.tip-above`
  and `.tip-end` variants, and none over an open menu.

## Consequences

- A provider adapter must label its choices; the client never turns a value into a label of its own.
- The hand resize handle is gone: the text sizes itself.
- The model and effort show as one button ("Opus · High"); the header repeats them until STORY-81.
