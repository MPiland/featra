---
id: BUG-155
type: bug
title: "Quitting can cut off the commit that records an Accept"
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
created: 2027-01-01T01:27:01Z
history:
  - at: 2027-01-01T01:27:01Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** Since BUG-153, quitting Featra waits for what a merge does on this computer. Two commits that Featra makes
on a feature's branch after a click don't go through that wait:

- The one that records your Accept of the feature.
- The one that brings reverted work back, when you click Create PR on a feature that main reverted.

If you quit while git makes one of them, git could be cut off and leave its `index.lock` in the feature's folder. Git then
refuses to change that folder until the file is removed, and the Accept or the work brought back may not be recorded.

This comes from reading the code. It isn't reproduced.

## Acceptance criteria

- [ ] Quitting while your Accept is being committed to the feature's branch waits until git is done: the Accept is recorded and no `index.lock` stays
- [ ] Quitting while Create PR brings reverted work back waits until git is done: the branch has the work and no `index.lock` stays
- [ ] Neither commit begins once Featra is closing, and the feature's branch and folder stay as they were
- [ ] Quitting still doesn't wait for GitHub's answer
- [ ] For each of the two commits, a regression test fails before the fix

## Tasks

## Notes

- Found while fixing BUG-153.
- Where: `feature-accept.ts` (the Accept, in the card lane) and `bringBack` in `feature-rejoin.ts`. Neither uses
  `createLocally` from `merge-settle.ts`, which closing waits for. What asks GitHub has to stay outside that wait.
- `close-settle.test.ts` has the setup for it: a git that waits with its index locked while Featra closes.
