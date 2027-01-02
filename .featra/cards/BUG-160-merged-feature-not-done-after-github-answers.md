---
id: BUG-160
type: bug
title: A merged feature isn't Done after GitHub answers again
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
created: 2027-01-02T01:09:02Z
history:
  - at: 2027-01-02T01:09:02Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2027-01-02T10:44:39Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2027-01-02T10:44:39Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

Seen once, in the Gate job on GitHub (Ubuntu). GitHub merged the feature's PR and then stopped answering. Once it answered
again, the next look at GitHub should have made the feature Done, but it was still in progress:

```text
feature-work-in-main.test.ts:86
AssertionError: expected 'active' to be 'done'
```

The cause is in the test, and looking for it showed the same delay in Featra:

- **The test.** When Approve fails, Featra starts a look at GitHub in the background. The next look is timed only when that
  one ends. On a slow machine it was still running when the test moved the clock on, so no look was due and nothing
  happened. Holding that look back until after the clock moved gives the same failure every time.
- **Featra, twice.** GitHub can fail at the first question of a look and tell of the merge at a later one. Or it tells of the
  merge, but main can't be fetched. In both, Featra waited a whole interval for the next look, as if nothing had gone wrong. The
  merge was never lost, but the user waited minutes for Done. Both were forced in a test. Featra now looks again after
  15 seconds, as it does when GitHub can't be read at all.

## Acceptance criteria

- [x] The cause is named here, with how it was proven (test: packages/server/test/feature-github-back.test.ts::looks again soon when GitHub didn't tell of the merge at first, and did later in the same look)
- [x] If Featra can miss the merge, it no longer does, and a regression test fails before the fix (test: packages/server/test/feature-github-back.test.ts::looks again soon when GitHub told of the merge, but main couldn't be fetched from it)
- [x] If only the test is at fault, it waits for what it checks, and no check in it is weaker (test: packages/server/test/feature-work-in-main.test.ts::Approve, when GitHub took the merge but then answers nothing > commits nothing to the branch, and is Done with the Accept once GitHub answers)

## Tasks

## Notes

- The test: "Approve, when GitHub took the merge but then answers nothing > commits nothing to the branch, and is Done with
  the Accept once GitHub answers".
- Seen in run 53225101618, on the commit that recorded STORY-26's Accept. That commit changed only the story's card, and the
  same test passed on the commit before it. STORY-26 doesn't change the merge code or this test.
