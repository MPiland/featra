---
id: STORY-28
type: story
title: Environment pane
status: New
parent: FEAT-14
order: 4
origin: planned
role: developer
agent: claude
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2026-11-05T17:13:05Z
history:
  - at: 2026-11-05T17:13:05Z
    field: status
    from: null
    to: New
    by: user
---

## Description

As a builder, I see where a chat's work stands in git and on GitHub in one pane.

## Acceptance criteria

- [ ] Environment opens and closes from the chat's header, from View > Environment and with Ctrl+Shift+E (⇧⌘E on macOS), in the same place as the card and Changes
- [ ] It shows the chat's folder and branch, how many files aren't committed, and how many commits the branch is ahead and behind: of its feature's branch for a story, of its branch on GitHub otherwise
- [ ] It shows the pull request with its state, its checks and a link to GitHub, or that there is none
- [ ] It has no Commit, Push or Pull. The uncommitted files open Changes, and the folder opens a terminal there
- [ ] What it shows follows the agent's work without a click, and it says when GitHub couldn't be read
- [ ] A merged story and a story whose folder isn't made yet say so

## Tasks

- [ ] Branch, uncommitted files, ahead and behind from the server, reusing the pull request state it has
- [ ] The pane and its states
- [ ] An end-to-end journey: an agent commits, and the pane shows it

## Notes

- Decided with the user: the pane shows the state only. Agents commit and Featra pushes stories; the terminal is there for the rest.
- Background tasks and servers are STORY-102; context use, connected tools and skills are STORY-103. Plugins are FEAT-17.
