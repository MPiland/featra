# 0016 — The Work list from owner copies: index, watching, push frames and stale copies

Date: 2026-11-06 · Status: accepted

## Context

STORY-3 shows the project's epics, features and stories on the Work view. ADR 0002 says each card has one owner: main,
a feature branch, or a story or bug worktree. The list must show each card from its owner only, across every worktree
and branch, and update within 1 s when a card file changes outside the app. An edit made to a copy that is not the
owner's must be flagged, never merged silently.

ADR 0012 decided on a SQLite index that holds only what files and git can rebuild. ADR 0015 defined the protocol as
request and answer only, and said change notifications would need frames that can't be mistaken for an answer.

## Decision

**Where each card is read from.** For every scan, the server collects card copies from these locations:

- main: the worktree that has the base branch checked out, read from disk; if none has it, from git objects;
- each feature branch: its worktree from disk if it has one, otherwise from git objects;
- each other branch that has a worktree: that worktree, from disk.

The pure rules live in work-format (`branch-rules.ts`, `owner-copies.ts`), and the server imports them; it never
re-implements them. Card files from git objects are read through one `cat-file --batch` per scan, which gives the
`.featra/cards` tree of every rev and then the blobs the index lacks (amended 2026-11-08, BUG-6; it was an `ls-tree -z`
per rev, then a `cat-file --batch` per rev).

**Ownership rules.**

1. A branch `feature/<n>` or `feature/<n>-…` belongs to `FEAT-n`. It is merged when no worktree has it checked out and
   its tip is in the base branch. A branch made at base with no commits of its own therefore reads as merged, and its
   cards are main's. That is harmless, and it is tested.
2. A story or bug worktree is matched by the card's `branch:` field first. Otherwise a branch name segment
   `story-<n>` or `bug-<n>` matches when it is followed by `-` or the end of the segment, ignoring case, so `story-2`
   never matches `story-24`. Detached worktrees are ignored. A live worktree is never treated as merged.
3. A **stale copy** is an uncommitted working-tree edit in a location that is not the owner, which differs both from
   that location's HEAD and from the owner's copy. Text compares with CRLF normalised to LF.
4. **Apply to owner** is a field-level three-way apply. The base is the stale location's HEAD, the edit is the stale
   copy, and the target is the owner's copy. Status and parent changes go through `history.ts` at the owner, recorded
   `by: "user"`. A field changed on both sides is a conflict. The apply is refused and touches neither file. After a
   successful apply, the stale copy is restored from git. The owner must be checked out in a worktree; a feature
   branch without one is refused with "Check it out first."
5. **Discard** restores the stale copy from HEAD, or deletes it when HEAD does not have the file. Git writes HEAD's
   version in a temporary folder and a rename puts it in place, so no scan finds the file missing (amended 2026-12-26,
   BUG-95: `git restore --worktree` deletes the file before it writes it). The card's index entry is put there anew, so
   git reads the file rather than go by its size, which line endings change. The temporary folder is in the
   repository's `info/exclude`, so one a crash leaves is never listed or committed.

   **What Featra writes to `info/exclude`** (amended 2026-12-29, BUG-134). Every save goes through a temporary file
   beside the one it replaces, named `.<12 hex digits>.featra-tmp` (ADR 0017). For that moment, and after a crash, git
   listed it as a new file: Merge was refused over it, and an agent's `git add -A` could commit it. So the start of a
   feature or a story, and Discard, add one line with that exact name to the `.git/info/exclude` of the clone. It is
   the clone's own file, so nothing the user commits changes. The line is added once, no other line changes, and when
   the file can't be written that is logged and the work goes on. Stories that already run don't have the line, and git
   lists a file that was once committed whatever the line says, so Featra also leaves these names out of what it counts
   as uncommitted work (`isTempFile`). A name only like it, such as `.notes.featra-tmp`, is the user's file. Start also
   adds the provider's worktree folder there (ADR 0025).

**Index.** `<git-common-dir>/featra/index.sqlite`, shared by every worktree of the repository, through `node:sqlite`.

| Table    | Columns                                                | Holds                                 |
| -------- | ------------------------------------------------------ | ------------------------------------- |
| `meta`   | `key`, `value`                                         | The schema version (`1`)              |
| `blobs`  | `sha`, `text`                                          | Card file text by git blob id         |
| `owners` | `card_id`, `type`, `parent`, `status`, `owner`, `path` | Each card's owner, from the last scan |

`blobs` saves re-reading unchanged files from git objects. `owners` is written after every scan; it is not yet read by
anything, and exists for the agent tools and later views. The index opens with a 2 s busy timeout and
`PRAGMA quick_check`. A file that fails the check, or has another schema version, is deleted with its `-journal`,
`-wal` and `-shm` files and built again. Deleting it loses nothing. Each repository's index stays open from its first
scan until the scanner closes, which waits for the scans in flight. Nothing may scan after that: an ended watch runs
no queued scan (amended 2026-11-08, BUG-6).

