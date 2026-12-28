---
id: BUG-109
type: bug
title: "A feature branch the user deleted on GitHub comes back without a click"
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-106-plain-words-and-deleted-branch
pr: null
created: 2026-12-26T23:34:18Z
history:
  - at: 2026-12-26T23:34:18Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** A story's PR needs its feature's branch on GitHub, so Featra pushes that branch when it isn't there.
It does so too when the user deleted the branch on GitHub, and with story PRs opening by themselves nobody clicked.

## Acceptance criteria

- [x] A feature branch that was on GitHub and was deleted there isn't pushed again without a click
- [x] The story's card says that its feature's branch is gone from GitHub, and Create PR still opens the PR
- [x] A feature branch that was never on GitHub is still pushed for the feature's first story PR
- [x] A regression test fails before the fix

## Tasks

- [x] Tell a branch never pushed from one deleted since
- [x] Tests against the real code

## Notes

- **Where:** `pushStory` in `packages/server/src/github-prs.ts` pushes the base whenever `ls-remote` doesn't list it.
- Found by the review of BUG-97 (PR #191).
- Reproduced on real git: the feature's branch came back with the next story PR, with a story's new commits, and with a
  finished feature's own PR.
- **Every place that pushes a feature's branch:**
  1. `openStoryPr` (`story-pr-open.ts`), by itself or by Create PR on the story. By itself, it no longer sends a feature's
     branch that was on GitHub before; the click does.
  2. `pushAgain` (`story-pr-push.ts`), when a story with a PR has new commits. It sends only the story's branch now.
  3. `openFor` (`feature-pr.ts`), by itself when a feature is finished (`feature-refresh.ts`) or by Create PR on the
     feature (`feature-end.ts`). By itself, it sends neither the feature's branch nor its base again.
  4. `pushBehind` (`feature-facts.ts`), when a feature with a PR has new commits. Unchanged: it pushes only a branch it
     has just seen on GitHub.
- A branch was on GitHub when git still has its remote-tracking ref, or its config says it follows one there. So Featra
  sets the upstream when it pushes a feature's branch. One that an earlier Featra pushed, and that was fetched away since,
  has neither and still comes back once.
- Tests: `feature-branch-gone.test.ts`.