# 0032 — Story PRs through the user's `gh`

Date: 2026-11-12 · Status: proposed

## Context

A story's work ends in a pull request against its feature branch. Featra already runs the user's own `git` and, for
GitHub detection, the user's own `gh` (ADR 0031). It holds no GitHub token of its own, and reading a PR's state should
cost no agent tokens. Many projects have no GitHub at all.

## Decision

- **GitHub through the user's `gh`, never a token of Featra's.** A project is GitHub-usable when it has a GitHub remote,
  `gh` runs and `gh auth status --hostname github.com` exits 0. Otherwise it is in local mode: nothing is pushed, opened
  or read, nothing errors, and Project settings say in one line what is missing. Amended by ADR 0074 (BUG-92): when
  Featra can't tell, it isn't local mode; Featra asks again soon.
- **Fixed argv, text on stdin.** `gh` gets fixed arguments plus checked values only (a branch name, a GitHub PR URL). A
  new PR's title and body go to `gh api repos/{owner}/{repo}/pulls` as JSON on stdin. On Windows `gh` may be a `.cmd`
  shim, so it runs through the shell: every argument with a character outside `[\w./:{}@+-]` is quoted (cmd.exe splits
  on commas and `=`), and a part with `"`, `%`, `^`, `!` or a line break is refused.
- **Open on the move into review.** With `openStoryPrs` on (the default), a story that moves into review after Featra
  started has its branch pushed (never forced) to the remote GitHub was detected on, and its PR opened against its
  feature branch, or the open PR from its branch into that base, in the project's own repository, adopted. With it off,
  or after a failure, the card offers Create PR. The PR URL is recorded on the owner copy by `system` (ADR 0002), unless
  someone set another `pr` there meanwhile. A story that already has a PR has its branch pushed again on every move into
  review.
- **Read on an interval and on focus.** One poller per project reads its stories' open PRs (`gh pr view --json`) every
  `prRefreshMinutes` (default 2) and soon after the window regains focus. Reads never overlap and stop when the project
  closes. State and checks are kept in memory and sent with the card and the Work list; they are not written to cards.
- **CI evidence.** When checks run in CI (ADR 0031), the PR's checks are the story's CI result (ADR 0004), through the
  same evidence path as local checks. The checks that count are the repo's required checks (`gh pr checks --required`),
  or every reported check when the repo requires none. All passing (skipped counts as passed) writes Verified; any
  failing removes it; running checks change nothing. Checks count only for the commit the story's branch is at: when
  the PR's head (`headRefOid`) isn't that commit, Verified is removed and never granted, and a head that moved removes
  Verified until its own checks pass. (Amended 2026-12-28, BUG-128.) A pass records the head it is for on the card, read
  again after the checks, so that Accept knows it while GitHub can't be read. A Verified from before that names no commit:
  with the head unknown, Accept takes it off, and the story waits in Acceptance until CI's pass is read again.
- **CI speaks for what was merged (amended 2026-12-29, BUG-131).** A PR merged on GitHub outside Featra has its checks
  read just before its story settles, for the PR's head then, however it was merged and wherever the story's branch is
  since. A Verified for another commit goes unless they passed. While they haven't passed or can't be read, the merged
  story waits in Acceptance, its card says why, and its PR is read again after 1 minute, then 2, 4 and so on up to 30,
  in memory only. A restart reads it at once, so a story merged before this change gets its evidence too. Where no
  folder has the feature's branch checked out, the evidence is a commit of the card alone on that branch.
- **The chip shows the number, not the URL.** `#14` links to the PR, opened in the OS browser through the host; only
  https links are opened.

## Consequences

- Featra works fully without GitHub; GitHub adds PRs and CI evidence.
- A check the repo doesn't require can't remove Verified while required checks exist; the chip still shows every
  check, so it can read "Checks failing" on a Verified story. Each read of a story in review costs one more `gh` call.
- PR state is as fresh as the last read: up to N minutes old unless the window regains focus.
- Providers other than GitHub (GitLab, Bitbucket) would need their own CLI behind the same shape.
