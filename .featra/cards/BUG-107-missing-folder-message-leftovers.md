---
id: BUG-107
type: bug
title: "A missing folder's message can have a command that a shell changes, and two places still say only gone"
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
created: 2026-12-26T23:01:42Z
history:
  - at: 2026-12-26T23:01:42Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** Left from BUG-102, which names a worktree's missing folder and the command for one that is gone for
good.

## Acceptance criteria

- [x] The command works as shown for a folder with `$` in its name
- [x] Sending back a draft whose card's folder is missing names the folder
- [x] A session that reports on a card whose folder is missing is told which folder

## Notes

- Found in the review of PR #190. The reviewer reproduced the `$` fault in PowerShell; the other two were found by
  reading.
- `folderMissing` (`folder-missing.ts`) puts the path in double quotes. PowerShell and POSIX shells replace `$name`
  inside them, so the command would name another folder.
- `awayFor` (`card-actions.ts`) gives the message for a card. Sending back a draft and a session's card reports don't ask
  it, and say only that the card is gone.
- Fixed: the path is in single quotes when it has a character that PowerShell, or a POSIX shell, changes inside double
  quotes (`$`, a backtick and a few more). Every other path is written as before. `folder-missing-command.test.ts` runs
  the command from the message in the real shell.
- Limit: `cmd.exe` has no single quotes, so there the command for such a folder doesn't work as shown.
- Sending back a draft gives the same message as saving its card (`draft-send-back.test.ts`).
- An agent's report or knowledge hand-in is told which folder is missing and to ask the user to bring it back
  (`folder-missing-agents.test.ts`). It isn't given the command: it also drops what is staged there, which is the user's
  to decide. This is said before Featra looks at who may report, since the card mostly isn't there to look at.
