# 0037 — Accepting a feature and merging it to main

Date: 2026-11-12 · Status: proposed

## Context

A feature is built on its own branch (`feature/<n>-<slug>`, ADR 0024), its stories merge into that branch with
merge commits (ADR 0034), and the branch owns the feature's cards until main has them (ADR 0002). The work then has to
reach main. That is the user's call, made twice: Accept says the feature is what they wanted, and Merge to main says
it can go now. A merge to main must never lose work, never rewrite history, and never happen on its own. Main may move
on while the feature waits, and only an agent working on the feature branch should fix that.

## Decision

- **Accept is the user's, once the feature is finished.** A feature in progress offers Accept once every story and bug
  under it is Done or Cancelled and at least one is Done. Accept records `accepted` in the card's history (as a story's
  Accept does) on the feature branch, by `user`. The feature's Work row then offers Open, which opens its card, where
  Accept and Merge to main are; an active feature that isn't finished has no Open. Accept never sets Done.
- **The feature's PR opens on Accept.** With GitHub usable and the project setting `openFeaturePrs` on (the default),
  Accept pushes the feature branch and opens (or adopts) its PR to main first, then records Accept and the PR in one
  card write. With the setting off, the card offers Create PR. Local mode has no PR. A feature card writes `pr` to its
  frontmatter only once it has one, so other features' files are unchanged.
