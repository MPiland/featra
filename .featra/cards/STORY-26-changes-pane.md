---
id: STORY-26
type: story
title: Changes pane
status: New
parent: FEAT-14
order: 1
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

As a builder, I see what a chat changed in its folder, file by file, without leaving the chat.

## Acceptance criteria

- [ ] Changes opens and closes from the chat's header, from View > Changes and with Ctrl+Shift+D (⇧⌘D on macOS). It takes the card's place on the right, and the Browser pane can stay beside it
- [ ] In a story's chat it lists every file that differs from where the story left its feature's branch, committed or not, new files included, with lines added and removed per file and in total. What others changed on the feature since isn't listed
- [ ] In any other chat it lists the uncommitted changes in the project folder, and says that other chats may use that folder too
- [ ] Choosing a file shows its changes line by line. A binary or very large file says so instead
- [ ] The list follows the agent's work without a click, and keeps the chosen file and the place in it
- [ ] A merged story shows what was merged. A story whose folder isn't made yet, a folder with no changes and changes that can't be read each say so
- [ ] Reading the changes never writes to the repository or makes the agent's git wait

## Tasks

- [ ] The Changes and Environment panes share the right slot with the card; toggles in the chat's header
- [ ] Per-file lists and patches from git, and following the folder while the pane is open
- [ ] The pane, its keyboard use and its states
- [ ] An end-to-end journey: an agent changes a file and the user reads the change

## Notes

- Decided with the user: one of card, Changes or Environment on the right at a time (decisions.md, FEAT-14).
