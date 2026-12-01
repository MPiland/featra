---
id: STORY-79
type: story
title: Evidence first on the card
status: In Review
parent: FEAT-21
order: 4
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-79-evidence-first
pr: https://github.com/MPiland/featra/pull/106
created: 2026-11-29T22:30:00Z
history:
  - at: 2026-11-29T22:30:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-01T02:58:26Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-01T04:52:59Z
    field: status
    from: In Progress
    to: In Review
    by: session:story-79
---

## Description

As a builder, I open a card and see first how far its evidence goes (Reported, Verified, Proven, Accepted), with one clear set of actions and colours that never contradict each other.

## Acceptance criteria

- [x] The card pane header shows the title at the large type size and the evidence ladder as a stepper. The ladder also leads the story's Work row - packages/client/test/components/card-evidence.test.tsx::AC1: the ladder leads the card's header and the story's Work row > draws the title, then the ladder as a stepper with the highest step held as current - packages/client/test/components/card-evidence.test.tsx::AC1: the ladder leads the card's header and the story's Work row > marks the step an agent reported as current - packages/client/test/components/card-evidence.test.tsx::AC1: the ladder leads the card's header and the story's Work row > leads the story's Work row with its ladder, which says the steps held and the proven count on hover - apps/desktop/test/card-header-styles.test.ts::the card pane's header > draws the title at the large type size - apps/desktop/test/card-header-styles.test.ts::the card pane's header > draws the ladder as one row of steps joined by a line, the current one in bold - packages/work-format/test/evidence-ladder.test.ts::evidenceLadder > holds each step by its own mark only: Verified without an agent's report leaves Reported unheld
- [x] A criterion an agent ticked without a passing linked test shows as Reported, not as done - packages/client/test/components/card-evidence.test.tsx::AC2: a criterion ticked without a passing linked test is Reported > shows Reported, not a tick, and counts only proven criteria - packages/client/test/components/card-evidence.test.tsx::AC2: a criterion ticked without a passing linked test is Reported > shows a criterion whose linked test passed as proven - packages/work-format/test/evidence-ladder.test.ts::buildCardView's ladder (STORY-79) > shows a criterion an agent ticked without a passing linked test as Reported, not proven
- [x] Where evidence is missing, the card says what's missing and offers the action that supplies it - packages/client/test/components/card-evidence.test.tsx::AC3: the card says what evidence is missing and offers the action that supplies it > offers Run checks for checks that haven't run, and runs them - packages/client/test/components/card-evidence.test.tsx::AC3: the card says what evidence is missing and offers the action that supplies it > offers Create PR when the story has none, and creates it - packages/client/test/components/card-evidence.test.tsx::AC3: the card says what evidence is missing and offers the action that supplies it > points a story waiting on the user to Accept and Send back in the bar, with no second button - packages/work-format/test/evidence-ladder.test.ts::Proven > names each criterion without a passing test, by why - packages/work-format/test/evidence-ladder.test.ts::buildCardView's ladder (STORY-79) > says what is missing while in review, and round-trips through the client's check
- [x] The card's actions sit in one bar: the stage's main action, then secondary ones, then a More menu - packages/client/test/components/card-evidence.test.tsx::AC4: the card's actions sit in one bar, ending in More > puts the stage's main action first and More last, with one primary - packages/client/test/components/card-evidence.test.tsx::AC4: the card's actions sit in one bar, ending in More > opens More by keyboard, asks before Abandon, and gives focus back to More - apps/desktop/test/card-header-styles.test.ts::the card pane's header > opens More's menu below it, on its right edge - apps/desktop/test/card-header-styles.test.ts::the card pane's header > gives the action bar no class of the pane's top bar - apps/desktop/test/card-header-styles.test.ts::the card pane's header > keeps the action bar to one line: the agent and model's name gives way first
- [x] Each status tone means one thing across the app: active isn't the warning colour, and no colour is shared by two meanings. A test checks the tone map has no duplicates - packages/work-format/test/status-tones.test.ts::the tone map > has no duplicates: no colour token stands for two tones - packages/work-format/test/status-tones.test.ts::the tone map > doesn't draw active work in the warning colour - apps/desktop/test/tone-colours.test.ts::the tone map in the stylesheets > gives no two tones one colour in the %s theme - apps/desktop/test/tone-colours.test.ts::the tone map in the stylesheets > sets a tone's colour in tones.css only - apps/desktop/test/tone-colours.test.ts::the tone map in the stylesheets > meets 4.5:1 for every tone on every row and pane surface in the %s theme
- [x] PR state and story stage never contradict each other on one card - packages/work-format/test/pr-stage.test.ts::a story's card never contradicts its PR (STORY-79) > shows a merged story's stale open PR as merged - packages/work-format/test/pr-stage.test.ts::a story's card never contradicts its PR (STORY-79) > shows a merged story's stale open PR as merged in its Work row too - packages/client/test/components/card-evidence.test.tsx::AC6: the PR never contradicts the story's stage > shows a PR read before the story merged as merged once it has - packages/client/test/components/card-evidence.test.tsx::AC6: the PR never contradicts the story's stage > says why when the PR was merged outside Featra and the story wasn't - apps/desktop/e2e/card-evidence.spec.ts::STORY-79 AC6: a PR merged on GitHub shows as merged beside a story Featra settled as merged, on its card and row

