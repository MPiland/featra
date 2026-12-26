# 0075 — In a checkout, a card is committed as Featra wrote it, never as the disk has it

Date: 2026-12-26 · Status: proposed

## Context

Where a feature's branch is checked out, Featra wrote the card's file and then ran `git commit -- <card>` (ADR 0063).
Approving a draft did the same for its cards. Git commits what is on disk at that moment. If the worktree was being
removed, git committed the card's deletion and reported success, and the card was gone from the branch. If another program
had just changed the file, its text was committed as Featra's (BUG-99).

A branch that isn't checked out never had this problem: `commitCardOn` builds the commit from Featra's own text.

## Decision

- **Featra builds this commit too** (`checkout-commit.ts`). It reads the checkout first, writes the file, then makes the
  tree in a temporary index from its own text. The branch moves by `update-ref` only if it is still at the commit that
  was read. Nothing needs undoing on a branch. Just before the write, Featra looks again: a file that changed while the
  checkout was read, or a checkout that left the branch, refuses it with nothing written. Both writers use it: `commitFeature` and Approve.
- **The checkout's index takes the card just before the branch moves.** An index another git keeps locked refuses the
  write first.
- **A file that is gone refuses the write**, and so does a folder that is gone. The branch stays where it was, and the
  message names what went. A folder that isn't there is no longer reported as "Git isn't installed".
- **Another program's text stays on disk** as an uncommitted edit, and the log says so. This also holds when the write is
  refused and Featra puts its own edit back.

What `git commit` did for the user is kept:

- **Hooks.** pre-commit, prepare-commit-msg, commit-msg and post-commit run through `git hook run`, from `core.hooksPath`
  or the settings too. A hook that refuses, refuses the write. Files a pre-commit hook stages are committed, and the
  checkout's index takes them too, except one the user has staged as another version.
- **A hook that rewrites a card.** The same card written differently is committed: the two parse to equal cards
  (`same-card.ts`), or, for a file that isn't a card, differ only in line endings and trailing spaces. Any other card
  stays on disk, uncommitted, and the log says so.
- **Signing.** `commit-tree` doesn't read `commit.gpgsign`, so Featra reads it and passes `-S`. Git picks the key and the
  format (openpgp, ssh, x509). A failed signing refuses the write, and so do settings git can't read.
- **The user's own changes.** Other staged and unstaged edits stay as they are. An unstaged edit of the card that Featra
  read goes into its commit, as before (ADR 0002). A card staged as another version than the file has is refused, with
  "… is staged as another version. Commit or unstage it, then try again.": the index is the only place that version is.
- **A merge, rebase, `git am` or cherry-pick in progress** refuses the write. Git itself refuses to begin a merge while the index
  has the card and the branch doesn't.
- **Line endings, filters, identity, dates and HEAD's own log** are git's, as before. The watch hears the commit.

**Git versions.** `git hook run` needs git 2.36, and hooks in the settings need 2.54, which has them. On an older git a
write is refused only when a hook file it would have to run exists. With no hooks, any git Featra ran on before works.

## Consequences

- If Featra dies between the index and the branch, the card is left staged and nothing is lost: the file has it too. The
  next write of that card finds it staged as the file has it, and commits it.
- If the checkout switches branches while Featra writes, the other branch and its index don't get the card.
- It takes seven gits one after another instead of two, plus one for each hook. On the Windows PC this was measured on, a
  write went from about 0.18 s to 0.60 s without hooks, and from 0.25 s to 0.98 s with two. Gits that don't depend on each
  other run at the same time, and what git keeps in a plain file is read from it.
- **Limits, on disk:**
  - Another program that writes or deletes the card between Featra's last look and its own write loses that: Featra's text
    is there afterwards. That is the time to write one temporary file and rename it. No git runs in it. The same goes for
    putting Featra's own edit back.
  - A file deleted after the last look before the branch moves is still committed with Featra's text, and shows as deleted.
- **Limits, in the index:**
  - Another version of the card that the user stages after Featra read the index, outside a merge or rebase, is replaced.
  - If another program keeps `index.lock` while the branch moves and Featra has to put the index back, it can't. The card
    stays staged, and the next save of it says it is staged as another version.
  - A commit the user makes in the moment between the index and the branch takes Featra's staged card along. Featra's own
    write is then refused, as the branch moved.
  - If the checkout switches just before an Approve moves the branch, the draft is committed on its own branch, and its
    cards are left uncommitted on the other one.
- **Limits, for hooks:**
  - A pre-commit hook gets a temporary index, as it does from `git commit -- <card>`. post-commit gets no `GIT_INDEX_FILE`.
  - Hooks don't get `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL` and `GIT_AUTHOR_DATE`.
  - A message a hook changed is cleaned as git does by default. `commit.cleanup` isn't read.

## Alternatives considered

- **`git commit -- <card>`, then check its tree and undo it.** The branch has the bad commit for a moment, a push or
  another commit can come in between, and hooks have run for it.
- **`git commit` with a temporary index.** It commits the right text, but moves whatever branch the checkout is on by
  then, and leaves the checkout's index to be mended afterwards.
- **Not running hooks or signing.** Quicker and simpler, but projects that need signed commits, or check messages, would
  get commits that break their own rules.
