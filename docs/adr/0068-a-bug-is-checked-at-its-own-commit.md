# 0068 — A bug is checked at its own commit, and its evidence is recorded without moving past it

Date: 2026-12-12 · Status: proposed

## Context

A story is checked in its own worktree, at its branch's tip, and its evidence is written to its card there (ADR 0004,
STORY-56); with GitHub its PR's CI is read for the commit its branch is at (STORY-11). A bug has neither. Featra
never starts a bug in a worktree: its fix lands on its feature's branch (or the base branch, for a project bug),
which usually no checkout has, and it has no PR of its own. Until now nothing checked a bug, so it could never be
Verified, never reach Done, and so held its feature's approval (STORY-70) and its knowledge's Inbox item (STORY-99)
for ever.

Two things a story's rules take for granted fail for a bug:

- **The branch is shared.** Writing a bug's evidence on a branch nobody has checked out takes a commit, and that
  commit moves the branch past the commit that was checked. STORY-98's rule (Verified is withdrawn when the branch's
  tip isn't the commit the checks passed on) would then withdraw what it just recorded. Two bugs on one feature would
  withdraw each other for ever, each record commit moving the other's branch.
- **Other work moves the branch.** Stories merge into the feature while a bug waits in Acceptance; Featra files bugs
  and writes cards on it.

## Decision

**A bug's own commit** is the newest commit on its branch, following first parents from the tip, that changes
something other than cards, or a merge newer than that one (`ownCommitAt`, server `check-evidence.ts`). Git finds it:
`git log --first-parent -n1 <ref> -- :/ ":(top,exclude).featra/cards"` gives the newest commit with a change outside
the cards (work-format `codeCommitArgs`), and `git log --first-parent --merges -n1 <code>..<ref>` a merge after it
(`newestMergeArgs`). Two bounded queries, whatever the branch's length. A commit that changes only cards (any card,
by anyone) is skipped, and so is an empty one; a branch whose every commit changes only cards has no own commit, and a
bug there isn't checked (no fix to check yet):

- Featra's own record commits (`<id>: checks recorded`, a bug's Accept with no knowledge `<id>: accepted by the user`)
  change the bug's card alone, so they never withdraw what they record.
- Cards are Featra's records, not the product the checks test, and Featra writes them on the feature's branch all the
  time (filing a bug, another bug's evidence, Dismiss in the Inbox). Counting them would make two bugs on one feature
  re-run each other for ever.
- Everything else counts: a story merged into the feature (code changed around the fix), the knowledge commit at
  Accept, Approve in the Inbox, and any commit of the user's or the Dev Lead's that touches more than cards. Rejected:
  counting only commits that touch the bug's own files (unknowable: a merge can break the fix without touching it).
  Rejected: recognising Featra's record commits by their message (a user committing the card by hand would re-run the
  checks; a message is easy to fake and to miss).

**Checks apply to a bug** in review or Acceptance, as to a story (`bugChecksApply`; a story's stays `checksApply`, so
rules that ask it of a story, such as the review capture at a move to Acceptance, don't ask it of a bug). A bug's
branch is its owner's (`branchOf`: the feature's branch, the base branch for a project bug).

- **Locally**, the project's confirmed check command and each linked test run at the own commit in a temporary
  detached checkout (`checkoutAt`, as a feature's checks do: ADR 0037), so no checkout of the user's is touched and a
  branch nobody has checked out can be checked. They run when the bug reaches review and when its branch moves (the
  watch's trigger is its stage and the branch's head), not at startup, as for a story; a bug whose card already records
  a verdict for its own commit isn't run again unless the user asks (Run checks).
- **In CI**, a bug's verdict is everything GitHub reports for its own commit (`gh api` check runs and commit statuses
  on that SHA, every page of them): all must pass. That is the feature PR's result when the PR's head is that commit,
  and a push's when CI runs on pushes. It is read on the PR interval (and on Run checks), with Proven from CI's test
  report for that commit when the project names one; each proof links to the commit's checks page on GitHub
  (`commitChecksUrl`), as a bug has no PR whose run page to link. Featra doesn't push for a bug. Required checks
  aren't asked for: a bug has no PR whose base would say which are required; every check reported must pass, which is
  stricter. GitHub lists at most 100 a page: the pages are read up to ten, and a list shorter than its `total_count`
  reads as unread, never as a pass.
