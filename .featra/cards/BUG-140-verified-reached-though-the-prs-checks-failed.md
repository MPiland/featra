---
id: BUG-140
type: bug
title: A card shows Verified as reached right above "Not verified"
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2026-12-30T00:34:22Z
history:
  - at: 2026-12-30T00:34:22Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-30T14:28:27Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-30T14:28:27Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** When a story's tests prove every criterion but its PR's checks failed, its card shows a tick at
Verified, right above "Not verified: the PR's checks failed." Its row in Work shows the step as reached too. Once the
story is merged and accepted, Verified is empty. The same happens for every other reason the card gives for "Not
verified", such as checks that still run, and for bugs.

## Acceptance criteria

- [x] Verified is empty on a story or bug in review for as long as its card says "Not verified": its checks failed, run, haven't run or can't run, on GitHub or on this computer, weren't read from GitHub yet, or there is no PR
- [x] It is so on its card and in its Work row, before and after the merge
- [x] Once the checks have passed and that is recorded, Verified is reached and the sentence is gone
- [x] Proven, and Accepted once the user accepted it, keep their ticks
- [x] Where the card doesn't say "Not verified" (in progress, Done as usual), the steps are as before
- [x] A regression test per state fails before the fix

## Tasks

## Notes

- **Steps:** checks in CI, every criterion with a linked test that CI's report has as passed, and one other check that
  fails. Open the story's card while it is In Review.
- **Cause:** the steps are cumulative (ADR 0054): Proven reached every step below it.
- **Built:** one rule, `saysNotVerified` in `evidence-ladder.ts`, for the sentence and for the empty step, on the card and
  its row. It needs only the card.
- **Also covered:** in a project whose only active stage is the last one before Done, the card of a merged and accepted
  story that isn't Verified said nothing of it, so Mark done anyway (BUG-133) wasn't offered. It now says why.
- **Known limit:** in such a project (Todo, Doing, Done), a story in Doing with a PR, every criterion proven and failed PR
  checks still shows Verified as reached, without the sentence, until it is accepted and merged. Doing is also where the
  story is built, so this stays as it is.
- **Not changed:** merging, auto-merge, Accept and Done go by the story's evidence marks, not by the steps shown.
- **Proof:** `verified-in-review.test.ts` (work-format: every state on card and row; server: as the local API sends both,
  with real checks and PR reads), `story-pr.test.tsx` (what the card and row show) and `mark-done-anyway.spec.ts` (the
  app, in CI).
