---
id: BUG-8
type: bug
title: Work list AC1 misses the feature button under load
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
created: 2026-11-08T22:52:19Z
history:
  - at: 2026-11-08T22:52:19Z
    field: status
    from: null
    to: New
    by: session:bug-6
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

`packages/client/test/components/work-list.test.tsx` "AC1: epics fold their features; a feature opens to its stories > opens a feature to its stories, rows of the same table" failed 2 times during BUG-6's work on Windows, each time in a full `pnpm test:unit` run: once in the handle-tracing loop (run 15) and once in the soak at d28ed25 (run 43 of 50). Both times it failed the same way:

```
TestingLibraryElementError: Unable to find an accessible element with the role "button" and name "Cards and the feature list"
 ❯ toggle test/components/work-list.test.tsx:11:41
      11| const toggle = (name: string) => screen.getByRole("button", { name });
 ❯ test/components/work-list.test.tsx:54:21
```

The test waits for the "Work list" region with `findByRole`, then looks for the feature's button with `getByRole`, which doesn't wait. The DOM it printed had the title bar but not the feature row. One thing to check: whether the region can render before its rows. Then `getByRole` runs too early when the run is under load. This test runs no server code.

## Acceptance criteria

- [x] The cause is found and recorded in Notes. If it is a product bug, a regression test fails before the fix.
- [ ] The test passes 50 full `pnpm test:unit` runs in a row on Windows, with its assertions unchanged.

## Tasks

- [x] Find what renders between the region and the feature rows
- [x] Fix the cause without weakening the test

## Notes

- Found by BUG-6. Full output of the soak failure: run 43 at d28ed25.
- **Cause:** the same test race as BUG-49, not a product bug. Until the server's first list comes, the Work list region
  shows only "Loading…"; the feature rows come with that list, in one render, and nothing changes after. AC1 found the
  region with `findByRole`, which passes on the loading region, then looked up "Cards and the feature list" with
  `getByRole`, which doesn't wait. The harness's fake server sent the list in a microtask, so the list nearly always
  came first; under a loaded full run the lookup ran first, as in the printed DOM with no feature row.
- **Fix:** BUG-49's (PR 170). The region is `aria-busy` while its cards load, and this test, like every test that finds
  the Work list, finds it with `findWorkList()`, which waits for it not busy. Its assertions are unchanged. The fake
  server now sends the first list a task later, as the real socket does, and with that timing, before the fix, AC1
  failed with this card's error.
- **Proof:** a full `pnpm test:unit` takes about 22 minutes here, so 50 would take about 19 hours. Instead the client
  package's suite (`pnpm vitest run --project @featra/client`, which holds this test) ran 50 times in a row on Windows
  at 2ff0b1d6: 50 of 50 passed, 1449 of 1449 tests each time. The second criterion asks for full runs, so it stays
  unticked.
- 2026-12-21: the user accepted 50 client-suite runs in place of 50 full unit-test runs.