## Tasks

- [x] work-format: the ladder, each criterion's standing and the gaps (evidence-ladder.ts), the tone map (status-tones.ts) and the PR beside the stage (pr-stage.ts), on CardView and StoryRow
- [x] The card's header: title at --text-lg, the ladder stepper, the gaps with Run checks and Create PR; the row's ladder pips
- [x] A ticked criterion without a passing test reads Reported; the count is of proven criteria
- [x] One action bar with a More menu (Hold, Abandon…); MenuButton words, danger menu items
- [x] tones.css as the only status colours; --active and --cancel; dark --tx3 for AA
- [x] Unit tests, stylesheet tests and the e2e journey with feat21-card-evidence shots in light and dark; spec-changed tests updated
- [x] ADR 0054, decisions.md and CONTEXT.md

## Notes

From the whole-app critique of 2026-11-29 (P1 5, P1 6). The ladder is Featra's own idea, so it leads the card.

- Spec-changed tests (STORY-79 changes what they look at; no assertion weakened):
  - `proof-run.test` and the server's `review-watch.test` expect each criterion's view to carry its `standing`.
  - `card-pane.test`: the count is "0 of 2 proven" (was "1 of 2 done"): AC 1 is ticked with no passing test, so it is Reported.
  - `work-list.test`: the story's title cell begins with the ladder's screen-reader text.
  - `hold-story.test`, `abandon-story.test`: the card's Hold and Abandon are in More; Hold's pressed is the item's checked; focus comes back to More.
  - `e2e/hold-story`, `e2e/abandon-story` open More first; `e2e/work-layout` measures `.ladder` (was `.ev`).
- Dark `--tx3` is #8e8e94 (was #8a8a90): idle text measured 4.40:1 on a row.
- Found while building: a criterion's line had the class `ac-reported`, the Reported word's own class, so the whole line would have taken its tone. It says its standing in `data-standing` now.
- Found in CI: the action bar wore the pane top bar's class `card-bar`, so it took that bar's padding, sticky place and spread-out controls, and More wrapped to a second line at 1280×800 (`e2e/work-layout`). It is `card-action-bar` now, and the agent's name gives way first so the bar keeps one line; a stylesheet test failed before the fix.
- The AC6 journey first expected the merged-outside note after a PR merged on GitHub. In the real app Featra settles that merge (STORY-12), so the story is merged and the journey now proves the PR and the stage agree as merged. The note itself, for a merge Featra couldn't settle, is proven in `card-evidence.test` and `pr-stage.test`.
- Screenshots: `feat21-card-evidence-gaps`, `-more` and `-pr-merged`, each light and dark, in the ux-screens artifacts, plus the retaken shots of the journeys that show a card.