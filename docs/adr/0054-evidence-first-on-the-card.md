# 0054 — Evidence first on the card: the ladder, criteria standing, gaps, one action bar and one tone map

Date: 2026-11-30 · Status: proposed

Amends ADR 0004 (how evidence is shown, not how it is recorded) and builds on ADR 0053 (one set of controls).

## Context

The whole-app critique of 2026-11-29 (P1 5, P1 6) found three problems with how a card shows its evidence:

- The ladder was a row of small marks under the properties.
- A criterion an agent ticked showed a tick, even beside a missing test.
- "In progress" used the warning colour, and purple meant both "in review" and "PR merged".

It also found the card's header weak: the title was body size, and the actions were spread over three rows.

## Decision

- **The ladder is worked out in work-format** (`evidence-ladder.ts`), from ADR 0004's evidence state.
  - Each step (Reported, Verified, Proven, Accepted) is held by its own mark only. The level is the highest held.
  - The ladder carries the proven count: criteria whose linked test passed, of all criteria.
  - `CardView.ladder` and `StoryRow.ladder` carry it. The client draws it and never works it out.
- **A criterion's standing** (`acStanding`) is one of:
  - proven: its linked test passed;
  - reported: ticked, with no passing test;
  - open.
    A tick alone is a claim, so it reads Reported in the attention tone. The card doesn't record who ticked, so every
    tick without a pass is Reported. The section counts proven criteria ("0 of 2 proven"), not ticks.
- **Gaps** (`evidenceGaps`) are said only for a story or bug in a review stage. Each step not held gets one sentence,
  and the action that supplies it, when there is one:
  - Verified: Run checks (local checks that haven't run or failed) or Create PR (none yet); otherwise why not.
  - Proven: names each criterion without a pass, by why; Run checks when a linked test can run here, else Send back
    while it waits on the user.
  - Accepted: Accept, while it waits on the user.
    Run checks comes once. Run checks and Create PR are buttons in the gap that call the same bridge calls as the
    Checks and PR sections. Accept and Send back point to the action bar and are not drawn twice.
- **The card's header**: the title at `--text-lg`, then the ladder as a stepper (`<ol aria-label="Evidence">`, the
  level `aria-current="step"`), then the gaps. A story's Work row leads its title with four pips. Its screen reader
  text lists the steps held; its tooltip gives the level and the proven count.
- **One action bar** (`CardStageActions`, `data-actions="card"`, `role="group"` "Actions"), in this order:
  1. the stage's main action: Accept, then Merge (secondary beside Accept, ADR 0053), a draft's review or a
     feature's Start;
  2. the secondary actions: the story's agent, Preview, Browser, a feature's Review;
  3. More (`MenuButton` with words): Hold as a check item and Abandon… as a danger item.
     Every action keeps its behaviour and confirmation. Abandon's question opens under the bar, and focus comes back to
     More. A story's design review stays a block of its own.
- **One tone map** (`status-tones.ts`): done, review, active, attention, failed, idle and cancelled, each with one
  token and one meaning (`TONE_COLOURS`, `TONE_MEANINGS`).
  - `tones.css` is the only place that sets a tone's colour (`.tone-X { --tone }`). Stage labels, PR state, checks,
    proof, standing and ladder steps all draw with it.
  - Active work has its own `--active` (teal), not `--warn`. Cancelled has `--cancel`.
  - A merged PR is done (green), not purple. Purple means in review only.
  - Dark `--tx3` is #8e8e94 (was #8a8a90), so idle text meets 4.5:1 on a row.
- **The PR beside the stage** (`prBesideStage`).
  - A story Featra merged shows a stale open PR as merged, on its card and its row.
  - A PR that went its own way keeps its state, and the card says why: merged outside Featra, closed without merging,
    closed after Featra merged, or still open on a cancelled story.

## Consequences

- `apps/desktop/test/tone-colours.test.ts` holds `tones.css` to `TONE_COLOURS`. It fails when:
  - two tones share a colour in either theme;
  - active is the warning colour;
  - a tone's text is under 4.5:1 on the window, sidebar or row;
  - another sheet sets `--tone` or keeps an old per-state colour.
- A new status colour is a tone in work-format's map and a rule in `tones.css`, never a colour in an area's sheet.
- Hold and Abandon on the card are menu items: tests and journeys open More first. The row keeps its Hold button.
- `MenuButton` takes `words` (a text Button trigger), and a menu item takes `danger`.
