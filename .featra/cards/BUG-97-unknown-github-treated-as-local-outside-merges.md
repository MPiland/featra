---
id: BUG-97
type: bug
title: Outside merges, Featra still takes an unknown or signed-out GitHub for a local project
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: high
sessions: []
branch: claude/bug-97-held-checks
pr: https://github.com/MPiland/featra/pull/193
created: 2026-12-24T16:00:00Z
history:
  - at: 2026-12-24T16:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-27T19:58:04Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-27T19:58:04Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** BUG-92 stopped every merge that went ahead without GitHub's say. Some places outside merges still take
"GitHub didn't say" or "signed out" for a project that lives on this computer. None of them can merge anything wrongly,
since the merge asks GitHub again. They can run checks in the wrong place, or leave a PR open or never opened.

Found while fixing BUG-92 and in the review of PR #183.

## Acceptance criteria

- [x] While Featra can't tell if a repo is public, a story's and a bug's checks don't run here as if the project chose this computer
- [x] Abandoning a story with an open PR while signed out doesn't silently leave the PR open
- [x] A story moved into review while signed out gets its PR, or its card says that it needs one, once the user signs in
- [x] An owed PR survives a restart of Featra
- [x] A PR that couldn't be opened because GitHub was away is opened once GitHub answers, without a click
- [x] The user is told when GitHub stays out of reach while a story's PR is owed
- [x] When a story's PR couldn't be opened, the note on its card says why in plain words, not in the system's
- [x] When a story's or a bug's checks couldn't run, the note on its card says why in plain words, not in the system's
- [x] A regression test fails before the fix for each

## Tasks

- [x] Story PRs: the owed PR opens once GitHub answers, and Abandon says what it leaves open
- [x] Checks: a story's and a bug's wait while it isn't known where they run
- [x] The PR note and the checks note use BUG-103's plain words, once it is on main

## Notes

- **Unknown visibility taken for local:** `checksWhere` in `packages/server/src`: `story-checks.ts:158`,
  `story-pr-push.ts:65`, `bug-open.ts:58`, `bug-plan.ts:72` and `refresh` in `story-prs.ts`.
- **Signed out:** `story-abandon.ts` leaves the PR open. `story-prs.ts` opens no PR for a move into review, and nothing
  opens it after the sign-in but Create PR.
- **Restart:** the owed PRs are only in memory (`story-prs-github.ts`). A story already in review when Featra starts is
  left alone.
- **A failed opening isn't tried again (reproduced):** if GitHub goes away after a PR poll, a story moved into review
  before the next poll (every 2 minutes by default) has its PR tried once. The card says why and offers Create PR, and
  auto-merge tells the Dev Lead that the story has no PR. Once Create PR opens it, the story merges by itself.
- **An owed PR while GitHub stays away:** only a line in the log says so.
- `story-pr-open.ts` and `feature-pr.ts` say the project has no GitHub remote when git couldn't read the remotes.
- **A push whose hook leaves a program running:** git doesn't end until that program does, so a push that reached GitHub can
  count as timed out after 30 minutes. The PR then comes with the next try, which finds the commit there and pushes
  nothing.
- **Plain words for a PR note:** when git or `gh` itself refuses, the note says what is wrong and what to do for the cases a
  user meets (`remote-refusal.ts`). Anything else gets one general sentence that points to Show Logs, where all
  that the tool printed is, without sign-ins.
- **Auto-merge that gave up (found by CI on PR #193, older than this bug's work):** a refusal that passes, such as git not
  answering just then, was never tried again unless something else in the project changed. It now has the same timer as a
  merge that waits. CI's run 52070230535 hung with that symptom; what stopped that merge isn't known.
- **A note that stayed too long:** when the user put a PR on the card while Featra was trying again to open one, the card
  went on saying that it couldn't be opened. It now goes.
- **Left as it is:**
  - Abandon still quotes GitHub when it can't close a PR: that isn't a PR note.
  - Later pushes to a PR the story has already have no time limit; only those made while opening it do.
  - Checks that wait for GitHub don't start by themselves after a restart of Featra: Run checks starts them.
  - A feature's checks still show git's own words when their checkout can't be made. That is git on this computer, not
    GitHub, so the words for a refused PR don't fit.
  - When the user puts a PR on the card while a push fails, the commits that push didn't send stay unsent, without a
    word, until the story comes back to review or is accepted.
  - A password with an unencoded `/` in an address isn't hidden in the log.
- 2026-12-26: the user merged PR #191, the first part, with this card kept open for the second.
