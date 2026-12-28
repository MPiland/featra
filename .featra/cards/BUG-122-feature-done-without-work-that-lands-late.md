---
id: BUG-122
type: bug
title: "A feature can become Done without work that lands while Featra settles it"
status: New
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
---

## Description

**Low priority.** Featra first checks that main has a feature's work and then settles the feature. If a commit or a late
story lands on the feature's branch between the two, the feature becomes Done without that work in main. Nothing is lost:
the branch stays, the late commit isn't recorded as merged, and the facts say that the PR merged without the latest commits.

## Acceptance criteria

- [ ] A feature whose branch moved after its work was judged isn't marked Done from that judgement
- [ ] A different reason why a merged feature isn't Done yet is said again, and a test fails when only the first is said
- [ ] "Merged" and "behind main" messages are remembered separately, and a test fails when they aren't
- [ ] `settleNow` passes on that a folder is missing, and a test fails when it doesn't
- [ ] For a local file in the way, the Dev Lead isn't told to merge again when Featra settles the feature by itself
- [ ] The log gives the reason a feature waits once, not at every read
- [ ] A regression test fails before the fix

## Notes

- Found by the review of PR #197, which forced it in 7 variants. It was there before that review's last round.
- A likely fix: in `settleNow`, stop when `look.tip` is no longer the commit that was judged.
