---
id: BUG-106
type: bug
title: Drafts, copies and a merge after UAT still show the system's own error text
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-106-plain-words-and-deleted-branch
pr: https://github.com/MPiland/featra/pull/198
created: 2026-12-26T22:39:15Z
history:
  - at: 2026-12-26T22:39:15Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-28T15:03:05Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-28T15:03:05Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** BUG-103 made the reasons a story action was refused plain: which file or folder is in the way and what
to do. A few other places still show the user the system's or git's own text.

## Acceptance criteria

- [x] A Start that fails after its worktree was made, and can't be fully undone, says why in plain words
- [x] Approving or rejecting a draft that can't be done says why in plain words
- [x] Applying or discarding a copy of a card that can't be done says why in plain words
- [x] A feature that didn't merge after UAT says why in plain words
- [x] The system's own text goes to the log, not the screen, when Featra words the error itself
- [x] A regression test fails before the fix

## Tasks

- [x] Use `plain-error.ts` in each place listed under Notes
- [x] Tests against the real code

## Notes

- **Where**, in `packages/server/src`, as of BUG-103: `chat-stories.ts:142`, `draft-review.ts:234, 246, 265`,
  `copy-actions.ts:80, 92` and `feature-refresh.ts:142`.
- The copies were done with BUG-95 (PR #190): `copy-actions.ts`, tested in `copy-put-back-edges.test.ts`.
- Found by the review of BUG-103 (PR #189).
- Fixed with `plain-error.ts` in each place. It now takes sign-ins out of both texts, for every caller, and `loggedError`
  gives the log the system's own words. Saving a draft (`draft-writer.ts`) was raw too, and is done as well.
- A reject that failed said "nothing was changed" even when a card it had deleted couldn't be put back, and wrote back a
  card another program had deleted. It now puts back only what it deleted, and says so when it can't.
- When cards couldn't be put back, after a failed reject or approve, the message names every one of them and says each
  reason once. A full disk's error names no file, and a temporary file's only names the folder.
- A refusal that has more for the log is logged without sign-ins too (`ws-server.ts`).
- Tests: `draft-restore.test.ts`, `plain-error-log.test.ts`, `draft-plain-words.test.ts`, `feature-uat-merge.test.ts`, `story-runner.test.ts` and
  `story-notices-manager.test.ts`.
- **Still raw, outside this card:** saving the knowledge plan (`knowledge-write.ts`), the project's settings and setup
  (`config-writer.ts`, `project-setup*.ts`), roles (`role-registry.ts`) and evidence.
