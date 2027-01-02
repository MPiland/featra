---
id: BUG-157
type: bug
title: A feature can disappear when another program removes its worktree
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2027-01-01T15:30:00Z
history:
  - at: 2027-01-01T15:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2027-01-02T10:43:40Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2027-01-02T10:43:40Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** A feature and its stories can disappear from Work and UAT when another program, such as an agent in a
terminal, removes the feature's worktree just as Featra reads the project. There is no error, and nothing brings them back
by itself: they stay away until the next commit, branch or checkout in the project, or until Featra is restarted. While the
feature is away its UAT stands still, so no Tester starts. Nothing is lost in git.

It was seen on macOS. On Windows and Linux it takes a file change that the system doesn't report. In a large worktree the
feature also goes for a second or so on every system, as git deletes the files before it forgets the worktree.

## Acceptance criteria

- [x] When another program removes a feature's worktree, the feature and its stories stay, or come back by themselves, without a commit or a restart
- [x] The same holds when the system loses the report of the removal, on Windows, macOS and Linux
- [x] A card its owner really deleted still goes, and stays gone, except when none of a branch's cards are left in its folder: those stay, read-only, until that is committed
- [x] The feature doesn't go for a moment either while a large worktree is being removed
- [x] A worktree's folder that stays missing has git read once more, not again and again, and its cards stay as last committed
- [x] Those cards keep what they say, in Work, the UAT view, an open run and an open review. They offer nothing that writes, say which folder is missing and what to do, and still open their evidence
- [x] Featra doesn't act on an older copy of those cards, and an agent that still runs can be stopped
- [x] A feature isn't approved, merged to main or given a Tester while an unfinished story's folder, or the files in it, is missing, and the refusal names the folder. A story that is surely finished doesn't hold it up
- [x] Stop ends the agent of a story whose card file is broken, and says that the card couldn't be marked
- [x] A regression test fails before each fix

## Tasks

## Notes

