---
id: BUG-153
type: bug
title: Quitting can be cut off while an auto-merge waits for GitHub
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
created: 2026-12-31T10:00:00Z
history:
  - at: 2026-12-31T10:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2027-01-01T14:47:37Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2027-01-01T14:47:37Z
    field: status
    from: New
    to: Done
    by: user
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

- [x] Quitting doesn't wait for GitHub's answer
- [x] The chats and agents are closed before anything that can take long
- [x] No agent process stays behind after Featra quit
- [x] A merge that GitHub made is still settled at the next start
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found in the review of BUG-137's fix, and older than it. Seen there: with `gh` held, closing still waited after 6 seconds.
- Where: `closeServices` in `services-close.ts` waits for `autoMerges.idle()` before it closes the chats. The desktop app's
  limit is `STOP_TIMEOUT_MS`, and `gh`'s is `GH_TIMEOUT_MS`.
- Reproduced: with `gh` held at a merge and at the opening of a PR, closing didn't end. An agent in the middle of a turn
  went on after its chat was closed, as it only got the end of its input.
- Could an agent stay behind? Measured with the real SDK and a stand-in for `claude` that ignores the end of its input. When
  the server is ended by force, Windows ends the agent with it, but on Linux it was still there 9 seconds later. macOS
  wasn't measured; it has the same signals as Linux.
- Fixed: the chats end before anything is waited for, and ending one ends its process (about 2 seconds on Linux, 7 on
  Windows, where it ends with the server anyway). Closing waits for what a merge does on this computer, not for GitHub
  (ADR 0018, ADR 0034).
- The review quit Featra while a story GitHub had merged was settling: closing didn't wait, git was cut off as it brought
  the feature's folder up to date, and its `index.lock` stayed. Now that part is waited for, for a merge by Featra, by the
  user's click or on GitHub itself. One that hasn't begun when Featra closes waits for the next start.
- Known limit: when Featra's server itself hangs or crashes, it can't end its agents, so on macOS and Linux they can stay
  behind.
- The same held for a feature's merge: after Approve or Merge to main, closing didn't wait, and main's `index.lock` stayed.
  It is waited for the same way.
- Known limit: a story whose folder was being removed as Featra closed keeps its branch on GitHub. The Inbox says that
  Featra closed before it could delete it. That note goes once git on this computer no longer lists the branch, as after a
  fetch that prunes; Featra doesn't ask GitHub for it, so until then it stays, or until you dismiss it.
  In a clone made with `--single-branch` or `--depth`, git lists no remote branch of a story, so the note can go while the
  branch is still on GitHub.
- A test run that is being written while Featra closes is recorded as failed, so it can be started again.
- Tests: `close-agents.test.ts`, `agent-process.test.ts` (the real SDK and a real process),
  `close-settle.test.ts` and `close-local-merge.test.ts`.