- **Whenever CI can't speak for the own commit, the checks run on this computer, and the card says so** (Dev Lead
  rule, PR #140 re-review). CI is used only when a pull request includes the own commit (`gh api
  repos/<repo>/commits/<sha>/pulls`) _and_ CI has reported on a commit whose code is the same: the own commit, or the
  nearest later first-parent commit that differs from it in cards alone (`sameCodeCommits`, `git diff --quiet` with
  the cards left out; the ten nearest the own commit are looked at, git listing every later one so the nearest are
  never cut off). CI reports only on pushed heads, and a fix is often pushed with its card on top. Every other case
  runs locally, with one short line on the card (`where`) saying why: not in a PR yet (a commit GitHub doesn't have,
  HTTP 422, is one), CI hasn't reported on this code, CI couldn't be read (signed out, offline), or no GitHub remote.
  The local verdict stands meanwhile, so a bug is never held waiting; but where checks run in CI it is read again on
  the interval until CI speaks for its code, or can be known never to (next point). Rejected: waiting for CI on the
  own commit (once the card-only commit is the PR's head, CI never reports on the fix itself).
- **CI that ran on a later commit only settles the local verdict** (Dev Lead rule, PR #140 re-review: "run locally
  until a PR"). Each PR that includes the own commit gives its head commit (`gh api .../pulls`), and each head is
  compared with the own commit itself (`sameCodeArgs`, `git diff --quiet` with the cards left out), however far after it
  it is. A head with the same code is the bug's code: CI's verdict on it counts as the bug's, a failure included. A head
  this computer doesn't have (a merge GitHub made, as Update branch does) is taken for other code. When CI finished on a
  head with other code, and reported on no commit with the own commit's code, the fix was pushed with a later commit of code, and CI will never report on the fix itself. The bug is then
  settled: its local verdict stands, an evidence event `ci-later:<commit>` after its `checked:<commit>` records that
  (`ciLaterEvent`, `ciLater`), it isn't read again, and the card says "CI ran on a later commit, so this bug's local
  result stands." (`BUG_CHECKS_COPY.ciLater`). CI's verdict on the later commit is never taken for the bug's, so its
  failure there reopens nothing: it may be that commit's own fault. Rejected: reading the later commit's CI as the
  bug's (it blames the bug for code it doesn't have); reading it again for ever (it costs calls on every interval for
  a verdict that can't come).
- **A local verdict is provisional in CI mode** (the user's decision: run locally until a PR includes the commit, then
  use CI; PR #140 re-review). Where checks run in CI, a verdict recorded on this computer stands only until CI can speak
  for the same code: the bug stays on the PR interval, and once a PR includes the own commit and CI has finished on it
  (or on a later same-code commit), CI's verdict replaces the local one. Verified, failed and Proven then follow CI. The
  card records whose verdict it shows: the evidence event `ci:<commit>` follows `checked:<commit>` when the verdict is
  CI's (`ciEvent`, `ciVerdict`), and a later `checked:` resets it. The Checks section shows the command that ran (CI or
  the check command) and its `where` line.
- **A settled bug isn't read again.** CI's verdict for the own commit settles it: neither the interval nor a card
  commit reads GitHub or runs anything for it again, unless the user asks (Run checks). Two cases are read again on the
  interval: a failing CI verdict (its checks may be re-run on GitHub), and a passing one whose test report wasn't read
  yet while a linked criterion isn't proven at the own commit. A local verdict where checks run locally
  (`checksWhere: local`) is settled the same way, and so is one CI ran on a later commit only (`ci-later:`).
- **What waits on CI is read from the card** (`waitsOnCi`, server `bug-plan.ts`), so a Featra started again reads it
  too: a local verdict in CI mode, a CI failure, and a CI pass with a linked criterion unproven at the own commit (its
  report is read once after a restart, until a read gives a verdict: one that couldn't reach GitHub doesn't use it up).
  Kept in memory only: that CI was read this run, and a commit just read whose report wasn't ready (read again on the
  interval).
- **The report is read until it is ready.** A passing commit is Verified at once; while CI's test report for it is
  still running the card says so ("isn't ready yet"), and when it can't be read it says that instead; the commit is
  read again on the interval until its report has been read. Until then the earlier proof stands. A commit CI has no
  runs for has no report to wait for: the card says so, and it is settled. The report is read for the commit CI
  reported on: the nearest same-code commit CI finished on, or, when it finished on none, the nearest one it is still
  running on (`reportingOf`).
- **A bug Done on a local pass is reopened when CI then fails it** (the user's decision, "Reopen it", PR #140
  re-review). CI's failure for the commit it was Done on moves it back to the last stage before Done (Acceptance,
  `stageCeiling`), withdraws Verified and its Accept, and records a `reopened` event by system with the reason "CI
  failed after it was done." (`reopensBug`, `reopenedBug`, applied by `withCheckEvidence`). Its card then shows the
  failed checks and their next steps as any bug's in review does, and its feature's approval waits on it again. With
  acceptance on it needs the user's Accept again once fixed; with acceptance off a later pass (CI's) takes it back to
  Done. A local failure never reopens a Done bug: nothing runs locally for one. The feature's own Accept isn't
  withdrawn when one of its bugs reopens: the feature's merge waits on the bug again, as for any unfinished item, and
  the user's Accept of the feature stands.
- **A Done bug is read from CI only while it can matter** (PR #140 re-review). It is read for the commit it was checked
  at only where checks run in CI as resolved (config, else what Featra found about GitHub), only while its feature is
  open (a feature card on that branch, not Done, cancelled or merged: `inOpenFeature`, server `bug-open.ts`; nor its
  PR merged on GitHub, which the read itself gives, before Featra records the merge: the fix can't go into that branch
  any more), and only until CI gives a finished verdict on that code, or on a later commit only (`doneWaitsOnCi`): a
  pass settles it (the `ci:` event at the own commit, so a restart doesn't read it again), a failure reopens it, and CI
  on a later commit only settles it with its local verdict (`ci-later:`). A commit GitHub doesn't have yet (HTTP 422),
  or one CI hasn't reported on yet, means only "not yet": the bug is read again on the PR interval, so a bug done
  before its fix is pushed is still reopened when CI then fails it. The cost an interval, until settled: one
  `commits/<sha>/pulls` call while GitHub doesn't have the commit or no PR includes it; once one does,
  1 + 2×(1+k) calls, k being the later commits and PR heads with its code (check runs and statuses, a page each, for the own commit
  and each of them), and 2 more for each PR head with other code while CI reported on none of those. While the feature's PR
  has merged on GitHub (and no PR from its branch is open again), each such bug costs one `pulls` call an interval and
  is never read nor reopened; merging or finishing the feature in Featra ends it. So a project switched from local to CI doesn't start reading its old Done bugs, and a bug whose feature merged
  is never reopened. Where checks run locally, Run checks on a Done bug says why nothing ran ("That bug is done, so its
  checks don't run again.").
- Before either, a Verified whose checked commit isn't the own commit any more is withdrawn by system, so a bug isn't
  Verified for code it no longer is while its checks re-run.

**Where the evidence is recorded.** On the bug's owner copy, in the card lane, as every check's evidence (ADR 0004):

- Where the branch is checked out, the card is written there, not committed, as for a story.
- Where no checkout has it, by one commit of the card alone, `<id>: checks recorded`, on the branch's tip
  (`commitCardOn`, `bare`), which changes only cards and so leaves the own commit where it was.
- A result is dropped when the own commit isn't the one checked any more (the branch moved past it meanwhile), as a
  story's is when its tip moved.

**Done.** A bug Verified and accepted moves to Done on its own (`settleDone`, as for a story), whichever came last: the
Accept, or the record of its checks passing. Proven is shown on the ladder and asked for as a gap, as for a story, not
an extra gate: a story's Done doesn't wait for Proven either (`checkTransition`), and a bug's rules match a story's.
With acceptance off (`requireAccept: false`) a Verified bug moves to Done without Accept: a story then merges without
one (ADR 0067), and a bug has no merge, so Verified is what settles it. At Accept, a Verified already behind the own
commit is withdrawn before the Accept; a knowledge commit the Accept makes moves the own commit, so Verified is
withdrawn after it and the checks run again; an Accept with no knowledge changes only the card, so Verified stands
and the bug is Done at once.

**On the card.** A bug's checks show as a story's do (the Checks section, the evidence gaps, Run checks), and a failed
check gives it the same next steps, but Send back, which a bug doesn't have (STORY-98). A bug's card that can't be
edited where it is still offers Run checks (its checks don't write into a checkout) and, where it applies, Accept.

**Knowledge.** A bug is finished once it is in a done stage, which only the card on its branch can be (it has no
worktree), so changes it handed in for the Inbox become an Inbox item then (`finishedWork`), and its card stops
counting them as waiting. Where its branch is checked out, the bug's evidence and its move to Done are written to the
card there and not committed, as a story's are; Approve and Dismiss in the Inbox then refuse it as edited until that
card is committed, as for any card with changes there (STORY-99). Committing it is the user's or the Dev Lead's, as for
a story in its worktree; Featra doesn't commit into a checkout. CI's verdict on a Done bug (and its reopening) is
written the same way: only while its feature is open, so a feature merged into the main checkout never gets a card
changed there; where an open feature's branch is checked out (the main checkout among them), that card is left
changed, uncommitted, as any bug's evidence there is.

**Temporary checkouts.** The bug checks' checkouts (`featra-bug-checks-*`) and the feature checks'
(`featra-feature-checks-*`) that a quit left behind are removed when their project opens, by one sweep
(`createCheckoutSweep`). The Browser pane's feature preview checkouts (`featra-feature-preview-*`, ADR 0047) go by the
same rule and code, in a sweep of their own that a preview start in the project waits for (BUG-64). Two Featra processes may share a repository, so only checkouts clearly abandoned go: beside
each is a file naming the process that made it (`<folder>.owner`), and a checkout goes when that process has ended, or
when it is older than a day (well past any check run, and past a process id used again). One with no owner file goes
on age alone. One this run made and still uses is left alone. A preview can stay open longer than a day: another
running Featra's preview checkout that old is taken as left behind too, the price of not trusting a process id that
old.

**A branch deleted.** A bug whose branch is gone (its card with it) says so on Run checks, and what its card showed of
its checks is forgotten. A bug whose card left a branch that is still there isn't in review, and says so. After a
restart the branch is unknown (the card that named it is gone with it), so Run checks then says only that the bug
isn't in review.

**A busy ref.** Writing a branch where no checkout has it (`update-ref <new> <old>`, or the fast-forward where one
does) is run once and retried up to 20 times, 100 ms apart (`runPatiently` and `LOCK_WAITS` in server `git-run.ts`,
which every git that moves a ref goes through since BUG-34), when git couldn't take the ref's lock, as when another git
process holds it for a moment on Windows. A lock still held after that is said as "Git is busy" (BUG-34), not as busy.
A branch that moved meanwhile isn't retried: that answer stands (busy), and the lane's caller reads the branch again.

## Consequences

- A feature with a bug in it can finish: the bug reaches Done once checked and accepted, so the feature's approval and
  the bug's Inbox item are no longer held by it.
- A story merging into the feature re-runs the checks of its bugs in review. A bug Done isn't checked again on this
  computer.
- Featra's record commits sit on top of the commit they are for; the branch tip and the checked commit differ by cards
  only.
- In CI mode a bug is verified from GitHub only once a PR has its own commit and CI has reported on that code; until
  then its checks run on this computer, so a bug is never held waiting for CI. Whether Featra should push the branch
  or open the feature's PR earlier is open.
- A check of a bug in CI mode costs 1 + 2×(1+k) `gh api` calls an interval while a PR includes its commit and it is
  unsettled (more when its checks run to further pages, 2 more a PR head with other code), one while no PR does, and
  none once settled. A bug checked locally in CI mode stays unsettled until CI speaks for its code or is known never
  to (CI finished on a later commit only). Where CI never runs at all on a PR that includes it, it is read on every
  interval while it is in review or its feature is open.
- A bug Done on a local pass can leave Done again when CI fails it, until its feature is merged or Done; after that
  CI isn't read for it at all.
