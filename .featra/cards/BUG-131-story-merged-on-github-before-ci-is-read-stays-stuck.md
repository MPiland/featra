---
id: BUG-131
type: bug
title: A story whose PR was merged on GitHub before CI was read never becomes Done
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
created: 2026-12-29T07:25:00Z
history:
  - at: 2026-12-29T07:25:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-29T17:44:05Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-29T17:44:05Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** An accepted story stays in Acceptance for good when its PR is merged on GitHub before Featra has read
that CI passed. The story is merged and accepted, but not Verified and not Done. More reads, a restart and another Accept
don't change it, and its feature can't be approved.

## Acceptance criteria

- [x] An accepted story whose PR was merged on GitHub before Featra read CI's pass becomes Done by itself
- [x] It doesn't become Done when CI failed, or didn't run, for the commit that was merged
- [x] A story that is already stuck this way becomes Done after a restart
- [x] Regression tests fail before the fix

## Tasks

## Notes

- **Steps:** take a card that is Verified but names no commit, restart with GitHub unreachable, and Accept. Merge the PR
  on GitHub, then let Featra reach GitHub again.
- **Second way in, older than PR #201:** accept after a failed check; the PR then passes and is merged between two reads.
- **Cause:** `readPrs` in `packages/server/src/story-prs-read.ts` settles a merged PR and skips the CI read, and later
  reads leave that PR out.
- Found by the review of PR #201.
- **Fix:** CI's checks of the merged head are read just before the story settles, and again later, less and less often,
  until they pass. They are recorded on the merged story too, by a commit of its card on the feature branch when no
  folder has that branch. Squash and rebase merges count the same, as the PR's head is what CI checked.
