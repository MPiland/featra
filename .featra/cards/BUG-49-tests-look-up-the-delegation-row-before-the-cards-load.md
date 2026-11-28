---
id: BUG-49
type: bug
title: Tests look up the Delegation row before the cards load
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
created: 2026-11-28T19:02:01Z
history:
  - at: 2026-11-28T19:02:01Z
    field: status
    from: null
    to: New
    by: session:story-76
---

## Description

The Work list region shows while the project's cards load ("Loading…"), and a feature's row (such as "Delegation")
comes with the cards. About 15 client test files wait for the region with `findByRole`, then look up the feature's
button with `getByRole`, which doesn't wait. Under load the lookup can run before the cards land and fail with
"Unable to find an accessible element with the role "button" and name "Delegation"".

STORY-76's Gate failed this way once (run 46174728281, `send-annotations.test.tsx`), fixed there by waiting on the row.
BUG-8 is the same race in `work-list.test.tsx`. Files that still do it include `accept-story`, `abandon-story`,
`hold-story`, `merge-story`, `not-merged`, `start-story`, `stop-resume-story`, `file-bug`, `feature-progress` and
`progress-fixtures.tsx` (`startStory`). `browser-steps.tsx` (`cardFromWork`) shows the fix.

## Acceptance criteria

- [ ] Every test that looks up a feature's row after the Work list region waits on the row itself, with its assertions
      unchanged

## Tasks

- [ ] Break down when picked up

## Notes

Found by STORY-76's developer; not fixed there.