- Found by CI run 53098941626 (PR #214, E2E on macOS): `uat-failure.spec.ts` timed out, as it went on seeing the old run as
  failed. The same test passed on macOS in run 53089980698, and on Windows and Linux in the failed run. PR #214 changes
  nothing that reads or watches the project.
- Timeline (UTC, from the run's trace): 06:23:46.475 the story is open again. 46.994 to 47.112 the test adds a worktree of
  the feature's branch, commits in it and removes it. 47.123 the last list the page gets: the feature and its story are
  gone. Nothing more in the 52 seconds until the timeout.
- Proven: that list, and the way to it in the code. A scan asked git, which still listed the worktree, then read the cards
  from its folder, which was gone. It took them as deleted there (`work-scan.ts`) and hid main's copy too. The scans after
  it went by git's old answer. With a stand-in for macOS's file watching, real git and the real scanner, the list stays so.
- Inferred: why nobody heard that git's list changed. All file watchers on macOS share one stream, and starting or ending
  one drops what it had not reported yet. Featra allowed for that only for a recursive watcher (BUG-44). Since BUG-116 it
  starts one that isn't recursive, on the parent of a missing folder. A report that macOS itself lost would look the same.
- Fixed in four parts (ADR 0016):
  - Where watchers share a stream, a scan that starts or ends any of them is followed by one that asks git.
  - A scan that newly misses a worktree's folder, or a card that its last commit has, waits 50 ms and asks git once more
    before anyone hears it, until nothing more goes missing. What is missing then is settled, so git isn't asked again.
  - A worktree that has lost all the cards of its last commit is taken as on its way out. They are shown from that commit
    until git forgets the worktree or the files are back. Nothing writes them, and nothing acts on an older copy instead:
    Start and the like refuse with the folder's message.
  - A card whose owner's copy can't be read offers nothing, in the card, the list or the board. That is decided in one
    place, and also holds for a card whose file is broken (BUG-24), which still offered Start, Abandon and Run checks.
- Found in review: a story whose folder or files were missing no longer counted as one of its feature's, so the feature
  could be approved, merged and marked Done, and a Tester started. Before this change that happened only on a branch named
  after the story, as Featra's own are. Such a story now counts as unfinished unless git is certain that it ended, which
  ADR 0016 defines. Create PR also keeps its card, and its chat still tells who leads the feature.
- Found in review: with an invalid card file, Stop said that the story had no agent, and the agent ran on.
- The log now has one line when a worktree's folder is missing though git lists it.
- Measured with real file watchers on Windows, as it is there and with the rules for macOS: opening, a card edit, a commit,
  and adding and removing a worktree scan exactly as often as before. A card deleted without a commit costs one more read
  of git. So does a folder that goes missing, two with the rules for macOS.
- Measured with a real `git worktree remove --force` of 6,000 files, which took 1.2 to 1.3 s: the old code said the list was
  empty from 0.4 s until 1.5 s. Now the feature stays, only shown from 0.7 s until 1.5 s.
- Decided: while the folder is missing, Work has no problem line, as a test of BUG-25 wants none there. The feature's row
  says "Folder missing", or "Files missing" when the folder is there without its files, and the card names the folder.
- Decided: Stop stays while the folder is missing. It ends the agent, and says that the card couldn't be marked Stopped.
- Settling has no time limit: 12 worktrees removed one after another held the list for 7 s, with the older list on screen.
- Known limit: on macOS the stream is shared by every open project, so opening one can drop a report of another. The second
  part covers a removed worktree at that project's next scan; a commit dropped that way is seen at the next change in git.
- Known limit: when every report is lost, nothing starts a scan, so an older list stays until the next one.
- Known limit: a card deleted without a commit is shown again if its whole folder then goes missing, as Featra keeps no
  memory of the files it saw. Edits not committed aren't shown then either.
- Known limit: when all the cards of a branch are deleted without a commit, as the only one it has, they stay, only shown,
  until that is committed. Renaming every card in a worktree at once reads as "Files missing" in the same way.
- Known limit: if every report of the end of a slow removal is lost, the cards stay only shown until the next scan.
- Known limit: whether a story whose folder is missing has ended goes by its card alone. When its last commit says In
  Progress, the feature has it merged, and a later commit has only code, Approve goes on, where with the folder there it is
  refused. Comparing the branch's last commit instead would hold up every story merged by squash.
- Found in review: a new bug or a drafted story could get the ID of a card whose folder is missing. Filing a bug then
  failed. Those IDs now count as taken, and a bug said to come from such a card names the folder.
- Not checked on a real Mac.
- Tests, by criterion. Each criterion has tests that failed on the old code or on the first version of this fix:
  - 1 and 2: `work-watch-removed.test.ts`, "a feature whose worktree another program removed, its report lost on" Windows,
    Linux and macOS, and "a commit whose report macOS drops". `work-watch-settled.test.ts`, "a worktree that goes while
    Featra looks again".
  - 3: `work-watch-removed.test.ts`, "a card its owner really deleted", on all three.
  - 4: `work-watch-settled.test.ts`, "a worktree whose files go before git forgets it, as in a large one".
  - 5: `work-watch-removed.test.ts`, "a worktree's folder that stays missing".
  - 6: `lost-worktree-cards.test.ts`, `lost-worktree-views.test.ts`, `unread-offers.test.ts` (each offer once readable,
    once not) and, for the window, `unread-card.test.tsx` and `unread-views.test.tsx`.
  - 7: `lost-worktree-acts.test.ts`, `story-stop-folder.test.ts` and, for the window, `unread-card.test.tsx`.
  - 8: `lost-story-end.test.ts` (Approve, and a PR merged on GitHub), `lost-story-uat.test.ts` (the Tester's start, and what
    the run and the Tester ask, and a failure already filed as a bug), `lost-story-kept.test.ts`
    and `lost-worktree-views.test.ts`, "a feature with an unfinished story whose own folder is missing".
  - IDs of cards whose folder is missing: `lost-story-kept.test.ts`, "files a bug under an ID of its own", and
    `draft-writer.test.ts`, "gives no story the ID of one whose worktree's folder is missing".
  - 9: `story-stop-folder.test.ts`, "Stop ends the turn of a story whose card is broken".
  - 10: with the first version's code, 41 of the 56 tests in the first files fail. Without the 50 ms wait, or with the macOS
    rule for recursive watchers only, one fails each.
