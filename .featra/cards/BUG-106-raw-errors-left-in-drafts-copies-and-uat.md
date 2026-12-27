---
id: BUG-106
type: bug
title: "Drafts, copies and a merge after UAT still show the system's own error text"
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
created: 2026-12-26T22:39:15Z
history:
  - at: 2026-12-26T22:39:15Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** BUG-103 made the reasons a story action was refused plain: which file or folder is in the way and what
to do. A few other places still show the user the system's or git's own text.

## Acceptance criteria

- [ ] A Start that fails after its worktree was made, and can't be fully undone, says why in plain words
- [ ] Approving or rejecting a draft that can't be done says why in plain words
- [x] Applying or discarding a copy of a card that can't be done says why in plain words
- [ ] A feature that didn't merge after UAT says why in plain words
- [ ] The system's own text goes to the log, not the screen, when Featra words the error itself
- [ ] A regression test fails before the fix

## Tasks

- [ ] Use `plain-error.ts` in each place listed under Notes
- [ ] Tests against the real code

## Notes

- **Where**, in `packages/server/src`, as of BUG-103: `chat-stories.ts:142`, `draft-review.ts:234, 246, 265`,
  `copy-actions.ts:80, 92` and `feature-refresh.ts:142`.
- The copies were done with BUG-95 (PR #190): `copy-actions.ts`, tested in `copy-put-back-edges.test.ts`.
- Found by the review of BUG-103 (PR #189).
