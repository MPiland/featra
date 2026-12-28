---
id: BUG-122
type: bug
title: A feature can become Done without work that lands while Featra settles it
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
created: 2026-12-28T12:00:00Z
history:
  - at: 2026-12-28T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-28T22:09:43Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-28T22:09:43Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** Featra first checks that main has a feature's work and then settles the feature. If a commit or a late
story lands on the feature's branch between the two, the feature becomes Done without that work in main. Nothing is lost:
the branch stays, the late commit isn't recorded as merged, and the facts say that the PR merged without the latest commits.

## Acceptance criteria

- [x] A feature whose branch moved after its work was judged isn't marked Done from that judgement
- [x] A different reason why a merged feature isn't Done yet is said again, and a test fails when only the first is said
- [x] "Merged" and "behind main" messages are remembered separately, and a test fails when they aren't
- [x] `settleNow` passes on that a folder is missing, and a test fails when it doesn't
- [x] For a local file in the way, the Dev Lead isn't told to merge again when Featra settles the feature by itself
- [x] The log gives the reason a feature waits once, not at every read
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found by the review of PR #197, which forced it in 7 variants. It was there before that review's last round.
- A likely fix: in `settleNow`, stop when `look.tip` is no longer the commit that was judged.

**Fixed** (`feature-settle-late.test.ts`): `settleNow` gets the look that was judged. It compares the branch's tip before it
makes the Done card, and once more right before the git command that moves main. A click is told that the PR merged without the latest commits;
otherwise the next read judges the feature again and says so.

Also found by the review of PR #200, and older than it: an accepted feature merged on GitHub became Done although a story
under it wasn't finished, whenever that story was added. It now waits for the story, and the Dev Lead is told so.

**Limits:**

- A commit that lands while git moves main itself, the one command after the last look, is still left out. Git has no way to
  move one branch only if another one is where it was, when main is checked out.
- A story another program adds after Featra's last read of the cards, while it makes the Done card, is still missed.
