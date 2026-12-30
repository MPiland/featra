---
id: BUG-134
type: bug
title: Merge can be refused over a temporary file of Featra's own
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
created: 2026-12-29T17:30:00Z
history:
  - at: 2026-12-29T17:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-30T01:58:33Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-30T01:58:33Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** Featra saves a card through a temporary file beside it (`.<12 hex digits>.featra-tmp`), which it
then renames. While the save runs, git lists that file as a new one. When Merge looks just then, it is refused because
of changes the user never made. A crash in the middle of a save leaves the file there, and then every try is refused.

## Acceptance criteria

- [x] A temporary file of Featra's, during a save or left by a crash, doesn't stop Merge, automatic merge or Abandon, isn't said to be unsaved work, and doesn't keep a story's folder from being removed
- [x] A file of the user's with a name only like it still counts as their work
- [x] One that was committed and is gone since doesn't stop Merge as a missing file
- [x] An agent's `git add -A` doesn't commit it in a feature or story started from now on: Start adds its exact name to the clone's `.git/info/exclude`, once, and changes no other line there
- [x] When that file can't be written, Featra logs it, and the line doesn't stop Start
- [x] Regression tests fail before the fix

## Tasks

## Notes

- **Found** in the macOS end-to-end run of pull request #203: a merge right after a card was saved was refused with
  "STORY-1 has changes that aren't committed" and the temporary file's name.
- **Cause:** everything that asks git for uncommitted files counted this one. Seen on real git too: `git add -A` stages
  it, a commit then has it, and once the save ends git says that it is missing.
- **Built:** `isTempFile`, beside `writeAtomic`, is the one rule for the name. The two lists of uncommitted files,
  `merge-git.ts` (Merge, automatic merge, Abandon, removing a folder, the Inbox, the base's checkout) and
  `nested-work.ts` (repositories inside a story's folder), leave such files out. `excludeTempFiles` writes the line at
  the start of a feature or story. Applying or discarding a copy (BUG-95) now writes the same exact name; a wider line it
  wrote before stays. Why: ADR 0016, rule 5.
- **Limits:** Start already failed, and still does, when it can't add the provider's own worktree folder to the same
  file. Where git doesn't tell capitals apart (Windows, macOS), its line also hides a file named with capital hex digits.
- **Proof:** `packages/server/test/temp-file-left.test.ts` (9 of its tests fail without the rule) and
  `packages/server/test/temp-file-exclude.test.ts`.
