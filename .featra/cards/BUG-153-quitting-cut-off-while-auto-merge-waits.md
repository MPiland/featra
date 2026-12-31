---
id: BUG-153
type: bug
title: "Quitting can be cut off while an auto-merge waits for GitHub"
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
created: 2026-12-31T10:00:00Z
history:
  - at: 2026-12-31T10:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** When you quit Featra, it waits for the call to GitHub that an auto-merge is in the middle of. GitHub has
up to 15 seconds to answer, but the desktop app ends Featra's server after 5. What comes after that wait is then skipped:

- Closing the chats. They are saved on every change, so at most a save in progress is lost.
- Settling the merge. That is done again at the next start.

Agents keep working during the wait. Whether they outlive the end of the server isn't proven.

To reproduce:

1. Let a story merge on its own while GitHub is slow to answer.
2. Quit Featra before GitHub answers.

## Acceptance criteria

- [ ] Quitting doesn't wait for GitHub's answer
- [ ] The chats and agents are closed before anything that can take long
- [ ] No agent process stays behind after Featra quit
- [ ] A merge that GitHub made is still settled at the next start
- [ ] A regression test fails before the fix

## Tasks

## Notes

- Found in the review of BUG-137's fix, and older than it. Seen there: with `gh` held, closing still waited after 6 seconds.
- Where: `closeServices` in `services-close.ts` waits for `autoMerges.idle()` before it closes the chats. The desktop app's
  limit is `STOP_TIMEOUT_MS`, and `gh`'s is `GH_TIMEOUT_MS`.
