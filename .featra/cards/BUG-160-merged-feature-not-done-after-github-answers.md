---
id: BUG-160
type: bug
title: "A merged feature isn't Done after GitHub answers again"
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
created: 2027-01-02T01:09:02Z
history:
  - at: 2027-01-02T01:09:02Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

Seen once, in the Gate job on GitHub (Ubuntu). GitHub merged the feature's PR and then stopped answering. Once it answered
again, the next look at GitHub should have made the feature Done, but it was still in progress:

```text
feature-work-in-main.test.ts:86
AssertionError: expected 'active' to be 'done'
```

The cause isn't known. Either the test checks before Featra has finished, or Featra can miss the merge at that look, and the
user would then wait for a later one.

## Acceptance criteria

- [ ] The cause is named here, with how it was proven
- [ ] If Featra can miss the merge, it no longer does, and a regression test fails before the fix
- [ ] If only the test is at fault, it waits for what it checks, and no check in it is weaker

## Tasks

## Notes

- The test: "Approve, when GitHub took the merge but then answers nothing > commits nothing to the branch, and is Done with
  the Accept once GitHub answers".
- Seen in run 53225101618, on the commit that recorded STORY-26's Accept. That commit changed only the story's card, and the
  same test passed on the commit before it. STORY-26 doesn't change the merge code or this test.
