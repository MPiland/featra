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
- **The commit helper says it committed**, on a channel the watches listen to. One place, and every writer that
  commits through it is covered.

## Decision

When `publish` (merge-git) moves a branch, the update-ref where nobody has it checked out or the fast-forward where
somebody has, it tells `own-commits.ts` the repository's shared git folder before it returns. Every watch of that
repository marks its git as changed, as a git watch event would, so its next scan reads git again and the ones after
reuse it. `commitCardOn` and the merges publish through it, so bug filing, feature changes, the summary, Accept, UAT
and Abandon are all covered.

The channel is one per server process: the writers and the watches are made apart, and the repository's shared git
folder is the key both know. UAT's per-read `git` flag, and `WorkWatches.scan`'s `fresh` option, are removed.

## Consequences

- Git is read once after each of Featra's own commits, and no more often: asking whether a project has UAT on reads no
  git.
- A commit made outside Featra is still heard only by the file watcher, as ADR 0016 says.
- Featra's other ref writes that don't go through `publish`, starting a feature (its branch made by `update-ref`) and a
  story's card committed onto its feature's branch when it starts, don't tell the watches. A read right after them
  still waits on the watcher.
- A test that commits through merge-git in a process with watches open marks those watches too, which only costs a git
  read.
