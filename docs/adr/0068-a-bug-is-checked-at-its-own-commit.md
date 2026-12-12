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
something other than cards: the first that is a merge, a root, or changes a file outside `.featra/cards/`
(`ownCommit`, work-format `bug-commit.ts`; read with one `git log --first-parent --name-only`). A commit that changes
only cards (any card, by anyone) is skipped:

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

**Checks apply to a bug** in review or Acceptance, as to a story (`checksApply`). A bug's branch is its owner's
(`branchOf`: the feature's branch, the base branch for a project bug).

- **Locally**, the project's confirmed check command and each linked test run at the own commit in a temporary
  detached checkout (`checkoutAt`, as a feature's checks do: ADR 0037), so no checkout of the user's is touched and a
  branch nobody has checked out can be checked. They run when the bug reaches review and when its branch moves (the
  watch's trigger is its stage and the branch's head), not at startup, as for a story; a bug whose card already records
  a verdict for its own commit isn't run again unless the user asks (Run checks).
- **In CI**, a bug's verdict is everything GitHub reports for its own commit (`gh api` check runs and commit statuses
  on that SHA): all must pass. That is the feature PR's result when the PR's head is that commit, and a push's when CI
  runs on pushes. It is read on the PR interval (and on Run checks), with Proven from CI's test report for that commit
  when the project names one. Featra doesn't push for a bug. Required checks aren't asked for: a bug has no PR whose
  base would say which are required; every check reported must pass, which is stricter.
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
an extra gate. At Accept, a Verified already behind the own commit is withdrawn before the Accept; a knowledge commit
the Accept makes moves the own commit, so Verified is withdrawn after it and the checks run again; an Accept with no
knowledge changes only the card, so Verified stands and the bug is Done at once.

**On the card.** A bug's checks show as a story's do (the Checks section, the evidence gaps, Run checks), and a failed
check gives it the same next steps, but Send back, which a bug doesn't have (STORY-98). A bug's card that can't be
edited where it is still offers Run checks (its checks don't write into a checkout) and, where it applies, Accept.

**Knowledge.** A bug is finished once it is in a done stage, which only the card on its branch can be (it has no
worktree), so changes it handed in for the Inbox become an Inbox item then (`finishedWork`), and its card stops
counting them as waiting.

## Consequences

- A feature with a bug in it can finish: the bug reaches Done once checked and accepted, so the feature's approval and
  the bug's Inbox item are no longer held by it.
- A story merging into the feature re-runs the checks of its bugs in review. A bug Done isn't checked again.
- Featra's record commits sit on top of the commit they are for; the branch tip and the checked commit differ by cards
  only.
- In CI mode a bug is verified only once GitHub has run checks on its own commit. A project whose CI runs only on pull
  requests gets none until a PR has that commit, and the feature's PR is opened only once the feature is finished or
  accepted; the card says CI hasn't reported on the commit yet. Whether Featra should push the branch or open the
  feature's PR earlier is open.
