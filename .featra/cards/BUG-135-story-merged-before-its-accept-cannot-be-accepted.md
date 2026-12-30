---
id: BUG-135
type: bug
title: A story merged on GitHub before the user accepted it can't be accepted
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
created: 2026-12-29T20:00:00Z
history:
  - at: 2026-12-29T20:00:00Z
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

**Medium priority.** When someone merges a story's PR on GitHub before the user accepted the story, Accept says "Can't edit
it here." unless the feature's branch is checked out in some folder. The card offers no Accept either. The story stays in
Acceptance, so its feature can't finish.

## Acceptance criteria

- [x] The card of a merged story that waits for the user offers Accept wherever its feature's branch is, and so does its row in Work; neither offers Send back, as the story's work is in its feature already
- [x] Accept is saved by one commit of the card, with the knowledge changes the user keeps, on the feature's branch; in the folder that has that branch, when one does
- [x] The story becomes Done when its checks passed for the merged commit, and stays Verified for that commit
- [x] Otherwise BUG-133's rules apply: it becomes Done by itself once the checks pass, or the user marks it done anyway
- [x] A regression test fails before the fix, and a journey test goes through the whole flow

## Tasks

## Notes

- **Steps:** a story in Acceptance, not accepted. Merge its PR on GitHub. Featra removes its folder. Press Accept.
- **Cause:** a merged story's card is on its feature's branch. Only a bug's Accept was committed onto a branch that no
  folder has (STORY-98).
- **Built:** a merged story now takes the same way as a bug (`acceptsOnBranch`).
- **Proof:** `accept-merged.test.ts` (server), `ws-accept-merged.test.ts` (the journey over the socket) and
  `accept-story.test.tsx` (the card and the row).
- **Also fixed, found by the journey test:** when Featra's server closed while a feature's pull request was being read,
  it could open the project's index again and keep the file in use. Proof: `feature-close.test.ts`.
- Found in the review of BUG-131, and older than it.
- When the story's folder outlives the merge, Accept can still be lost: BUG-136.