**Watching.** A watch on a folder is shared by every listener of that folder. It watches with `fs.watch`:

- the opened folder, for a `.featra` made there (by init);
- each location's folder, for `.featra`, and each `.featra`, recursively;
- the git common dir, for `HEAD`, `packed-refs` and `worktrees` (which comes with the first worktree and goes with the
  last);
- `refs/heads`, recursively;
- `worktrees`, recursively, for `HEAD`, `gitdir` and each worktree's own folder added or removed, so a worktree
  removed is heard.

Events settle for 50 ms, then the server rescans. Rescans run one at a time. The targets are set again after each scan,
so a new worktree or branch is picked up. Listeners hear only a list whose JSON changed. The last listener to stop ends
the watch. After the server applies or discards a copy, or saves a card edit, it rescans at once through the watch
rather than waiting for the events. It also scans through the watch before it acts, so both scans reuse the watch's git
part.

**Rescans reuse git's answers (amended 2026-11-07, BUG-5).** A scan has a git part and a disk part. The git part is the
repository paths, the worktrees, the branches, and the card files of every HEAD and of every location read from git
objects. The disk part is the config and each checked-out `.featra/cards`. A watch keeps the git part of its last scan.
The next rescan runs git again only when one of these happened since:

- an event on a git target: the common dir's `HEAD` or `packed-refs`, `refs/heads`, or `worktrees`;
- a watcher error;
- a failed scan;
- a config whose base branch differs from the one the git part was read for.

Otherwise, a card edit rereads only the files and runs no git. A commit, checkout, branch or worktree change always
moves a ref, a `HEAD` or the worktree list, so it always fires a git target. The flag is taken when a scan starts, so a
git event during a scan marks the one after it.

Why: on Windows under load, each git process takes about 200 ms to start, and over 1.9 s at worst. A scan ran four
serial steps of git, so a card edit took 1.5–2.7 s to reach the list, against the 1 s that STORY-3 promises. The disk
part alone takes a few milliseconds.

**The server's own writes run no extra git (amended 2026-11-08, BUG-6).** Writing a card file and `git restore` move no
ref, `HEAD` or worktree, so the scans around apply, discard and a card edit reuse the watch's git part like any card
edit. They no longer force git as `refresh` did. Apply now runs one git command, the restore, where it ran about nine
in series: 2.1–3.3 s under the full parallel unit run, against the 2 s its socket test allows. A git event already
fired but not yet delivered when the user clicks is the same small window every card edit has. A fresh scan takes
three serial git starts (the paths; the worktrees and branches side by side; one `cat-file --batch`) instead of four.

