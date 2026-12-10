# 0066 — Featra's own commits make the watch read git again

Date: 2026-12-08 · Status: proposed

## Context

A watched project's rescan reuses what git said last time until a file watcher hears a ref or worktree change (ADR
0016), so a card edit runs no git. Featra commits cards onto a feature branch nobody has checked out with plumbing
(merge-git's `commitCardOn`, then `update-ref`): only a ref moves, and some systems (macOS especially) report that late.
A writer that reads the card again right after such a commit can see the old copy: bug filing's second bug, a dismissal
of the changes just asked, the summary written again, an Approve after the summary, a story just reopened by UAT. The
write is refused as "moved", or acts on the old card.

STORY-95 closed this for UAT only: each UAT read asked the watch for git afresh (`WorkWatches.scan(dir, { git: true })`,
ADR 0064). That ran git on every UAT read, `on(dir)` included, which the app asks whenever it lists a chat's roles or an
agent's tools, and left every other writer with the gap.

Options considered:

- **Each writer asks for git afresh**, as UAT did. Every writer must remember, and reads that follow no commit pay
  for git anyway.
- **Passing the watches to each writer**, so its commit marks them. Every service, and every test world, has to wire
  it; one that forgets keeps the bug with no test to show it.
- **Every git that moves a branch or worktree says so**, through one helper, on a channel the watches listen to. One
  place, and a test that reads the sources fails on a call site that moves one another way.

## Decision

Every git the server runs that moves a branch or a worktree goes through `moveRefs` (`own-commits.ts`): a commit, an
`update-ref` (made, moved or deleted), a fast-forward, a branch deleted, a worktree added, removed or pruned. Once git
succeeds, it tells the channel the repository's shared git folder before it returns. Every watch of that repository
marks its git as changed, as a git watch event would, so its next scan reads git again and the ones after reuse it.

So merge-git's `publish` (bug filing, feature changes, the summary, Accept, UAT, story merges) and its story removal,
Approve's commit, the commit of a feature's card where its branch is checked out, Start's new feature branch, a story's
start (its card onto the feature's branch, its branch and worktree, and their undo), Abandon's branch deletion, and the
temporary checkouts for checks and the preview are all covered. `own-commits-sites.test.ts` reads the server's sources
and fails on any such git run another way.

Pushes and fetches go to remote-tracking refs only, which a scan never reads (it reads local branches, worktrees and
`origin/HEAD`, which Featra never moves), so they don't go through it.

The channel is one per server process: the writers and the watches are made apart, and the repository's shared git
folder is the key both know. UAT's per-read `git` flag, and `WorkWatches.scan`'s `fresh` option, are removed.

## Consequences

- Git is read once after each branch or worktree Featra moves, and no more often: asking whether a project has UAT on
  reads no git.
- A commit made outside Featra, an agent's in its worktree included, is still heard only by the file watcher, as ADR
  0016 says.
- The channel marks the watches; it doesn't rescan them. A writer that scans after its write (most do) gets the new
  state at once; a list nobody rescans shows it at its next scan.
- Each move costs one more git start, to name the repository's shared git folder.
- A test that moves a branch in a process with watches open marks those watches too, which only costs a git read.
