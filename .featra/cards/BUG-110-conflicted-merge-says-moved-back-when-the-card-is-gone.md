---
id: BUG-110
type: bug
title: A conflicted merge says the story moved back when its card file is gone from its folder
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-111-broken-registration
pr: https://github.com/MPiland/featra/pull/196
created: 2026-12-27T01:23:37Z
history:
  - at: 2026-12-27T01:23:37Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-28T02:54:35Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-28T02:54:35Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** A story's merge conflicted, and the story's card file was deleted from its worktree before Featra
moved the card back. The message still said that the story was back in In Progress.

Seen once, while writing a test for BUG-103. The test deleted the card file while the session was being told about the
conflict. Nobody has reported it from real use.

## Acceptance criteria

- [x] When a story's card file is gone from its worktree, a conflicted merge says that the card couldn't be moved back
- [x] No other copy of the card is changed instead
- [x] A regression test fails before the fix

## Tasks

- [x] Reproduce it, and find which copy of the card was written
- [x] Tests against the real code

## Notes

- **The cause, reproduced on real git:** a story's worktree is found by its card's `branch`, or by the story's id in the
  branch's name. On a branch without the id, such as one the story adopted, only the worktree's own copy may name it. With
  that copy gone, the story's owner is its feature's branch. If that branch is checked out, in the project's folder or
  another worktree, Featra moved the copy there and said the story was back. On a branch Featra named itself, the message
  was right already.
- Fixed: the card is moved only in the folder the merge read it in (`merge-conflict.ts`). The test is in
  `story-merge-conflict-untold.test.ts`.
- **Where to start:** the write in `packages/server/src/merge-conflict.ts`, and how a scan picks the copy that owns a
  story. The BUG-103 test, `packages/server/test/story-merge-conflict-untold.test.ts`, deletes the card from the
  worktree and the main checkout, so it doesn't cover this.
