---
id: BUG-129
type: bug
title: A ready story never merges on its own when a file report is lost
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
created: 2026-12-28T22:00:00Z
history:
  - at: 2026-12-28T22:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T14:49:18Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T14:49:18Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** When the system loses a report of a file change without an error, a story that is ready to merge on its
own doesn't merge until something else changes in git. Auto-merge does try again on a timer, but it uses the last answer
git gave, which is out of date.

## Acceptance criteria

- [x] After a lost report, a story that is ready merges on its own at one of the next timed tries, with no other change
- [x] A project where nothing changes doesn't make git work much more
- [x] A regression test fails before the fix

## Tasks

## Notes

- **Where:** `packages/server/src/work-watch.ts`, about line 134; ADR 0016 says when git is asked again.
- **Idea:** the retry timer asks git afresh.
- Found by the review of PR #201.
- Fixed so: each timed try reads git again (`fresh` in `work-watch.ts`). There is a timer only while a story waits, so an
  idle project runs no extra git; the test counts the calls. A story that nothing is retrying still depends on the
  system's reports.
- Tests: `auto-merge-lost-report.test.ts`, `work-watch-git.test.ts`.
