---
id: BUG-69
type: bug
title: Bug checks forget a deleted branch on the second ask
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-69-74-bug-checks
pr: null
created: 2026-12-14T20:00:00Z
history:
  - at: 2026-12-14T20:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-15T16:06:41Z
    field: status
    from: New
    to: In Progress
    by: session:bug-69-74
  - at: 2026-12-15T16:31:18Z
    field: status
    from: In Progress
    to: In Review
    by: session:bug-69-74
  - at: 2026-12-15T20:22:55Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-15T20:22:55Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

When a bug's branch is deleted, the first Run checks on that bug says "That bug's branch is gone." Asking again says
"That bug isn't in review here." instead, which is wrong: the branch is still gone.

## Acceptance criteria

- [x] Every Run checks on a bug whose branch was deleted says "That bug's branch is gone.", not only the first.
- [x] A regression test that deletes the branch and then asks twice fails before the fix.

## Tasks

## Notes

- Found in the review of BUG-62.
- Cause: in `bug-checks.ts` `missing()` (lines 192-201 on main), `branches.delete(key)` at line 199 forgets where the
  bug's branch was. The next ask finds no branch seen for it and answers `BUG_NOTES.gone`.
- Fix: keep a "gone" marker for the key, so later asks still answer `BUG_NOTES.branchGone`, while still dropping the
  shown checks state (`states`, `rereads`) as now.
- Test: delete the bug's branch, ask for its checks twice, and expect `BUG_NOTES.branchGone` both times.
- Fixed more simply than the note above: `missing()` no longer deletes the bug's branch entry, so each ask looks at git
  again. A deleted branch says `BUG_NOTES.branchGone` every time; a branch made again without the card says
  `BUG_NOTES.gone`. A "gone" marker would go stale there, so the test checks that case too.
- Fail-first, in `bug-checks-runs.test.ts`: before the fix the second ask (now line 145) got "That bug isn't in review
  here.". With a "gone" marker, the ask after the branch is made again (line 149) got "That bug's branch is gone.".
