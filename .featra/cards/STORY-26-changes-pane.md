---
id: STORY-26
type: story
title: Changes pane
status: Done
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
  - at: 2027-01-02T00:46:30Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2027-01-02T00:46:30Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

As a builder, I see what a chat changed in its folder, file by file, without leaving the chat.

## Acceptance criteria

- [x] Changes opens and closes from the chat's header, from View > Changes and with Ctrl+Shift+D (⇧⌘D on macOS). It takes the card's place on the right, and the Browser pane can stay beside it (test: packages/client/test/components/changes-pane.test.tsx::AC1: opening and closing > opens from the header, shows it is open, and gives the button focus back on closing)
- [x] In a story's chat it lists every file that differs from where the story left its feature's branch, committed or not, new files included, with lines added and removed per file and in total. What others changed on the feature since isn't listed (test: packages/server/test/changes-read.test.ts::a story's folder > leaves out what others changed on the feature since, also once the story takes it in)
- [x] In any other chat it lists the uncommitted changes in the project folder, and says that other chats may use that folder too (test: packages/client/test/components/changes-pane.test.tsx::the list > AC3: says other chats may use the project folder too)
- [x] Choosing a file shows its changes line by line. A binary or very large file says so instead (test: packages/client/test/components/changes-lines.test.tsx::AC4: a file's changes, line by line > shows each line with its number and side, and lets the keyboard scroll them)
- [x] The list follows the agent's work without a click, and keeps the chosen file and the place in it (test: packages/client/test/components/changes-lines.test.tsx::AC5: following the agent > updates the list and the chosen file's lines, and keeps the file and the line at the top)
- [x] A merged story shows what was merged. A story whose folder isn't made yet, a folder with no changes and changes that can't be read each say so (test: packages/server/test/changes-read-merged.test.ts::a merged story > shows every round it was merged in, and nothing that came after)
- [x] Reading the changes never writes to the repository or makes the agent's git wait (test: packages/server/test/changes-read.test.ts::reading > writes nothing to the repository, though the index is out of date, and asks for no lock)

## Tasks

- [x] The Changes and Environment panes share the right slot with the card; toggles in the chat's header
- [x] Per-file lists and patches from git, and following the folder while the pane is open
- [x] The pane, its keyboard use and its states
- [x] An end-to-end journey: an agent changes a file and the user reads the change

## Notes

- Decided with the user: one of card, Changes or Environment on the right at a time (decisions.md, FEAT-14).
- A folder in the middle of a rebase is still listed. A file that can't be read is marked and the rest listed, and repositories inside the folder are named (ADR 0078).
- Limit: while the local feature branch is behind `origin`'s, which the story took in, others' files are listed too (ADR 0078).
