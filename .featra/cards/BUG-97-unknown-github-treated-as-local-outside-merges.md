---
id: BUG-97
type: bug
title: "Outside merges, Featra still takes an unknown or signed-out GitHub for a local project"
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: high
sessions: []
branch: null
pr: null
created: 2026-12-24T16:00:00Z
history:
  - at: 2026-12-24T16:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** BUG-92 stopped every merge that went ahead without GitHub's say. Some places outside merges still take
"GitHub didn't say" or "signed out" for a project that lives on this computer. None of them can merge anything wrongly,
since the merge asks GitHub again. They can run checks in the wrong place, or leave a PR open or never opened.

Found while fixing BUG-92 and in the review of PR #183.

## Acceptance criteria

- [ ] While Featra can't tell if a repo is public, a story's and a bug's checks don't run here as if the project chose this computer
- [ ] Abandoning a story with an open PR while signed out doesn't silently leave the PR open
- [ ] A story moved into review while signed out gets its PR, or its card says that it needs one, once the user signs in
- [ ] An owed PR survives a restart of Featra
- [ ] A regression test fails before the fix for each

## Tasks

- [ ] Break down when picked up

## Notes

- **Unknown visibility taken for local:** `checksWhere` in `packages/server/src`: `story-checks.ts:158`,
  `story-pr-push.ts:65`, `bug-open.ts:58`, `bug-plan.ts:72` and `refresh` in `story-prs.ts`.
- **Signed out:** `story-abandon.ts` leaves the PR open. `story-prs.ts` opens no PR for a move into review, and nothing
  opens it after the sign-in but Create PR.
- **Restart:** the owed PRs are only in memory (`story-prs-github.ts`). A story already in review when Featra starts is
  left alone.
- **By reading, not reproduced:** if GitHub goes away within the minute "usable" is kept, a move into review tries to
  open the PR, fails, and isn't tried again. The card says why and offers Create PR. Auto-merge then records "has no PR".
- `story-pr-open.ts` and `feature-pr.ts` say the project has no GitHub remote when git couldn't read the remotes.