Since Apply now trusts that rule, it must hold when the watched folders themselves go. Removing a worktree fired no git
target: git deletes `worktrees/<name>` as one folder, and the name filter dropped it. Windows also reports a deleted,
recursively watched folder (that worktree's `.featra`) by its own absolute path, without end. Each of those events
reset the 50 ms settle, so the rescan never ran. Now each worktree's folder, added or removed, counts as a git target. An event that names
the watched folder itself is handled like a watcher error: that watch closes and git is asked again. Tests add and
remove worktrees under a watch, the last one included, and apply and edit through it afterwards.

Four more rules keep the watch sound:

- An event without a file name counts on every target. Node doesn't promise a name.
- A late event or error from a watcher that has already closed leaves the newer watcher under its key alone. When the
  watch ends, every watcher it opened is closed.
- A scan queued before the watch ended doesn't run. It would start after the scanner closed and reopen the card index,
  and an open index can't be deleted on Windows. Nor does one asked for after Featra closed (amended 2026-12-30, BUG-137):
  an action that waited for GitHub meanwhile is refused with "Can't read the project's cards. Featra is closing.", also
  when Featra closed during its scan. `gh` isn't run again from the moment closing begins, also while closing waits for
  something. This is one check, in `work-watch.ts` and `gh-run.ts`, as every action reads the project again before it writes.
- Auto-merge's timed tries ask git again (added 2026-12-30, BUG-129), as the system can lose the report of a change
  without an error. There is a timer only while a story waits, so a project where nothing waits runs no extra git.
- A scan that starts a watcher is followed by one more rescan (amended 2026-11-10, BUG-12). A new watcher hears nothing
  from before it started, so an edit between the scan's read of the files and the watcher starting was heard by nobody,
  and the list stayed stale until some other event. The extra rescan is disk-only (no git event fired) and ends when a
  scan starts no watcher.
- A scan ends the watchers of folders that are not there (amended 2026-12-27, BUG-116). On Linux the watcher of a deleted
  folder gives no error and stays silent once the folder is back. While a working tree's folder is missing, its parent is
  watched for that name only. Its return starts a scan, which starts new watchers and ends the parent's. Linux tells a
  watcher once that its own folder was moved or deleted. That ends the watchers of that tree, as a watcher error does.
- On Linux each folder has a watcher of its own (amended 2026-12-28, BUG-119). Linux has no recursive watcher. Node's
  stand-in watches every file, and hears nothing more of one that was replaced: a card saved to a new file that is
  renamed over it, or a branch, which git replaces at every commit. A folder's watcher names the entry instead, so it
  hears both. A new folder is heard by its parent's, and the scan that follows watches it too. This also costs far less:
  a project with 300 cards and 10 worktrees took 3,448 kernel watches, and takes 57 with branches named like
  `story/1/x`, however many cards it has.

**Asks share scans (amended 2026-11-25, BUG-44).** At start the server's own services each watch every open project
(Needs, PRs, checks, feature ends, auto-merge), then the page asks for its watch, and actions ask for scans of their
own. Each ask used to queue a whole scan behind the others. On a Windows runner the page's first answers waited out
six scans in a row, two of them with git, and missed the e2e tests' 5 s: 5.2–8.5 s for the first `work.watch`, and
5.3 s for a draft's Approve. Now:

- An ask, a new listener's first answer or an action's scan, joins the scan queued and not started yet, if there is
  one, instead of queuing another. That scan still starts after the ask, so the answer has the cards as they are when
  it asks. Joining the scan already running was tried and rejected: that scan may have read the cards before the ask,
  so a view opened right after a write showed the state before it.
- Git's watchers start as soon as a scan knows the repository's paths, before it reads the worktrees, branches and
  cards. That read can't predate them, so the first scan isn't followed by a git rescan; the BUG-12 rescan after it is
  disk-only. Otherwise that git rescan ran behind the first answer, and an Apply right after it waited for it.
- A child of `worktrees` counts when it is added or removed (a `rename`), not on a `change`. Windows reports git
  reading a worktree's folder (`git worktree list`) as a change to that folder, so the scan's own read fired its git
  target. A change to what a worktree holds still comes as its `HEAD` or `gitdir`.
- A git watcher that can't start early (out of handles, say) is tried again after the scan, as any watcher is, and
  marks git as changed when it starts then. One that first starts in a scan that reuses what git said is marked the
  same way, and a rescan that asks git follows it.
- On macOS, Node's recursive watchers share one FSEvents stream, and starting another restarts it, dropping events it
  had not delivered yet. A commit that lands as a scan starts a new worktree's `.featra` watcher lost its `refs/heads`
  event that way, and the list kept the old commit, so a proven story never merged on its own. There, a scan that
  starts a recursive watcher marks git as changed, and the rescan after it asks git. Windows and Linux keep the
  disk-only rescan. Every watcher there is on that stream, also one that isn't recursive, and ending one restarts it
  too. So there a scan that starts or ends any watcher is followed by one that asks git (amended 2027-01-01, BUG-157).
  A scan that finds the same folders starts and ends none, so that ends by itself.

**A worktree without its folder (added 2027-01-01, BUG-157).** Another program can remove a worktree between a scan's
read of git and its read of the folder, and the system can lose the report of it. Git also deletes the files first and
forgets the worktree last, seconds later in a large one. The scan then took the folder's cards as deleted by their owner
and hid every copy, and a rescan went by git's old answer, so a feature stayed away until the next change in git. Now:

- A look that misses a worktree's folder, or a card that the folder's last commit has, is followed by another after 50
  ms, with git asked again, before anyone hears it (`work-watch-settled.ts`). That goes on until a look misses nothing
  that no look before it missed: each folder and card is new once, so it ends, and git was always asked after the last
  one went. What the last settled scan missed too isn't new, so a folder that stays missing, as on a drive that isn't
  connected, has git asked once. There is no time limit: 12 worktrees removed one after another held the list for 7 s,
  while the older list stayed on screen. A look that fails is tried once more; if that fails too, the last settled list
  stays, with the problem.
- A worktree whose folder has none of the cards its last commit has is on its way out, or its folder is missing: its
  owner didn't delete them all (`Collected.lost`). The user sees those cards from that commit (`Scan.shown`) until git
  forgets the worktree or the files are back. One card missing among others was deleted, and goes at once, as does one
  deleted in a commit. The project's own folder doesn't count, as it is open.
- Those cards aren't in `Scan.resolution`, so nothing that writes cards takes them for the owner's. What acts still
  knows that they have an owner whose copy can't be read: it refuses with that folder's message and never acts on an
  older copy, such as the plan's.
- They are `ownerUnread`, as a card whose file can't be read (BUG-24). Such a card keeps all it says, and only its
  offers go: its UAT, checks, PR, design review, proof notes and diffs stay, in the lists, the UAT view, an open run and
  an open review screen, which say why nothing can be done. `buildCardView` and `buildWorkList` leave the offers out in
  one place.
- A story or bug that is only shown still counts for its feature: as unfinished, whatever its last commit says, since
  the folder can have had more. Approve, the merge to main, settling a PR merged on GitHub and the Tester's start all
  wait for it, and name the folder. The cards to ask whether a feature is finished come from one place, `countedCards`.
  It is not counted as unfinished only when git is certain that it ended: its last commit says Cancelled; or the copy on
  the branch it merges into (its feature's, or the base) is Done, has all the history of that last commit, and is merged
  or was Done there too. So a merged story whose folder is away holds nothing up, and one whose card was changed by a
  commit after the merge does.
- Limit: that goes by the card alone. When the last commit of its card says In Progress, the feature has the story
  merged, and a later commit has only code, Approve goes on, where with the folder there it is refused. The branch's
  last commit isn't compared, as after a squash merge it is never in the feature and would hold up every such story.
- The card names the folder and the two ways on, or, when the folder is there without its files, says to put them back.
  The feature's row says "Folder missing" or "Files missing".
- Stop is no such offer: an agent that still runs can be stopped while its folder is missing or its card is broken. The
  card can't be marked Stopped then, and the answer says so. Resume and Start wait for the folder.
- The log names a worktree's folder that is missing once that has settled, once.
- **Limits.** A scan keeps no memory of files it saw before. So when a card was deleted from the folder without a
  commit, and the whole folder then goes missing, that card is shown again, as last committed. Edits not committed
  aren't shown then either. And when every card of a branch is deleted without a commit, as the only one it has, they
  stay, only shown, until that is committed. The same goes for renaming every card in a worktree at once: until that is
  committed, the row says "Files missing".
- **Limit.** The stream on macOS is shared by every open project, and only the project whose watchers changed asks git
  again. Having all of them ask would read git in every project each time one opens.

So a first answer at start waits for the scan running and one more, which reuses git, when no git target fires during
the first scan. A git event then, or a scan that fails or reads a card mid-write and is tried again when that settles
(BUG-24, BUG-25), adds to that. Rescans still run one at a time.

**Protocol additions (ADR 0015).**

| Method             | Params         | Result                                         |
| ------------------ | -------------- | ---------------------------------------------- |
| `work.watch`       | `{ dir }`      | The `WorkList`; the request id names the watch |
| `work.unwatch`     | `{ watch }`    | `null`                                         |
| `work.applyCopy`   | `{ dir, key }` | `{ ok: true }` or `{ ok: false, error }`       |
| `work.discardCopy` | `{ dir, key }` | `{ ok: true }` or `{ ok: false, error }`       |

A **push** is `{ event, watch, data }`, with no `id`, so it can't be mistaken for an answer. The only event is
`work.list`, whose `data` is the new `WorkList`. Pushes stop on `work.unwatch` or when the socket closes, and are held
back while the folder is not in the open-project list. A `work.unwatch` that comes before the watch's answer ends the
watch as it answers (amended 2026-11-25, BUG-44); it used to find nothing, and the watch was kept. One for a request
not in flight is ignored, and one for a watch that fails is forgotten when it answers. A stale copy's
`key` is `<location>|<path>`, built by `copyKey`.

**Client.** `ServerClient.watch` registers the watch id before sending, so a push that beats the answer is routed. When
the socket drops, the listener keeps the last list with the reason, and the watch starts again on a new connection
after 1 s.

**List shape.** The server sends the counts already computed by work-format's rollups (ADR 0003): epics, their features
and the features' stories, each with a tone, filter keys, counts and a segmented bar. Features without an epic go under
a "No epic" group, and stories without a feature under a "No feature" row. Progress is always a count, never a
percentage (ADR 0005).

## Consequences

- The list reads the files every time, and git after each git change. The index is only a cache, so a corrupt or
  deleted index costs one slower scan.
- While Featra removes a worktree, a scan reads the cards that are no longer on disk as they were when the removal began
  (`kept-cards.ts`, BUG-112). Without that, it would take the story's card as deleted.
- **Limit.** A committed edit to a copy that is not the owner's is not flagged. Git surfaces it as a conflict or a
  change when the branches merge.
- **Limit.** A feature branch that has no worktree can't be the target of Apply; the user checks it out first.
- `fs.watch` with `recursive` is native on Windows and macOS. On Linux it isn't used (BUG-119).
- A scan after a git change runs a few git commands per location; a card edit runs none. That is fine for M1's handful
  of worktrees, but a repository with many branches may need the index to remember each tree's id and skip unchanged
  ones.
- The card pane (STORY-4), the board and burn-up (FEAT-7), and PR and CI data (FEAT-6) build on this list. Until FEAT-6
  lands, the PR column shows only the card's own `pr` field.
