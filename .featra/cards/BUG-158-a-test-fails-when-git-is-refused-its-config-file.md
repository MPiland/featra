---
id: BUG-158
type: bug
title: "A test fails at random when git is refused its config file"
status: New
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
created: 2027-01-01T20:55:55Z
history:
  - at: 2027-01-01T20:55:55Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** On Windows, a test of closing Featra during a merge failed once in a full check, and passed when its file ran
alone. It asks git again and again whether the story's branch is gone, while Featra deletes that branch. One of those
questions failed:

```text
Error: Command failed: git branch --list featra/story-1-pr
warning: unable to access '.git/config': Permission denied
fatal: unknown error occurred while reading the configuration files
```

- **Proven:** `git branch -D` replaces `.git/config` with a new file.
- **Inferred:** Windows refuses to let another git read the file at the moment it is replaced. 551 reads while branches were
  being deleted in a throwaway repository didn't show it.

**To answer first:** can Featra's own git reads be refused in the same way while a branch is deleted, and would the user see
an error, or would Featra try again?

## Acceptance criteria

- [ ] The question above is answered here, with how it was checked
- [ ] The test passes when git is refused its config file for a moment, and still fails when the branch isn't deleted
- [ ] If the user could see an error, Featra tries again instead, and a regression test fails before that fix

## Tasks

## Notes

- Found in STORY-26's merge of `feature/14-session-panes`. Neither the test nor the merge code it runs was changed there.
- The test: `close-settle.test.ts`, "begins nothing for one that the user merged and waits for GitHub" (BUG-153), in its last
  wait. Its git is `card-repo.ts`'s own, which runs once and doesn't try again.
- Where to look in Featra: `git-run.ts`. `runGitPatiently` tries again after a "Permission denied" that ends a line of git's
  (`FILE_HELD`). `runGit` alone doesn't, and it is what many reads use, the Changes pane's too.
