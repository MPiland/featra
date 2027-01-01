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
  - The ladder is cumulative: the level is the highest step whose mark is set (Reported, Verified, Proven, Accepted),
    and every step up to it is held. A story Verified without an agent's report still reaches Reported: a step higher
    up says more than the one below, and a ladder with a gap would read as a contradiction. Verified and Proven are
    the exceptions, as the card itself says when they are missing.
  - Verified is the first exception (BUG-140, decided by the user on 2026-12-29): it is empty whenever the card says "Not
    verified" below the steps, though a higher step is held (`EvidenceLadder.unverified`). Proven keeps its tick when its
    tests did pass.
    - One rule, `saysNotVerified`, decides both the sentence and the empty step, so they can't disagree: a story or bug
      in review without the Verified mark, or a story marked done anyway (ADR 0076).
    - The reason doesn't matter: checks that failed, run, haven't run or weren't read yet, on GitHub or on this
      computer, or no PR. Nor does the merge.
    - It takes only the card, so the Work row follows it without knowing the PR or the checks.
    - Where the card says nothing of Verified (in progress, or Done as usual), the ladder is cumulative as above.
    - In a project whose only active stage is the last one before Done (Todo, Doing, Done), a story counts as in review
      only once it is accepted and merged; its card then says what it waits for (`verifiedFacts`).
    - A known limit there: until the merge, a story in Doing with every criterion proven and failed PR checks shows
      Verified as reached, without the sentence. Doing is also where a story is built, so it can't be told from one in
      progress.
  - Proven is the second (BUG-154, decided by the user on 2026-12-31): it is empty as long as a criterion has no passing
    test, though the user accepted the card. Accept is the user's word, not a test that passed.
    - One rule, `lacksProof`, decides the sentence "Not proven" and the empty step from the same count the card shows
      ("0 of 2 proven"), so the three can't disagree.
    - The count shows at every stage, so this holds at every stage too: before and after the merge, and once Done.
    - A criterion with no linked test counts as unproven, as the sentence says. A card without criteria has nothing
      unproven, and the card says nothing of it: once accepted, Proven stays reached there, cumulative as above.
    - Only what is shown changes: the marks, what makes a story Done and Mark done anyway don't follow it, and no card
      on disk is rewritten.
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
  - Verified with checks in CI: while the PR's checks have passed and Verified isn't written yet, it says they are
    being recorded, not that none passed.
  - Proven: names each criterion without a pass, by why; Run checks when a linked test can run here, else Send back
    where the card can send back (Acceptance, no design review pending, not merged: ADR 0076).
  - Accepted: Accept, while it waits on the user.
    Run checks comes once. A read-only card's gaps name no action. One action, one place, one busy state: while a gap
    offers Run checks or Create PR, the Checks or PR section leaves out its own button, and the gap and the section
    share one action state, so a second run can't start while one is in flight. Accept and Send back point to the
    action bar and are not drawn twice.
- **The card's header**: the title at `--text-lg` (its rule outranks the in-place text's `font: inherit` reset), a line
  with the story's agent and model, then the ladder as a stepper on one line (`<ol aria-label="Evidence">`, the
  level `aria-current="step"`), then the gaps. A story's Work row leads its title with four pips. Its screen reader
  text, which the row's open button names as its description, lists the steps held and the proven count; its tooltip
  gives the level and the proven count. The Reported pip is square, so a claim isn't told by colour alone. A held
  story says Held beside its stage in the card's header.
- **One action bar** (`CardStageActions`, `data-actions="card"`, `role="group"` "Actions"), in this order:
  1. the stage's main action: Accept, then Merge (secondary beside Accept, ADR 0053), a draft's review or a
     feature's Start;
  2. the secondary actions: a story's Start, Preview, Browser, a feature's Review (the agent and model are on the
     line under the title, not in the bar);
  3. More (`MenuButton` with words): Hold as a check item and Abandon… as a danger item.
     Hold is disabled while its turn is in flight. Every action keeps its behaviour and confirmation. Abandon's question opens under the bar, and focus comes back to
     More. A story's design review stays a block of its own.
- **One tone map** (`status-tones.ts`): done, review, active, attention, failed, idle and cancelled, each with one
  token and one meaning (`TONE_COLOURS`, `TONE_MEANINGS`).
  - `tones.css` is the only place that sets a tone's colour (`.tone-X { --tone }`). Stage labels, PR state, checks,
    proof, standing and ladder steps all draw with it.
  - An element whose status is fixed by what it is (a merged review row, a failed tool, a stale copy, the Review
    badge) is listed under its tone in `tones.css` and drawn with `var(--tone)`. No other sheet names a status token,
    but for an error message, a form's validation and a destructive action, which are listed with their reasons.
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
  - another sheet sets `--tone` or keeps an old per-state colour;
  - any client sheet names a status token outside its listed exceptions.
- A new status colour is a tone in work-format's map and a rule in `tones.css`, never a colour in an area's sheet.
- Hold and Abandon on the card are menu items: tests and journeys open More first. The row keeps its Hold button.
- `MenuButton` takes `words` (a text Button trigger), and a menu item takes `danger`.
