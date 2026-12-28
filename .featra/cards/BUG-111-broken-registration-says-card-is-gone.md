---
id: BUG-111
type: bug
title: With a worktree registration that stays broken, Start and Merge say the card is gone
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
created: 2026-12-27T08:45:00Z
history:
  - at: 2026-12-27T08:45:00Z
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

**Medium priority.** When a worktree's registration under `.git/worktrees` stays half made, as after a crash, no scan of the
project can read git. Start and Merge then answer "That card is gone." after many seconds. The card isn't gone, and the
answer doesn't say what is wrong.

## Acceptance criteria

- [x] Start and Merge are refused with the scan's own error when the project can't be read, not as a card that is gone
- [x] A scan that already waited for a half-made registration isn't run again at once
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found by the review of PR #192 (BUG-108).
- `work-watch.ts` answers a failed scan with the last good one, or null when there is none. The callers read null as no
  card. It also runs a failed scan a second time, and each run waits about 2 seconds (`LOCK_WAITS`, `git-run.ts`).
- Only the Work list keeps its last good scan. In a watched project whose scan had worked, Start answered "That card is
  gone." after 22 to 30 seconds and Merge after 11 (found by the review of PR #193, which raised the priority to medium).
- Reproduced on real git with an empty `commondir`: Start answered after 20 seconds, Merge after 6.5. Starting a feature
  said "This folder isn't a Featra project in git.", and the Dev Lead's start and `request_merge` said the card is gone.
- Fixed: those five now decide on `WorkWatches.read` (`work-watch.ts`), which is refused with the scan's own error where
  `scan` gives null. They say "Can't read the project's cards." and then git's words, which name the registration. Featra
  gives no advice to delete it: it may be the only record of staged work. The Dev Lead, which has a shell, is told not to
  delete or repair it, and to tell the user (`agentWords`). Auto-merge still tries again later.
- A project opened in the broken worktree itself failed before that wait, while Featra looked for its repository. That
  look waits too now (`repo-git.ts`).
- A scan that failed on a broken registration isn't tried a second time after 50 ms; any other failed scan still is.
- `broken-registration.test.ts` proves both, over the real sockets.
- Every other action still takes a failed scan for a missing card: BUG-115.