- **What Merge to main waits on is read fresh.** For each accepted feature the server reads, on the PR interval, on
  window focus, and when the feature branch or main moves: whether main's tip (GitHub's copy when GitHub is usable) is
  in the feature branch's history, whether merging conflicts (`git merge-tree --write-tree`), its PR (none, open or
  closed), whether GitHub's copy of the branch has commits this computer doesn't, and its checks at the commit the
  branch is at. Checks are CI on the PR, or the check command run here in a temporary detached worktree at that commit,
  whose verdict is kept in memory per commit. Merge to main is on only when nothing stops it; otherwise the reason
  shows beside it, in that order of precedence: conflicts, behind main, no PR, PR closed, branch ahead on GitHub, then
  the checks. A PR that merged without the commit the branch is at here comes first of all ("Its PR merged without
  this computer's latest commits."), and a local change in main's checkout that the merge would overwrite comes just
  before the checks. Until the first read the reason is "Checking…". A feature branch that GitHub's copy is behind on
  is pushed, never forced, before the facts are judged, never between judging them and merging.
- **The merge goes ahead only at the commits it was judged at.** Reading the facts returns the feature branch's tip
  and main's tip it judged. Merge to main runs in the card lane and refuses ("The branch X changed…") if either moved
  since; on GitHub it also refuses when the PR's head isn't that tip, and merges with `--match-head-commit` at it.
- **Main moving on goes to the Dev Lead.** When main isn't in the feature branch's history, the Dev Lead leading the
  feature is sent a notice (outcome `behind main`) to merge main into the feature branch with a merge commit, never a
  rebase, naming any conflicting files. It is sent once per main commit. The Dev Lead is the chat that drafted the
  feature, else the Dev Lead that started a story under it. Featra itself never merges main in and never rebases. Merge
  to main then waits for passing checks on the new tip.
- **A merge commit, never squash, rebase or force.** With GitHub usable the feature's PR is merged:
  `gh pr merge --merge --match-head-commit <tip>`, after reading the PR again (merged already, closed, a head that isn't
  the tip, or conflicting each refuse or settle). In local mode (only with checks here and no PR, ADR 0074) Featra makes the merge commit itself with `merge-tree`
  and `commit-tree` (parents: main, then the feature branch), with the Done card in it, and publishes main with git's
  own `merge --ff-only` safety. Main's checkout blocks the merge only with an uncommitted change to a file the merge
  changes (or the feature's card); Featra's own uncommitted card edits elsewhere on main (ADR 0017) don't. That fact is
  read before the button is on, and checked again before `gh pr merge`, so nothing is done when it would be refused.
- **Done only by the merge.** The feature becomes Done by `system`, with `merged` (feature branch to main) and its PR in
  its history. After a GitHub merge the Done card is a commit on local main on top of GitHub's merge commit, and how far
  local main is ahead of GitHub is said. A PR merged on GitHub outside Featra is noticed by the same reads and settles
  the same way, once: a read whose main already has the card Done and merged commits nothing, and a PR merged at a head
  other than the local tip isn't settled at all.
- **Main owns the feature's cards.** Once main has the feature branch's tip and the branch isn't checked out, ownership
  resolves to main for the feature and all its cards; nothing is copied. A checkout of the feature branch keeps its
  cards there until it is switched away, and the merge says so. Feature branches are kept.

## Consequences

- The feature's end needs no new state on disk besides `accepted`, `merged` and `pr` in the card's history and
  frontmatter. Check verdicts are in memory, so a restart runs local checks again.
- Every read of an accepted feature may fetch from GitHub and push its branch (only when GitHub's copy is behind). Reads are limited to accepted features
  and share the PR interval.
- A notice to the Dev Lead is dropped when no Dev Lead can be found for the feature (one drafted before STORY-8 with
  no story sessions); Merge to main still says why it waits.
- A notice names the first three conflicting files, then "and N more"; the Dev Lead finds the full list when it
  merges. A notice counts as sent only once it is posted, so a failed post is tried again on the next read.
- Check verdicts are kept per commit and check command, and each run removes its own worktree however it ends. (Amended
  2026-12-26, BUG-91.) First it makes git forget Featra's own temporary checkouts whose folder is gone. It ran `git
  worktree prune` for that, which also forgot the user's worktrees whose folder was only away.

## Amendment — Approve (STORY-70, 2026-11-23)

- **Accept and Merge to main are one click, Approve, on the feature's review screen.** Approve merges a finished
  feature by the rules above, with the user's `accepted` carried in the Done card, so nothing is committed to the
  feature branch between judging the merge and making it. Approve is off until the feature is finished and nothing
  stops the merge; its reason is the unfinished stories first, then the merge's reasons in the order above.
- **When the merge fails after Approve, the Accept stands:** it is recorded on the feature branch as Accept was, the
  screen says why, and Merge to main is the retry. The feature's card pane no longer has Accept or Merge to main; it
  links to the review screen. One exception (amended 2026-12-14, BUG-63): a merge refused only because the feature's
  checks still run records nothing, neither the Accept nor the kept approval. Running checks are a wait, not a
  verdict, so Approve stays the step and is offered again once they pass. While a run here is under way, the merge's
  facts say the checks are running, whatever was read before it started; Run checks answers once the screen has heard
  so.
- **The feature's PR opens once the feature is finished**, not on Accept, so its CI runs before Approve; Create PR and
  Re-run are offered for a finished feature. The facts above are read for every finished feature, accepted or not.
- **A PR merged on GitHub outside Featra settles only once the user accepted or approved it.** One merged at the
  branch's commit before that waits for Approve, which stays on and says so, and settles it with the Accept. One merged
  by Approve whose Done card couldn't reach main then settles on a later read, with the Accept: the approval is kept
  in the repository's git directory until then, so a restart doesn't lose it. When `gh` fails after GitHub merged, the
  PR is read again and its merge settles. Merge to main, the retry, waits for the stories as Approve does.
- **A feature whose branch someone brought to the base by hand, without a PR, always waits for the user's click** (added
  2026-12-30, BUG-139; it stayed at "Checking…"). The base here or on GitHub has all of the branch's commits, and its card
  there is still in progress. The review screen says so and asks the user to check that the work is still there: part of it
  can be gone again without a sign, and the click can't detect that. Approve then only commits the Done card to the base, with
  the Accept. For a feature the user had accepted, also by passing UAT, Merge to main does the same. This changes on purpose
  what an accepted one did before: it became Done by itself. Only an Approve that was clicked on this, and whose Done card
  couldn't reach the base, settles on a later read; a Merge to main that fails so says to try again. No checks are waited
  for, as with a PR merged on GitHub. A rebased or squashed branch isn't told this way: the base doesn't have its commits.
  GitHub is asked first (`feature-by-hand.ts`), and Approve waits, saying why:
  - while GitHub is needed and can't be used;
  - while GitHub's branch has commits that this computer doesn't;
  - while GitHub's base has the feature Done already: only the base here is behind, and nobody is told to merge it in.

  While the feature has a PR and GitHub's base doesn't have the work, the PR's own rules hold, checks included. Nothing is
  made Done, by a click or by a later read, on a base that doesn't have the branch once it is fetched: GitHub's can be set back.

  Create PR isn't offered while GitHub's base has the branch's commits, as the PR would have nothing in it (added
  2026-12-30, BUG-151). While only the base here has them, it is, also once the feature is Done: the PR is how they get to GitHub's.

- **A feature that is Done on the base while its branch is still checked out says that it merged** (added 2026-12-30,
  BUG-147). Its card on that branch is still in progress, so the review screen offered Approve, off at "Checking…". It now
  shows "Merged to main" and what stays to do, as right after Featra's own merge: switch the project to the base. Is the
  branch open in a folder of its own, where the base can't be open too, it names that folder and says to switch it to
  another branch. Only a Done card on the base says so, not one that is cancelled, not started or gone there.

## Amendment — A PR into another branch (BUG-113, 2026-12-27)

Someone can change the base of a feature's PR on GitHub, so its state alone doesn't say that main has the work.

- **Every read of the PR is judged against the base branch** (`feature-landing.ts`), with the check stories use
  (`whereWent` in `merged-elsewhere.ts`). A PR merged into the base has landed when it has the
  last commit of the feature's work. Otherwise the feature has landed only when the base branch, here or on GitHub, has
  that commit; what the PR says doesn't count.
- **The feature's own card isn't work.** Its last commit of work is the last one that changes anything else, so an Accept
  committed after the merge doesn't keep it from landing.
- **Open and into another branch, it isn't merged** by Merge to main, by Approve or after UAT: each says to change the
  base back. It isn't merged either while GitHub doesn't say its base. The PR is read again after Featra merges it, since
  the base can change in between.
- **Merged into another branch, the feature isn't Done.** Its card and an Inbox item name the branch, and Create PR, on
  the user's click only, opens a PR into the base that replaces the old one. An Accept already given stays.
- **It settles once the base has the work**, however it got there, when the user accepted or approved it (without a PR,
  only after a click, as above). When only the
  feature's card was committed since, as an Accept after a refused Approve is, that commit becomes a parent of the Done
  card's, and none of its files are merged in: the base may have them from a squash, or have changed them since. When the
  base here and on GitHub have diverged, they are merged first. While they conflict, or a local change is in the way, the
  Dev Lead is told so once.
- **Asked to merge isn't merged.** Behind a merge queue `gh pr merge` succeeds once the PR is queued. Unless GitHub then
  says it is merged, or the base has the work, the click is told that GitHub hasn't merged it yet, and the feature settles
  on a later read. An Approve is kept as above and not committed to the branch, also when GitHub took
  the merge and then didn't answer: a commit would change what is queued, or come after what was merged.
- **A queued PR is left alone.** GitHub is asked whether the PR is in its merge queue (`isInMergeQueue`) before Featra
  says the base moved on, and before it asks for the merge. While it is, neither happens: GitHub brings the two together.
- **An accepted feature with an unfinished item isn't settled** (BUG-122). A story can be added after the Accept, and the
  merge on GitHub doesn't ask Featra. The feature stays active and says how many items aren't finished; once they are, it
  is Done.
- **Only the commit that was judged is settled** (BUG-122). The branch's tip is looked at again before the Done card is
  made and once more right before the git command that moves the base. When it moved, nothing is settled and the next read judges it again; a
  click is told that the PR merged without the latest commits.
- **What keeps it from Done is told and logged when it changes**, not at every read, apart from what is said about being
  behind the base. Nobody is told to merge again a feature that Featra settles by itself.
- Commits are compared, not changes: a squash of the other branch into the base isn't recognised.

## Amendment — A feature that main reverted (BUG-124, 2026-12-28)

A PR can be merged into the base and reverted there before Featra marks the feature Done. The base then has the commits in
its history, but not the work.

- **The feature stays open, with its Accept**, until the base has the work again. Its card and an Inbox item say that the
  base reverted it, and the Dev Lead is told once per reverted merge. Merge to main and Approve refuse with that reason (but
  see "Without the record" for Approve). A feature that is already Done isn't looked at again.
- **The files decide, not the commit's message** (`revert-judge.ts`). The base has the work when merging it once more would
  change nothing, and lacks it when taking it out once more would change nothing. Both are certain, for a merge, a squash
  and a rebase alike. Card files don't count.
- **In between, it is a guess.** Later work can touch the same lines, so neither holds. Then the base's own later commits to
  the feature's files are looked at, newest first, for the last one that is certain. When that one lacks the work, or a
  later commit says "This reverts commit" of the merge, the feature only _seems_ reverted, and every message says so. A
  later change that takes out some of the feature's lines is no revert, and doesn't hold it up.
- **Where git can't tell of a commit, the lines do** (`revert-lines.ts`, added 2026-12-30, BUG-138). A changelog line of the
  base right beside the feature's makes every merge conflict, before and after a removal. So for each file the lines that the
  feature added and took out are looked up in what changed since. They are gone when each file is as it was before, or, where
  the file is older than the feature, has lost all of the added lines and got back all that it took out. The base then lacks
  the work, unless the commits that took the lines put most of them elsewhere, however indented, or put others in their
  place: work that was moved, indented or rewritten goes on. For each file its newest such commit counts. The base has the
  work too when none of its lines went and none came back. Lines that only moved, and blank ones, don't count. In between,
  an older commit decides.
- **What was reverted is remembered outside the branch** (`revert-records.ts`, `featra/reverted.json` in the repository's
  git directory): the merge, and the feature's last commit in it. The revert can get into the feature's branch, as when
  someone merges main in, and it takes the feature's card back with it. So nothing on the branch is asked once a revert is
  found: the feature waits until its base has all of the work, or its new PR is open. That the Dev Lead was told is kept
  there too, so a restart doesn't tell it again. The record goes once the feature is Done or Cancelled, once the base has
  the work again, also with later changes to it, and when git doesn't know a commit it names, which is logged.
- **Without the record, the base's history tells** (`forgotten` in `feature-reverted.ts`): the file is lost, or the revert
  got into the branch before Featra saw it. The commit on the base that turned the feature's card active or done brought
  the feature. A merge commit's second parent is what it had; a squash commit is its own, as it has all of the work. Both are
  judged from there, and remembered again. After a fast-forward or a rebase, what the feature had can't be told. Then it only
  _seems_ reverted, when the newest commit since that is clear, by the lines as above, lacks its work (amended 2026-12-30,
  BUG-138: an edit to one of its files, such as to a changelog, hid the removal), or when a commit that says it reverts another put one
  of them back and that never returned (`revert-doubt.ts`). A revert that names one of the feature's own commits by its full
  id says so too, also when the base changed the files in between. Which commits came with the feature is told by its card:
  all up to the last one that changed it, but for a revert. After a fast-forward the feature's files are those of the
  commits that the base and the branch have on the line of both, first those up to the card's last commit. The commits of the
  branch itself aren't judged one by one: it may have dropped a file and written it anew. So a later commit
  on the branch, such as the Accept, or the base's changes to other files never end it: only the work back on the base does,
  or the user who sets the card to Done, but for the limits below. One file alone says nothing: the feature may have tried and
  dropped it. Create PR refuses, and the reason says to revert the revert on the base, or to set the card to Done if there
  was none. Done needs the user's Accept, so the review screen keeps Approve on, also when it only seems reverted and
  GitHub can't be used. The click records the Accept on the feature's branch and merges nothing. The screen then says that
  it is recorded and how to set the card to Done; Featra never does that by itself here. An Accept that can't be recorded
  is an error, and the click leaves nothing behind. That the feature seems reverted isn't remembered, and the Dev Lead isn't
  told.
- **Unclear is never "reverted".** More than 20 such commits (`REVERT_LOOKS`) or a git error leave the feature as it would
  be without this check, with one line in the log.
- **Cost:** only a merged feature whose card isn't Done is looked at. One `git log` first tells whether anything on the
  base after the merge touched the merge's files; when nothing did, it is kept. When each of those files is as it was just
  before the merge, it is reverted, also a renamed or binary one that a merge can't tell. Only else are merges made to
  compare. Each answer is remembered, so a normal scan starts no git process for it. It holds until a commit on the base
  touches the feature's files, so after other commits there a few quick git starts for each such feature are enough. A scan
  asks about all of them at once. The scan and the feature end ask one judge.
- **Create PR brings it back, on the user's click only** (`feature-rejoin.ts`). A second PR of the same branch would lack
  what the base already has in its history. So one commit is added to the branch, with the branch and the base on GitHub as
  parents and the whole feature put back; nothing is rewritten. A plain merge of the base is made only when the branch has
  all of the work: with only some of it, the rest would be missing and nothing would say so. Card files are the base's, but
  for the feature's own and its stories'. The commit isn't pushed when either branch moved on GitHub, and isn't made while
  the branch is checked out with local changes. Its message names the reverted merge (`Reverted-merge:`), so a click after a
  failed attempt to open the PR adds no second one.
- **When files conflict, the branch stays as it is.** Merging the base by hand would bring the revert into the branch alone.
  So Featra makes the same commit, with git's conflict marks in the files that conflict, and keeps it at
  `refs/featra/back/<ID>`. The Dev Lead is told to merge that into the feature's branch and to resolve the marks. Create PR
  goes on from there, and refuses while one of the files still has marks. Git puts none where one side deleted a file, say,
  and keeps one side's whole. The notice names such files with whose they are, and Create PR refuses until a later commit
  changes or names each of them. The ref goes with the record.
- **Taking the prepared commit out again isn't a way back.** The branch would then have the base's history without its files,
  and a merge would delete them there. So Create PR and the merge refuse while a later commit reverts that commit, or took
  out everything it brought (`feature-undone.ts`). When it is merged on GitHub all the same, the feature stays open unless
  the base has its work. A file that came from the base with that commit, and that the base itself put back or deleted since,
  isn't counted: merging the branch deletes nothing there.
- **After that nothing merges by itself**, also not after UAT or a restart: the merge waits for the user's click.
- **When the base is right as it is**, the user clicks Create PR, the Dev Lead then takes the changes out on the feature's
  branch, not by reverting the commit that brought them back, and the user merges that PR. Changes taken out before the
  click don't count as merged: that would look the same as a branch that got the revert. When the revert was in the branch and
  the base got nothing else, taking all of it out is refused as above; there the user sets the card to Done instead.
- **Limits.** Taking only some of the base's files out by hand while resolving deletes them on the base. After a rebase or a
  fast-forward by hand, a revert in someone's own words isn't seen once one of the feature's files is there again, and a
  revert within the feature's own commits can read as one of it. A squash whose revert is followed by a commit that adds one
  of the same files again isn't seen. Undoing Featra's own "PR opened" commit reads as reverted until the next Create PR.
  Without GitHub there is no Create PR: the card and the notice say to revert the revert on the base. There, a
  merge that Featra made has the Done card in it, so reverting that merge opens a Done feature again. The revert of an
  earlier merge than the last is found only through the record. An edit to the base's own active card can stop the
  automatic PR, and can make a feature _seem_ reverted when that same commit also changed work files that were undone
  later. A hand-made rebase whose files came and went can, too. A branch without changes no longer becomes Done by itself.
  Two processes on one git directory overwrite each other's records; the single-instance lock prevents that. A feature
  that was reverted and then brought back with a change, in one commit without git's words for a revert, _seems_ reverted. So
  does one of which a single bad commit was reverted and the rest kept, after a rebase or a fast-forward by hand. There, work
  that was committed after the last commit of the card isn't known as the feature's. After a fast-forward by hand, a healthy
  feature can _seem_ reverted too when the base edits the feature's card and then reverts a change of its own, when the
  feature reverted its own commit after the card's last commit, or when it dropped all that it had up to that commit. One
  that had the base merged into its branch before the fast-forward has the base's own files among its files: taking it
  out in someone's own words isn't seen then. Nor is it when the branch was moved up to the base after that, and its card's
  commits had no files before. Of the later commits on the base that changed the feature's
  files, the newest 20 (`REVERT_LOOKS`) are looked at, so more of them end the doubt about work that was taken out in
  someone's own words. A removal isn't seen when it left something of the feature: the line it added to the changelog, or a
  new file that was emptied or written anew, not deleted. Nor is one that put as many other lines in the place of the
  feature's, or one after the feature's files were moved or its lines rewritten. A feature whose work was replaced by half
  as many lines or fewer, in another place, or bit by bit, can _seem_ reverted though it goes on; so can one of binary
  files alone that were moved, or one merged by a PR whose files were all moved. A feature with a PR that was pushed to the
  base by hand still settles by itself once GitHub marks the PR merged (BUG-113), also on a base without all of its work
  when part of that was taken out before Featra's next read. Nor is a removal seen
  when the feature's card on the base was in progress from the start.
  A base that was set back on GitHub while the one here has the work looks the same as one that wasn't sent yet.
  Such work that comes back with some of its lines changed _seems_ reverted until the user sets the card to Done. A second PR
  that was brought to the base by hand and reverted before Featra reads it can be missed. The Inbox item can say "Create PR brings
  it back." for a short time after the second PR is open. GitHub's Revert button is taken to make an ordinary revert commit;
  it wasn't tried on a real repository.
