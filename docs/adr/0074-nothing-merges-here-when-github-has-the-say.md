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
- **One rule for every merge**, `mergeRoute` in work-format, asked through the server's `merge-route.ts` by a story's
  Merge, `request_merge` and auto-merge, and by a feature's Merge to main, Approve and merge after UAT:
  - usable: the PR merges on GitHub, by the checks the project chose;
  - couldn't tell: nothing merges;
  - not usable: it merges here only when its checks run here and it has no PR. Otherwise nothing merges, and the user is
    told what GitHub needs.
- **Where checks run may be unknown too.** With no choice made and workflows in a GitHub repo, its visibility decides
  (ADR 0031). While GitHub hasn't said, nothing merges; the user can wait, sign in or choose in Project settings.
- **Asked again soon.** An unknown answer is kept for 5 s, a clear one for a minute as before. The PR poller and
  auto-merge try again after 15 s, doubling up to their usual limit, so nothing needs a restart. The log says what is
  wrong when that changes, in fixed words.
- **Unknown isn't local mode elsewhere either.** Abandon refuses while a story's PR can't be checked. A story that
  moves into review meanwhile gets its PR once GitHub answers.

## Consequences

- A project with no GitHub remote never runs `gh` for a merge, and merges as before. So does one with a GitHub remote,
  its checks here and no PR, once `gh` is clearly signed out or not installed.
- Offline, a project with a GitHub remote can't merge at all, even with its checks here and no PR: Featra can't tell
  that from a PR or a sign-in it should have used.
- A project that has a GitHub remote and workflows, never chose where checks run, and has no signed-in `gh` used to
  merge here. It now asks the user to sign in or choose.
- A token GitHub refused reads as "Couldn't check GitHub", not as signed out. Project settings say the same.
- After signing in, a click can still say to sign in for up to a minute, while the clear answer is kept.
