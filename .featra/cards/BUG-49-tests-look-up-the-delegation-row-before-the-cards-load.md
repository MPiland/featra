---
id: BUG-49
type: bug
title: Tests look up the Delegation row before the cards load
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-49-delegation-row
pr: "170"
created: 2026-11-28T19:02:01Z
history:
  - at: 2026-11-28T19:02:01Z
    field: status
    from: null
    to: New
    by: session:story-76
  - at: 2026-12-22T01:34:27Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-22T01:34:27Z
    field: status
    from: New
    to: Done
    by: user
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

- [ ] Every test that looks up a feature's row after the Work list region waits on the row itself, with its assertions unchanged

## Tasks

- [x] Break down when picked up

## Notes

Found by STORY-76's developer; not fixed there.

- **Cause:** a test race, not a product bug. The Work list shows "Loading…" until the server's first list comes, and
  its rows come with that list in one render. About 50 client test files found the region with `findByRole`, which
  passes on the loading region, then looked up rows with `getByRole`, which doesn't wait. The fake server answered in a
  microtask, so the list nearly always came first; the real server answers over a socket, a task later.
- **Evidence:** CI run 46174728281 (`send-annotations.test.tsx`, "Delegation"); BUG-8 in `work-list.test.tsx`. A scan
  of the failed CI runs since found no other hit. With the fake answering a task later and the tests unchanged, 244
  tests in 36 files failed every run, each a lookup of the list's content before it came.
- **Fix:** the region is `aria-busy` while its cards load. Tests find it with the shared `findWorkList()`, which waits
  for it not busy, so every row it shows is there; all 50 files use it, assertions unchanged. The fake server answers
  the first list a task later, so a lookup that doesn't wait fails every run.
- **Proof:** `work-list-loading.test.tsx` fails both tests without `aria-busy` and passes with it. Every client test
  passes, three runs in a row, and in the PR's CI gate.
- **Left for BUG-85:** the other fakes still answer their first update in a microtask, and the card pane has no
  `aria-busy`.
- 2026-12-21: the user accepted waiting on the loaded state of the list in place of waiting on each row.
