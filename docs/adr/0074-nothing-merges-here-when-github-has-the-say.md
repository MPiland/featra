# 0074 — Nothing merges on this computer when GitHub has the say, or when Featra can't tell

Date: 2026-12-24 · Status: proposed

## Context

Featra merges a story or a feature on GitHub when GitHub is usable, and with git on this computer in local mode (ADRs
0032, 0034 and 0037). Whether GitHub is usable was a yes or no: a `gh auth status` that failed or hung read as signed
out, and a `gh --version` that hung as not installed. The project then counted as local for a minute. Its PR wasn't
read, its checks counted as this computer's whatever `checksWhere` said, and the merge was made with git. So a feature
or story could merge with its CI failing and its PR left open, with nothing logged (BUG-92).

`gh auth status` can't settle this alone. It exits 1 and says the token is invalid both for a token GitHub refused and
when it can't reach GitHub. Only its "not logged in" is a clear no.

## Decision

- **Three answers.** GitHub is usable; it isn't, for a known reason (no GitHub remote, `gh` isn't on this computer, or
  `gh` says it isn't logged in); or Featra couldn't tell (`GithubUse.unknown`). Any other failure, no answer in time, and
  a git that can't list the remotes are the third. Whether `gh` is installed is told by looking for the file, not by a
  failed run.
- **Only the account `gh` uses is asked about** (`gh auth status --active`). Without that, any stored account GitHub
  refuses fails the call. An older `gh` that rejects the flag, and only then, is asked without it.
- **One rule for every merge**, `mergeRoute` in work-format, asked through the server's `merge-route.ts` by a story's
  Merge, `request_merge` and auto-merge, and by a feature's Merge to main, Approve and merge after UAT:
  - usable: the PR merges on GitHub, by the checks the project chose;
  - couldn't tell: nothing merges;
  - not usable: it merges here only when its checks run here and it has no PR. Otherwise nothing merges, and the user is
    told what GitHub needs.
- **Where checks run may be unknown too.** With no choice made and workflows in a GitHub repo, its visibility decides
  (ADR 0031). While GitHub hasn't said, nothing merges; the user can wait, sign in or choose in Project settings.
- **Asked again soon.** "Usable" is kept for a minute as before, and any other answer for 5 s, so a sign-in shows at once. The PR poller and
  auto-merge try again after 15 s, doubling up to their usual limit, so nothing needs a restart. The log says what is
  wrong when that changes, in fixed words.
- **A way out.** Waiting never ends a refused token, or an Enterprise-only sign-in on an older `gh`, and neither can be
  told from no connection. So "Couldn't check GitHub" also says to run `gh auth login` if it goes on.
- **A PR Featra owes is a wait.** While a story's PR is opening, or waits for GitHub to be asked again, its merge says the
  PR isn't open yet and auto-merge tries again. "Open its PR first" is for a story Featra won't open one for. Auto-merge
  records that refusal, and tries the story again once its card has a PR.
- **Project settings show no default** while where checks run isn't known, so either place can be chosen.
- **Unknown isn't local mode elsewhere either.** Abandon refuses while a story's PR can't be checked. A story that
  moves into review meanwhile gets its PR once GitHub answers.
- **An owed PR is read from the card, not remembered (BUG-97).** A story is owed one when the project opens story PRs,
  and the story is in review in its own worktree, neither held nor merged, with no PR on its card. Each poll opens the
  ones owed, one after another. So a sign-in, a restart or a failed try needs no click, and a story in review before
  Featra started gets its PR too. Its branch is pushed only when the remote doesn't have it at that commit. A closed or
  merged PR from the same branch and commit is the user's answer: only Create PR opens another. Until then the card
  says what GitHub needs.
- **Opening a PR and ending the story don't run together (BUG-97).** Abandon stops an opening before its next step on
  GitHub and waits for it to end, then looks again. Merge is refused as a wait while the PR opens, and an owed PR waits
  for a merge under way.
- **Abandoning signed out warns and goes on (BUG-97).** When GitHub is known not to be usable, Abandon names the card's PR
  as one that may stay open, before and after. Only unknown refuses.

## Consequences

- A project with no GitHub remote never runs `gh` for a merge, and merges as before. So does one with a GitHub remote,
  its checks here and no PR, once `gh` is clearly signed out or not installed.
- Offline, a project with a GitHub remote can't merge at all, even with its checks here and no PR: Featra can't tell
  that from a PR or a sign-in it should have used.
- A project that has a GitHub remote and workflows, never chose where checks run, and has no signed-in `gh` used to
  merge here. It now asks the user to sign in or choose.
- A token GitHub refused reads as "Couldn't check GitHub", not as signed out. Project settings say the same.
- **Limit:** signed out, with checks here and a PR on GitHub that the story's card doesn't have, the story merges here.
  Featra can't know about that PR.
- Evidence outside a merge still takes unknown visibility for this computer (BUG-97). It can't merge anything wrongly.
- Each poll of a project asks GitHub about every story owed a PR until it opens, so one that keeps failing costs a few
  calls a poll. Turning the setting off, holding the story or moving it out of review stops them.
