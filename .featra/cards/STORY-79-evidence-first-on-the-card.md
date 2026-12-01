---
id: STORY-79
type: story
title: Evidence first on the card
status: Done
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
  - at: 2026-12-01T14:33:48Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-01T14:33:48Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As a builder, I open a card and see first how far its evidence goes (Reported, Verified, Proven, Accepted), with one clear set of actions and colours that never contradict each other.

## Acceptance criteria

- [x] The card pane header shows the title at the large type size and the evidence ladder as a stepper. The ladder also leads the story's Work row - packages/client/test/components/card-evidence.test.tsx::AC1: the ladder leads the card's header and the story's Work row > draws the title, then the ladder as a stepper, with no step current while none is reached - packages/client/test/components/card-evidence.test.tsx::AC1: the ladder leads the card's header and the story's Work row > marks the step an agent reported as current - packages/client/test/components/card-evidence.test.tsx::AC1: the ladder leads the card's header and the story's Work row > leads the story's Work row with its ladder, which says the steps held and the proven count on hover - apps/desktop/test/card-header-styles.test.ts::the card pane's header > draws the title at the large type size - apps/desktop/test/card-header-styles.test.ts::the card pane's header > sets the title's size with a rule that outranks the in-place text's font reset - apps/desktop/test/card-header-styles.test.ts::the card pane's header > draws a row's Reported pip square, so a claim isn't told by colour alone - apps/desktop/test/card-header-styles.test.ts::the card pane's header > draws the ladder as one row of steps joined by a line, the current one in bold - packages/work-format/test/evidence-ladder.test.ts::evidenceLadder > reaches every step up to the highest held: Verified without an agent's report still reaches Reported - packages/work-format/test/evidence-ladder.test.ts::evidenceLadder > reaches no step above the highest held - packages/client/test/components/work-list.test.tsx::AC2: features and stories share one column grid > names the columns for features and for stories, and fills each row in that order - apps/desktop/e2e/card-evidence.spec.ts::STORY-79: the ladder leads the card, a ticked criterion is Reported, a gap offers its action, More works by keyboard
- [x] A criterion an agent ticked without a passing linked test shows as Reported, not as done - packages/client/test/components/card-evidence.test.tsx::AC2: a criterion ticked without a passing linked test is Reported > shows Reported, not a tick, and counts only proven criteria - packages/client/test/components/card-evidence.test.tsx::AC2: a criterion ticked without a passing linked test is Reported > shows a criterion whose linked test passed as proven - packages/work-format/test/evidence-ladder.test.ts::buildCardView's ladder (STORY-79) > shows a criterion an agent ticked without a passing linked test as Reported, not proven - apps/desktop/e2e/card-evidence.spec.ts::STORY-79: the ladder leads the card, a ticked criterion is Reported, a gap offers its action, More works by keyboard
- [x] Where evidence is missing, the card says what's missing and offers the action that supplies it - packages/client/test/components/card-evidence.test.tsx::AC3: the card says what evidence is missing and offers the action that supplies it > offers Run checks for checks that haven't run, and runs them - packages/client/test/components/card-evidence.test.tsx::AC3: the card says what evidence is missing and offers the action that supplies it > offers Create PR when the story has none, and creates it - packages/client/test/components/card-evidence.test.tsx::AC3: the card says what evidence is missing and offers the action that supplies it > points a story waiting on the user to Accept and Send back in the bar, with no second button - packages/work-format/test/evidence-ladder.test.ts::Proven > names each criterion without a passing test, by why - packages/work-format/test/evidence-ladder.test.ts::buildCardView's ladder (STORY-79) > says what is missing while in review, and round-trips through the client's check - packages/work-format/test/evidence-ladder.test.ts::buildCardView's ladder (STORY-79) > points the Proven gap to Send back only where the card can send back - packages/work-format/test/evidence-ladder.test.ts::Proven > offers no Send back when the card can't send back, even while it waits on the user - packages/work-format/test/evidence-ladder.test.ts::Proven > says what a read-only card is missing, with no action, since it can't take one - packages/work-format/test/evidence-ladder.test.ts::Verified, with checks on this computer > ends the reason with one full stop, whether or not it had one - packages/work-format/test/evidence-ladder.test.ts::Verified, with checks in CI > says the PR's passing checks are being recorded, not that none passed, before Verified is written - packages/client/test/components/card-evidence-actions.test.tsx::one action in one place: a gap owns Run checks and Create PR while it offers them > leaves Re-run out of the checks section while the gap offers Run checks, and shows it with no gap - packages/client/test/components/card-evidence-actions.test.tsx::one action in one place: a gap owns Run checks and Create PR while it offers them > leaves Create PR out of the PR section while the gap offers it - packages/client/test/components/card-evidence-actions.test.tsx::one busy state: a run in flight can't be started again > disables the gap's Run checks while its run is in flight, so a second press sends nothing - packages/client/test/components/card-evidence-actions.test.tsx::one busy state: a run in flight can't be started again > shares Create PR's state with the PR section, which says the PR is opening while the gap's run is in flight - apps/desktop/e2e/card-evidence.spec.ts::STORY-79: the ladder leads the card, a ticked criterion is Reported, a gap offers its action, More works by keyboard
- [x] The card's actions sit in one bar: the stage's main action, then secondary ones, then a More menu - packages/client/test/components/card-evidence.test.tsx::AC4: the card's actions sit in one bar, ending in More > puts the stage's main action first and More last, with one primary - packages/client/test/components/card-evidence.test.tsx::AC4: the card's actions sit in one bar, ending in More > opens More by keyboard, asks before Abandon, and gives focus back to More - apps/desktop/test/card-header-styles.test.ts::the card pane's header > opens More's menu below it, on its right edge - apps/desktop/test/card-header-styles.test.ts::the card pane's header > gives the action bar no class of the pane's top bar - apps/desktop/test/card-header-styles.test.ts::the card pane's header > keeps the agent's line under the title to one line: the agent and model's name gives way first - packages/client/test/components/card-evidence-actions.test.tsx::the bar holds only actions: the agent and model are on a line under the title > shows the story's agent and model under the title, and not in the action bar - packages/client/test/components/hold-story.test.tsx::STORY-61 AC1: Hold is a toggle on a story in its Work row and its card pane > is disabled in the card pane while a turn is in flight, so a second press sends nothing - packages/client/test/components/hold-story.test.tsx::STORY-79 review: Held shows beside the stage in the card pane > shows Hold checked in More and a Held mark beside the stage while held, and no mark once let go - apps/desktop/e2e/card-evidence.spec.ts::STORY-79: the ladder leads the card, a ticked criterion is Reported, a gap offers its action, More works by keyboard
- [x] Each status tone means one thing across the app: active isn't the warning colour, and no colour is shared by two meanings. A test checks the tone map has no duplicates - packages/work-format/test/status-tones.test.ts::the tone map > has no duplicates: no colour token stands for two tones - packages/work-format/test/status-tones.test.ts::the tone map > doesn't draw active work in the warning colour - apps/desktop/test/tone-colours.test.ts::the tone map in the stylesheets > gives no two tones one colour in the %s theme - apps/desktop/test/tone-colours.test.ts::the tone map in the stylesheets > sets a tone's colour in tones.css only - apps/desktop/test/tone-colours.test.ts::the tone map in the stylesheets > names a status token in no other client stylesheet, but for its listed exceptions - apps/desktop/test/tone-colours.test.ts::the tone map in the stylesheets > draws each element tones.css lists under a tone with that tone, never a colour of its own - apps/desktop/test/tone-colours.test.ts::the tone map in the stylesheets > meets 4.5:1 for every tone on every row and pane surface in the %s theme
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
- Review of STORY-79 (all fixed on this branch):
  - Hold in More lost its busy guard: a check item can be disabled now, and Hold is while its turn is in flight (regression test in `hold-story.test`, failed first).
  - Every fixed status colour goes through the tone map: tones.css lists each element under its tone and the sheet draws it with `var(--tone)`. `tone-colours.test` scans every client stylesheet; the only direct status tokens left are error messages, form validation and destructive actions, each listed with its reason. The Review badge keeps `--warn` (STORY-8 ruling 9), now through the attention tone.
  - The ladder is cumulative: holding a step holds every step below it, so Verified without an agent's report still reads Reported. The row's screen-reader text and the button's description say the steps held and the proven count; the Reported pip is square, so a claim isn't told by colour alone.
  - One action, one place, one busy state: while a gap offers Run checks or Create PR, the checks or PR section leaves out its own button, and both share one action state. The Proven gap offers Send back only where the card can send back (Acceptance, no design review pending); a read-only card's gaps name no action. CI-mode Verified says the PR's passing checks are being recorded.
  - The title is the header's heading at `--text-lg`: `button.inline-text { font: inherit }` outranked `.card-title`, so it drew at body size. The ladder keeps to one line; a long check command wraps, so the pane never scrolls sideways (the e2e journey measures all three in both themes).
  - The agent and model moved out of the bar onto a line under the title; a feature's Start stays the bar's primary.
