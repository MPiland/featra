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
  merged PR from the same branch and commit is the user's answer: only Create PR opens another. So is an open PR from
  the branch into another branch, which the card then names. Until then the card says what GitHub needs.
- **What Featra sends by itself is checked late, limited and silent (BUG-97).** Whether the story is still owed its PR is
  read from the card and the settings again just before each push and before the PR is opened, and an open PR into the
  right branch goes on the card before any push. `git ls-remote` may take 1 minute and a push 30, as the project's own
  pre-push hook runs in it. Git may show no prompt and no sign-in window. After Create PR's click it may, so both may
  take 30 minutes then. The project's PRs are read meanwhile, and removing the project ends its pushes.
- **A feature's branch deleted on GitHub isn't sent again by itself (BUG-109).** A PR Featra opens by itself needs its
  base there, and pushes it only when it never was: git has no remote-tracking ref for it, it doesn't follow one there,
  and Featra left no note in git's config that it sent it (`branch.<name>.featraSent`, the repository and the ref).
  Otherwise the card says it's gone, and Create PR sends it. The upstream of such a branch is the user's: a push with
  `-u` would change where their next plain push or pull goes, so Featra neither sets nor changes it.
- **Nor is a story's own branch (BUG-117).** Featra leaves the same note for it, and sends neither new commits nor an
  owed PR to one that is gone. GitHub closes the story's PR with its branch. The card then says so and offers Create PR
  (the user's choice): one click sends the branch and opens a new PR in place of the closed one, or takes the old one
  over when it was reopened meanwhile. Each read of the PRs looks whether the branch is there, while the story is in
  review, or accepted and not merged; the offer goes once the branch is back. When the click sent the branch but no PR
  opened, the offer stays, also over a restart: git's config keeps which PR it was asked for
  (`branch.<name>.featraAsked`, amended 2026-12-29, BUG-130) until that PR is open again or the branch goes. A PR closed with its branch still there is the user's own decision,
  so nothing is offered or said. Once a PR is merged its branch is meant to be gone, so nothing is said either.
  While a closed PR gives way to a new one, Merge isn't offered. The note counts only for the repository it names, and
  goes when Featra deletes the branch here, so a story started again gets its PR.
- **A failure waits longer each time (BUG-97).** After a try that opened no PR, the next for the same commit waits 1
  minute, then 2, 4 and so on up to 30, in memory only. A new commit, Create PR, the story leaving review or being
  put on hold, or GitHub becoming usable again starts afresh.
- **Opening a PR and ending the story don't run together (BUG-97).** Abandon stops an opening, its push with
  the processes it started included, and looks again once it has ended. A PR being created at that moment is let finish,
  so that Abandon sees it. Merge is refused as a wait until the PR is on the card, and says so, and an owed PR waits
  for a merge under way.
- **Abandoning signed out warns and goes on (BUG-97).** When GitHub is known not to be usable, Abandon names the card's PR
  as one that may stay open, before and after. Only unknown refuses.
- **Checks wait while it isn't known where they run (BUG-97).** Neither a story's nor a bug's checks run here on a guess.
  GitHub is asked again after 15 s, then less often, up to 2 minutes. Each card held starts once when it answers or the
  user chooses a place, whatever else asked for it meanwhile. A project with no GitHub remote or no workflows is known
  to check here, so it never waits.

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
- An owed PR that keeps failing costs a few calls and a push at most every 30 minutes in the end. Turning the setting
  off, holding the story or moving it out of review stops them.
- A story can't be merged while its push hangs, for up to 30 minutes. Abandoning it ends the push at once.
- **Limit:** checks held when Featra closes don't start by themselves after a restart, as no check does. Run checks
  starts them.
