---
id: BUG-133
type: bug
title: A story merged on GitHub without passing checks can never be finished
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
created: 2026-12-29T15:51:29Z
history:
  - at: 2026-12-29T15:51:29Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-30T01:58:33Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-30T01:58:33Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** An accepted story whose PR was merged on GitHub stays in Acceptance, and its feature can't finish,
when its checks failed or can't run any more. It happens in two ways:

- **Checks run on this computer:** the story was accepted and its PR merged before the local checks passed. Its folder is
  removed with the merge, so they have nowhere to run.
- **Checks run in CI:** the PR was merged though a check failed, or none ran.

## Acceptance criteria

- [x] The card of a story that is accepted and merged, but not Verified because its checks failed or can't run any more, says why it isn't Verified and offers Mark done anyway, with checks in CI and on this computer
- [x] After one confirmation by the user, the story becomes Done and its feature can finish
- [x] Only the user can do it: no agent, and never Featra by itself
- [x] The story keeps showing Not verified, and its history says who decided it and why it wasn't Verified
- [x] It isn't offered while the checks still run or while GitHub just hasn't been read: such a story becomes Done by itself once CI has passed
- [x] When CI passes for the merged commit later, the story becomes Verified as usual
- [x] A regression test fails before the fix, and a journey test goes through the whole flow

## Tasks

## Notes

- **Steps, local checks:** set checks to run on this computer. Accept a story before its checks have passed, then merge
  its PR on GitHub. The story is merged and accepted, and stays in Acceptance, also after a restart.
- **Ways on today, after a failed check in CI:** re-run the check on GitHub; once it passes, the story becomes Done by
  itself. Or check out the feature's branch and set the story to Cancelled, which is misleading, as its work stays in the
  feature. Abandon isn't possible, as the story is merged.
- Found while fixing BUG-131, and older than it.
- **Built:** the rules are in `done-anyway.ts`, the write in `mark-done.ts`; ADR 0076 says when it is offered. With checks
  on this computer, a story whose folder is still there and whose last run didn't fail offers Run checks instead.
- **Refused while the story's folder alone has the Accept** (BUG-136): the mark would be lost with the folder. The message
  says what to do.
- **Proof:** `mark-done-anyway.test.ts`, `mark-done-local.test.ts`, `mark-done-race.test.ts` and `mark-done-refused.test.ts`
  (server), `ws-mark-done.test.ts` and `ws-mark-done-main.test.ts` (the journey over the socket, the second up to main), `mark-done-anyway.test.tsx` (the card) and `mark-done-anyway.spec.ts` (the app, in CI).