- Spec changes in the review (no assertion weakened):
  - `hold-story.test`: FEAT-8 kept the Held mark to the row while Hold was a button; with Hold in More, the card pane says Held beside the stage.
  - `evidence-ladder.test`: the ladder is cumulative (was each step by its own mark); the normalize case expects the cumulative ladder; Send back on the Proven gap needs `canSendBack`.
  - `work-list.test`: the row's Reported mark is the ladder's level now; the description is `rowHeld`.
  - `card-header-styles.test`: the agent's name is in `.card-head`, not the action bar.
  - `story-pr.test`: Create PR is the gap's while it offers it, so the tests press it there and read its refusal there.
  - `badge-contrast.test`: the badge draws `var(--tone)`, and tones.css gives it `--warn`.
- AC6 end to end: a PR merged on GitHub is settled by Featra (`story-prs` onMerged, STORY-12), so a story whose PR merged always ends merged and the stale open-PR case can't be reached through the real app. It is proven against the real view in `pr-stage.test` (a merged story's stale open PR reads merged, on the card and the row) and `card-evidence.test` (AC6). Retrying the settle from the merged-outside note is on the roadmap.
- Found in CI on the review fixes (run 46586484286):
  - `e2e/card-pane` at the app's minimum size: the one-line ladder was wider than the pane, so the card body scrolled 106px sideways. Each step now shrinks and its label gives way with an ellipsis; its icon and joining line don't. A stylesheet test in `card-header-styles.test` failed before the fix.
  - `e2e/local-checks` (spec change): the journey pressed the Checks section's Re-run, which the section leaves out while the gap offers Run checks. It now presses the gap's Run checks and checks the section offers no Re-run; it still proves the failing output, the passing rerun and Verified.
- Screenshots: `feat21-card-evidence-gaps`, `-more` and `-pr-merged`, each light and dark, in the ux-screens artifacts, plus the retaken shots of the journeys that show a card.
