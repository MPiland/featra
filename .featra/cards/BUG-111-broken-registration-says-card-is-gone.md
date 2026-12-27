---
id: BUG-111
type: bug
title: "With a worktree registration that stays broken, Start and Merge say the card is gone"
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
created: 2026-12-27T08:45:00Z
history:
  - at: 2026-12-27T08:45:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Medium priority.** When a worktree's registration under `.git/worktrees` stays half made, as after a crash, no scan of the
project can read git. Start and Merge then answer "That card is gone." after many seconds. The card isn't gone, and the
answer doesn't say what is wrong.

## Acceptance criteria

- [ ] Start and Merge are refused with the scan's own error when the project can't be read, not as a card that is gone
- [ ] A scan that already waited for a half-made registration isn't run again at once
- [ ] A regression test fails before the fix

## Notes

- Found by the review of PR #192 (BUG-108).
- `work-watch.ts` answers a failed scan with the last good one, or null when there is none. The callers read null as no
  card. It also runs a failed scan a second time, and each run waits about 2 seconds (`LOCK_WAITS`, `git-run.ts`).
- Only the Work list keeps its last good scan. In a watched project whose scan had worked, Start answered "That card is
  gone." after 22 to 30 seconds and Merge after 11 (found by the review of PR #193, which raised the priority to medium).
