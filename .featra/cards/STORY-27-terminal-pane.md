---
id: STORY-27
type: story
title: Terminal pane
status: New
parent: FEAT-14
order: 3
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

As a builder, I use terminals in the chat's folder without leaving the chat.

## Acceptance criteria

- [ ] Terminal opens and closes as a strip under the chat, from the chat's header, from View > Terminal and with Ctrl+` (⌃` on macOS). Its height can be changed and is remembered
- [ ] A terminal starts in the chat's folder with the user's own shell. A story whose folder isn't made yet says so
- [ ] Each chat has its own terminals in tabs, which can be added and closed. They keep running while the strip is hidden or another chat is open
- [ ] Keys go to the terminal, Escape and Ctrl+C included; copy and paste work, and Ctrl+` still hides the strip
- [ ] Closing a tab or quitting Featra asks first when something still runs in it. After quitting, nothing it started is left running
- [ ] When a story's folder would be removed after its merge, its idle terminals are closed first. With something still running, the folder is kept and the card says why
- [ ] Agents can't read or type in the user's terminals
- [ ] It works in the installed app on Windows, macOS and Linux

## Tasks

- [x] First: prove that a terminal runs in the installed app on all three systems, and record the choice of library (ADR). If one can't, tell the user before going on
- [ ] Terminals in the server: start, resize, output, end with their child processes
- [ ] The strip, its tabs and its colours in light and dark
- [ ] Quitting, updating and removing a story's folder with terminals open
- [ ] Hold a terminal's output back while the page can't keep up, with node-pty's pause and resume (a stalled reader took the server from 168 to 379 MB)
- [ ] End a project's terminals when the project closes
- [ ] Keep `FEATRA_*` and the AppImage's own variables out of the shell's environment
- [ ] Run the installed check with the AppImage's own environment too
- [ ] An end-to-end journey, and a check in the installed app

## Notes

- Decided with the user: a strip under the chat that can stay open with any pane, and several terminals in tabs.
- The library is node-pty 1.2.0-beta.19 (ADR 0077). Its stable version has no ready-made Linux build; this beta has.
- A terminal runs in the installed app on Windows, macOS (arm64, and x86_64 through Rosetta) and Linux: proven by `apps/desktop/e2e/installed/terminal-tests.ts` in CI run 53098941626. It starts, resizes, closes and quits with everything it started, and a killed server takes what runs in front along. The criterion stays open until the pane itself works there.
- Not checked yet: a terminal under the AppImage's own start script.
- The installers grew by 1.2 MB on Windows, 0.15 MB on macOS and 0.08 MB on Ubuntu.
