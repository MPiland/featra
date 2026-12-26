---
id: BUG-99
type: bug
title: Removing a worktree while Featra commits a card in it can delete the card from its branch
status: Done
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
created: 2026-12-26T06:30:00Z
history:
  - at: 2026-12-26T06:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-26T15:47:41Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-26T15:47:41Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

Where a feature's branch is checked out, Featra writes the card's file there and then runs `git commit -- <card>`. Git
commits whatever is on disk at that moment. If the file has just been deleted, git commits its deletion and says that all
went well. Featra takes that as saved, and the card is gone from the branch.

It happens when a user or an agent removes the feature's worktree at the moment Featra saves a card there: a UAT result,
an Accept, the Tester's start, a PR record or a story reopened by a UAT failure. The card is still in the branch's history.

Found in CI on PR #183, which didn't cause it.

## Acceptance criteria

- [x] A card write never commits the card's deletion when the file disappears between the write and the commit
- [x] A card write never commits anything other than the text Featra wrote, also when another program changes the file in between
- [x] A write that loses its folder is refused, and leaves the branch at the commit it was at
- [x] Removing the worktree with real git while Featra commits a card never loses the card from the branch
- [x] Approving a draft gives the same guarantees for the files it commits
- [x] A regression test fails before the fix for each

## Tasks

- [x] Break down when picked up

## Notes

- **Where:** `commitFeature` in `packages/server/src/feature-look.ts`, there since 2026-12-08 (50fbcbc3, STORY-94). Every
  card write named above goes through it. PR #182 and PR #183 change neither it nor the commit code under it (`moveRefs`).
- **Not affected:** a card written to a branch that isn't checked out. That commit is made from Featra's own text
  (`commitCardOn`).
- **Proved with real git and the real `commitFeature`** (Windows, git 2.55):
  - With the card's file, or everything but `.git`, deleted just before the commit, it reports success and the commit
    deletes the card.
  - With `git worktree remove --force` started 0 to 59 ms after the commit began, the card was gone from the branch in 33
    of 120 runs. Each of those reported success.
  - With the file overwritten by another program just before the commit, the other program's text is committed.
  - With the worktree gone before the commit starts, it fails and the branch is safe. The user is then told that Git isn't
    installed, which is wrong.
- **By reading, not reproduced:** Approve in `draft-review.ts` runs `git add -A` and then `git commit -- <files>`, so it can
  commit a deletion or another program's text in the same way.
- **In CI:** run 51903061982 at 55c216b7, E2E (Windows), `uat-failure.spec.ts:27`. The test removes its side worktree while
  the app records the Tester's start.
  - The branch's last commit is that start ("FEAT-2: UAT scenarios being written"), and the card isn't in it: `path
    '.featra/cards/FEAT-2-ship.md' exists on disk, but not in 'feature/2-ship'`.
  - Just after it, the app's log says "Featra moved a ref it couldn't place … not a git repository", so the worktree went
    while the commit ran.
  - **Not proved:** what that commit changed. The run kept no copy of the repository, so its cause is inferred from these
    lines and the probes.
- The spec and its waits are right as they are. They found this.
- **Approve, reproduced:** on the old code it committed another program's text for the feature and for a story, committed
  the deletion of a story git tracks, and left one git didn't track out of the commit.
- **Fix (ADR 0075):** where a branch is checked out, Featra now builds the commit from its own text and moves the branch
  only from the commit it read. `commitFeature` and Approve share it (`checkout-commit.ts`). They were the only two places
  that committed what was on disk.
- **What the user sees:**
  - The card's file or its folder went: nothing is saved, and the message says "… was deleted meanwhile. Try again." or
    "… is gone." (or, halfway through a removal, "… is no longer one of the project's folders."). The Tester's start then tries again on the branch by itself.
  - Another program changed the card: Featra's version is committed, the other one stays as an uncommitted change, and the
    log says so.
  - The card is staged as another version than its file has: the save is refused until it is committed or unstaged.
- **Kept from `git commit`:** hooks, signing (openpgp, ssh and x509), identity, line endings, the user's other staged and
  unstaged changes, and refusing during a merge, rebase, `git am` or cherry-pick.
- **Git version:** with a hook to run, saving a card where its branch is checked out needs git 2.36. Without hooks nothing
  changes.
- **Slower:** a save took about 0.18 s before and 0.60 s now on this Windows PC, or 0.98 s with two hooks (0.25 s before).
- **Race probe on the fix,** `git worktree remove --force` started 0 to 472 ms after the save began: in 120 runs the card
  was never lost. 117 saves were refused with the branch where it was, and 3 were saved whole. An earlier run gave 118 and
  2. On the final code, after the review: 100 refused, 20 saved whole, none lost. On the old code 33 of 120 lost the card.
- **Found in review:** an edit made while Featra read the checkout (about 0.1 s) was overwritten, and a checkout that
  switched branches in that time could be left with Featra's card on the other branch. Featra now looks at both again just
  before it writes, and refuses. A worktree inside the project's folder that lost its `.git` could get the card into the
  project's own index when the branch had the card already; when a card is saved, no git that writes the project's index
  looks for its repository now. Approve still has three that do (`draft-review.ts`, `draft-restore.ts`).
- **Limits:** another program that writes the card between Featra's last look and its write, while one file is written and
  renamed, is still overwritten. If Featra dies halfway, the card can be left staged; nothing is lost. ADR 0075 has the rest.
