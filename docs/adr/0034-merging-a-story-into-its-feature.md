# 0034 — Merging a story into its feature

Date: 2026-11-12 · Status: proposed

## Context

A story is built in its own worktree and branch (ADR 0025), checked locally or in CI (ADR 0031), and has a PR when
GitHub is usable (ADR 0032). Its work then has to reach the feature branch. Accept gates Done, not the merge: a story can
be Verified and merged before the user accepts it. A merge must never lose work, never rewrite history, and never happen
on its own unless auto-merge is on. The card is owned by its worktree while the worktree exists (ADR 0002), so the merge also moves ownership.

## Decision

- **The user merges, or auto-merge when it's on.** (Amended 2026-11-16, STORY-59.) With the Workflow setting
  `autoMerge` on (the project's own value, else the app default, else on), a story that is Verified, with every
  criterion proven at the commit Merge would merge (`proven:<n>@<commit>`; proof recorded without a commit doesn't
  count), under an active feature (not Cancelled, Done or merged to main), whose owner copy can be read and that Merge
  would take, merges on its own through the same merge, by `system`, without Accept. Each project's stories are looked
  at when it opens, whenever a scan changes which could merge, when a chat changes, and when the app's settings are
  saved. A story whose session is running or waiting is passed over until it is idle. Stories of one feature merge one
  at a time. A story is tried once for each head, checked commit and feature tip. The Dev Lead that started the story
  is told it merged. With the setting off, nothing merges on its own. Merge by hand is unchanged. (Amended 2026-11-16,
  STORY-61.) A started story the user holds (**Hold**, a toggle on its card pane and Work row while auto-merge is on;
  each turn is a `held` event in its history, by `user`) never merges on its own. Merge by hand still works on it. Let
  go, it is among the stories auto-merge picks again, so a story already Verified and Proven merges. Auto-merge's try
  reads Hold again after the merge's own scan (in the card lane, locally). A story held while the try waited is refused
  there, as a race and not a `StoryRefusal`: it is logged, not recorded on the card or told. A settings save looks
  again only at projects whose setting in effect changed.
- **An automatic merge that fails.** (Amended 2026-11-16, STORY-60 and its review.) It fails the way Merge does: on a
  conflict nothing merges, the story goes back to its first active stage and its session gets the files. A merge's
  error carries a kind (`StoryRefusal`), never matched by its copy. Only a refusal that is the story's own at its
  commit counts: a conflict (or one GitHub can't name the files of), work left uncommitted, no PR, a closed PR, or
  GitHub refusing the merge. That is told to the Dev Lead as a `not merged` notice with the reason, and recorded on
  the card as a `not-merged` history event by `system` (from: the commit tried, and for a conflict `@` the feature
  branch's tip; to: the reason). It stands until the checks settle on another commit (a new `checked:`) or the story
  merges, and a conflict only while the feature branch's tip also stays where it was; a move between stages doesn't
  clear it. While it stands the card pane and the story's session show it, and the story isn't tried again there,
  after a restart too. Nothing is recorded when the story's commit is unknown or the write fails: it is then tried
  again after a restart. Any other refusal (a race with its session or a Merge by hand, a story moved or merged
  meanwhile, GitHub or CI that can't be read, the feature branch moving) is logged; nothing is told or recorded, and
  the story is looked at again. An error that isn't a refusal is a bug, and is only logged.
  A folder without files of the story's last commit may be only partly back after it was away (amended 2026-12-28,
  BUG-118). Such a merge waits, as for a folder in the middle of a rebase: the Dev Lead is told once, and it is tried
  again on a timer. When the same files are still missing after three tries on it, someone may have deleted them, so the
  card says which (`not-merged` from `<commit>@waiting`). That doesn't stop the next try, and a `not-merged` to null takes
  it off at the next try once the files are back; with auto-merge off, the story held or its session working, it stays
  until then. Right after a wait for the folder, other uncommitted changes wait for one more try too, as the last file
  may be half written. (Amended 2026-12-29, BUG-127.) A try refused before it looked at the folder, as by a Stop, changes
  none of this: the wait goes on and the card keeps what it says, until a try has seen every file there. Nor does a hold
  by the user, though a held story isn't tried (amended 2026-12-30, BUG-141).
- **Merge, by hand.** Merge is offered in the story's card pane, Work row and session when it is Verified, from
  review on (or Done), with a live worktree, and not merged yet. The Dev Lead can only ask with `request_merge`: an
  approval card in its chat and the Inbox, with Merge and Decline. The call answers once the user is asked. How it ends
  (declined, merged, or not merged and why) reaches the Dev Lead as a notice. A story session can't ask.
- **A merge commit, never squash, rebase or force.** With GitHub usable the story's PR is merged:
  `gh pr merge --merge --match-head-commit <tip>`, so GitHub merges only the head Featra checked. A story with no PR is
  refused. In local mode (only with checks here and no PR, ADR 0074) Featra makes the merge commit itself with `git merge-tree --write-tree` and `commit-tree`
  (parents: the feature branch, then the story branch), with the merged card in it. It then moves the feature branch by a
  fast-forward where it is checked out, or by `update-ref` with the old value where it isn't. No checkout is touched
  mid-merge.
- **Verified for the current head.** On GitHub the PR's head must be the story branch's tip. With local checks, the
  commit the checks last settled on must be the tip too. Checks still running, or settled on an older commit, refuse.
  With checks on CI, Merge reads the PR's checks again for that head, and they must pass: the PR poller's last read
  may be for an older commit.
- **The checked commit is on the card.** Each time the checks settle on a new commit, the card's evidence records
  `checked:<commit>` by `system` (ADR 0004's history, next to `verified`). The checks' own memory comes first; after a
  restart, the card's commit stands in for it. Merge works when the tip is that commit and refuses otherwise. A commit
  Featra only saw on start is never taken as checked. A verdict with no known commit records a bare `checked:`, so
  an older commit never stands beside a newer verdict. A pass from CI names its commit too, with `ci:<commit>` after it
  (BUG-128). It is no run on this computer, so a merge checked here still asks for one. The stored commit
  has the same trust as `verified`: both are card history written by `system`, and Merge takes the card's word for them.
- **Nothing is lost.** The story's worktree must have no uncommitted changes except its own card, and its session must
  not be running or queued. Both refuse with one sentence naming the problem. While a story merges, a message to its
  session and Resume are refused, so no turn starts mid-merge. Once the session has ended, the worktree is checked
  again: with anything uncommitted besides the card, the worktree and its branch stay and the user is told. This also
  covers a PR merged on GitHub outside Featra, where nothing was checked before. `git worktree remove --force` only
  ever discards the card, which the feature branch has.
- **An unfinished folder isn't merged.** (Amended 2026-12-26, BUG-98; the user's decision.) While the story's folder has
  an unfinished rebase, merge, cherry-pick, revert, `git am` or bisect, every merge of it is refused with what to finish,
  also when git lists the folder on no branch. If that can't be read, it is refused too. Auto-merge waits and tries
  again on a timer, as nothing watched changes. The Dev Lead is told once for each reason and commit; it isn't a
  `StoryRefusal`, so it isn't recorded on the card. (Amended 2026-12-26, BUG-100.) A rebase takes the folder off the
  story's branch, so the scan can't read the card there. Auto-merge then tries the story as it last picked it, which is
  refused with the reason. What was told is forgotten when the story stops being ready, so if it is ready again at the same commit,
  the Dev Lead is told the same reason again.
- **A missing folder is named.** (Amended 2026-12-26, BUG-102.) Git keeps a worktree whose folder was deleted, or whose
  drive is away, and its branch stays taken. The merge waits and says which folder is missing and what to do: bring it
  back, or, if it is gone for good, run `git worktree remove` for it, which also drops what is staged or unfinished there.
  Git refuses that for a locked worktree, so the user is then told to run `git worktree unlock` first (BUG-144).
  The path is quoted so that a shell doesn't change it (BUG-107). An agent is told the folder and to ask the user, never
  the command, and Featra never runs it itself. Only a folder that isn't there counts, not one that can't be read. With
  auto-merge on the Dev Lead is told once, for the feature's folder and the story's own. A story merged on GitHub while
  the feature's folder is missing isn't settled yet, and an Inbox item says why. (Amended 2026-12-29, BUG-126.) While the
  feature's folder is missing, auto-merge reads its card as last committed on its branch, and tries its stories only if it
  is active there. A try asks for the story's PR first: one merged already is settled as merged. Any other waits for the
  folder. The Dev Lead is told once that a story merged at a commit, also over restarts, and again only when something else
  is left behind. A PR that was merged before the try is told as merged on GitHub, not on its own, unless Featra had asked
  GitHub to merge it at that commit, also before a restart (amended 2026-12-30, BUG-143).
- **An emptied feature folder is like a missing one.** (Added 2026-12-30, BUG-142.) When the folder is there but the
  feature's card isn't, though the last commit has it, its stories are tried by that commit and wait. The Dev Lead is told
  once which folder is missing files, and to ask the user to put them back. When the card in that commit can't be read
  either, the notice names it too (BUG-143): the stories then wait, unless another copy has the feature done or cancelled.
- **What was ready is kept over a restart.** (Amended 2026-12-28, BUG-123.) That a story was ready is in its card in its
  folder, usually not committed, so it can't be read while that folder is missing or in the middle of a rebase.
  Featra keeps the stories it last saw ready in `<dataDir>/auto-merge.json`, by `projectKey`: `id`, `into`, `head` and
  the length of the card's history, and, for a story that merged but can't settle yet, `merged`: what the Dev Lead was told
  is left of it (BUG-126). It is written only when that changes, or when the last write
  failed. A missing or damaged file means none. After a restart those stories are tried again, so the Dev Lead is told what they wait for. The file never
  lets a story merge: auto-merge's try reads the card and the commit then, and is refused unless the story would still
  merge on its own. A story goes from the file when it merges, stops being ready, was refused at that commit, or no
  branch is at that commit any more; a project's stories go when it is removed from Featra. It also keeps
  what the Dev Lead was told that a story waits for at a commit, so that is told once over restarts too, and whether Featra
  asked GitHub to merge the story there (amended 2026-12-30, BUG-143). What was told of a story stays while the user holds
  it. That Featra asked is forgotten when GitHub clearly refused. Two limits: a story that stopped being ready while Featra
  was closed, whose folder then went missing, is still named, and when GitHub gave no clear answer (a lost connection, a
  timeout, an error of its own, a merge already in progress) and the user then merges that commit by hand, it is told as merged on its own.
- **A merge made here that Featra was closed in the middle of settles at the next start.** (Added 2026-12-31, BUG-137.)
  The feature's branch has the story as merged then, while the story's folder and branch are still there. Auto-merge's
  first look settles it, also when auto-merge is off: then it settles only what is merged already, merges nothing, and
  tells the Dev Lead nothing. A story put on hold since stays until the user clicks Merge again.
  Closing waits only for what a merge does on this computer, whoever made it: the merge commit, the card's commit, the
  feature's folder brought up to date, and the story's folder and branch removed (BUG-153). Cut off, git would leave its
  lock behind. None of these begins once Featra closes. GitHub isn't waited for, as its answer can take longer than the
  app gives the server to close; neither are story PRs being opened or read. What GitHub did all the same is found at the
  next start. Limit: when Featra closes as a story's folder is being removed, the story's branch on the remote stays; the
  Inbox says Featra didn't delete it until git here no longer lists it. A clone
  made with `--single-branch` or `--depth` lists no remote branch of a story, so there the note can go while the branch is still
  on GitHub. A feature's merge into its base is waited for the same way.
- **git 2.38 or later.** An older git, whose `merge-tree` has no `--write-tree`, refuses with one sentence.
- **A conflict merges nothing.** The story goes back to the first active stage by `system`, and a Stopped mark is
  cleared. Its session is sent the conflicting files first and the card is recorded after (send-then-record, as Send
  back does). On GitHub the files come from `merge-tree` of the fetched feature branch.
- **After the merge.**
  - The story's session ends for good, and its chat stays as its transcript.
  - The card records `merged` (from the story branch to the feature branch) by `system`, and its status is unchanged.
  - From then on the feature branch's copy owns the card. In local mode it is in the merge commit. After a GitHub merge
    it is a commit on the local feature branch, on top of GitHub's merge, and it is not pushed.
  - The worktree, the local branch and the remote branch are removed. The remote branch goes with
    `git push --delete`, not `gh --delete-branch`, which also changes local checkouts. In local mode it is deleted from
    each remote that has it, only when the feature branch has its tip, and with `--force-with-lease` at that tip. One
    with commits the feature doesn't have stays and is listed, and so is one that can't be reached.
  - Windows doesn't delete a folder in use (BUG-90): git then deletes what it can and lets the worktree go. Featra
    deletes the rest, beginning tries for about 2 seconds (`worktree-remove.ts`), and nothing put there since: anything new or
    changed stops it. The branches don't wait for it, unless git has a new worktree there. A folder still there after
    that stays, and its path is in the list; Featra doesn't come back to it. When git refuses before it
    deletes anything, or can't say, the folder and both branches stay.
  - A repository or another worktree inside the folder, in an ignored folder too, may have work that exists nowhere else
    (BUG-93): files not committed, stashes, an unfinished rebase or merge, commits its records don't show a remote to have
    (`received.ts`). Featra looks right before the removal (`nested-work.ts`), for 10 seconds at most. If there is any, or
    git can't say, or a worktree there is locked, the folder stays whole with both branches, and each place is named. One
    with nothing of its own goes with the folder. Files it ignores and commits only a reflog has aren't counted.
  - The same goes for the story's own rebase or merge that isn't finished, where git can have put changes aside, and for a
    repository with a worktree outside the folder (BUG-98). Refs of a clone whose source is gone aren't believed, whatever
    its remote's URL says now.
  - Anything that can't be removed is listed in one line, and so is how far the local feature branch is ahead of
    GitHub after a GitHub merge.
  - If the feature branch can't take the card commit, nothing changes: the worktree's card isn't written as merged, so
    merging again (or the PR poller) settles it once the user has pulled.
  - A GitHub refusal that isn't a conflict (branch protection, say) is an error, and the story stays where it is. A
    conflict whose files Featra can't find is an error too.
- **Outside merges count.** The PR poller keeps reading a story's PR while it has a worktree and isn't merged, Done
  stories included. A PR merged on GitHub outside Featra settles exactly as a merge Featra made. (Amended 2026-12-26.)
  - **What stayed is an Inbox item** (BUG-94), as there was no click to answer: one for each story, changed in place,
    until the user dismisses it or nothing it says is still so. Two open projects of one repository show it once, under
    the first of them, and a folder whose changes were committed is no longer said to have some (BUG-105). The items are
    in the repository's git directory (`featra/outside-merges.json`), so they outlive a restart and nothing is committed.
    Folders are looked at only while there is an item. A folder that can't be read, or whose drive is away, isn't gone. A
    file that isn't a list of items means no items, and is kept as `outside-merges.json.bad`. When the file can't be read
    or saved, what is new is shown and saved with the next change, and what Featra took away meanwhile stays away. A
    Dismiss that can't be saved is refused, and the item stays.
  - **A PR merged into another branch isn't a merge into the feature** (BUG-104). Someone can change a PR's base on
    GitHub. Unless the feature's branch has the PR's commit all the same, the story stays in its stage with its folder
    and branches, and the Inbox and the card say which branch has the work. GitHub isn't asked for that PR again until a
    restart. The card offers Create PR, in review or once accepted; the PR it opens takes the old one's place. Merge is
    refused, naming the branch, until the feature has the work. Abandon works with its usual warnings and leaves that
    branch alone. Featra opens no second PR by itself. While git can't tell whether the feature has the work, nothing is
    said or settled, and the next read looks again.
  - **A PR open into another branch isn't merged** (BUG-104). Merge and auto-merge read the PR's base first. When it isn't
    the feature's branch they merge nothing and say to change it back on GitHub; when GitHub doesn't give it they wait.
    Auto-merge treats it as a wait, not as the story's own refusal: the Dev Lead is told once, the card records nothing,
    and it merges once the base is back. GitHub can't be told to merge into one branch only, so the PR is read again after
    the merge. One whose base changed in between ends as merged into another branch, as above. The Dev Lead isn't given the
    user's next step: it is told to ask them, after `request_merge` and from auto-merge; the card keeps the user's words.
  - **Asked to merge isn't merged** (BUG-113). Behind a merge queue `gh pr merge` succeeds once the PR is queued. After it,
    the PR must be merged as GitHub has it, or the feature must have the work; else Merge says GitHub hasn't merged it yet,
    auto-merge waits in the log only, and the story settles as one merged outside Featra once GitHub has merged it.
  - **While something unfinished has the folder off its branch, nothing is settled** (BUG-100). Git may hold the card
    there, not committed, and settling would lose it. The same Inbox item says what to finish, and the story settles once
    that is done. An abandoned story has no item.
  - **Merged, and then the project can't be read** (BUG-115). The merge stands, its folder and branch stay, and Merge says
    so. After a merge on GitHub Featra settles it by itself. On this computer the user merges again: the feature's branch
    has the story's last commit and its card as merged, so nothing is merged a second time and only the settling is done.
  - **What isn't said.** After a restart in the middle of a rebase, nothing until it ends: the PR last read isn't known,
    and GitHub isn't asked for it. An item stays until Dismiss if the folder's parent folder was deleted too, or if it
    names a branch on GitHub. What auto-merge's own merge leaves is only in the log when the story has no Dev Lead.

## Consequences

- A merge leaves a real merge commit on the feature branch either way, so the story's history stays intact and
  reviewable.
- The local feature branch is one commit ahead of GitHub after a GitHub merge, until the user pushes it.
- A merged story's card is read-only in Featra unless its feature branch is checked out (ADR 0017).
