---
id: STORY-85
type: story
title: Dictate a message
status: Done
parent: FEAT-22
order: 2
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-85-dictate-a-message
pr: https://github.com/MPiland/featra/pull/112
created: 2026-11-30T00:00:00Z
history:
  - at: 2026-11-30T00:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-03T00:55:46Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-03T02:33:02Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-12-03T03:29:15Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-03T03:29:15Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As a builder, I click the mic in the composer and speak my message, and the words land in the box for me to edit and send.

## Acceptance criteria

- [x] On Windows and macOS a mic button sits inside the composer box, next to Send, with an accessible name and a tooltip. Linux has no built-in dictation, so there the mic isn't shown - packages/client/test/components/dictate.test.tsx::AC1: on Windows and macOS the mic sits in the box next to Send, with a name and a tooltip; not on Linux > shows the mic right before Send in the box's end slot, an icon button with its name as its tooltip - packages/client/test/components/dictate.test.tsx::AC1: on Windows and macOS the mic sits in the box next to Send, with a name and a tooltip; not on Linux > offers no mic on Linux, or where the host has no dictation - packages/client/test/dictation.test.ts::dictationWay: the mic's way on each OS > has none on Linux, in a browser tab or on any other OS - packages/client/test/dictation.test.ts::dictationBridge: what the host offers the mic > offers the OS's way and its start call where there is dictation, and nothing where there is none - packages/client/test/dictation-layout.test.ts::AC1: the mic sits in the foot's end slot with Send, each keeping its size > lets only the hint give way: the slot may shrink, its buttons may not - apps/desktop/e2e/dictate.spec.ts::dictate: the mic in the composer starts the OS's dictation or says how, and the words wait at the cursor for Send
- [x] Clicking it focuses the box and starts the operating system's dictation where the system lets an app start it - packages/client/test/components/dictate.test.tsx::AC2: a click focuses the box and starts the OS's dictation where an app can > puts the cursor back in the box where it was, then asks macOS to dictate there, and says where to turn it on - packages/client/test/dictation.test.ts::dictationWay: the mic's way on each OS > starts Dictation on macOS, with one short line on where to turn it on - apps/desktop/test/dictation-ipc.test.ts::registerDictationIpc: who may ask main to start dictation > ignores a sender that isn't one of Featra's windows - apps/desktop/test/dictation-ipc.test.ts::registerDictationIpc: who may ask main to start dictation > sends macOS the Start Dictation action when Featra's window asks - apps/desktop/test/dictation-ipc.test.ts::dictationSender: where main's action goes > goes to the OS's focused field in the app, and nowhere else - apps/desktop/test/dictation-ipc.test.ts::dictationSender: where main's action goes > is recorded for the test in an e2e run, and never reaches the OS - apps/desktop/test/dictation.test.ts::startDictation: the mic asks the OS to dictate > sends macOS the Edit menu's Start Dictation action, once, and nothing else - apps/desktop/e2e/dictate.spec.ts::dictate: the mic in the composer starts the OS's dictation or says how, and the words wait at the cursor for Send
- [x] Where it can't start it, the mic shows how to start dictation on that system in one short line (for example, "Press Win+H to dictate") - packages/client/test/components/dictate.test.tsx::AC3: where the OS can't be started by an app, the mic says how in one short line > focuses the box and shows how to start Windows voice typing, asking the OS nothing - packages/client/test/components/dictate.test.tsx::AC3: where the OS can't be started by an app, the mic says how in one short line > takes the line away once the words come in, or with Send - packages/client/test/components/dictate.test.tsx::AC3: where the OS can't be started by an app, the mic says how in one short line > reads the line out again on a second click, and holds it whole in its title for a narrow box - apps/desktop/test/dictation-ipc.test.ts::registerDictationIpc: who may ask main to start dictation > sends nothing on Windows, even when Featra's window asks - packages/client/test/components/dictate.test.tsx::AC3: where the OS can't be started by an app, the mic says how in one short line > keeps the chat's one status: the line is read out, but is no second status beside the chat's own - packages/client/test/dictation.test.ts::dictationWay: the mic's way on each OS > says how on Windows, in one short line - apps/desktop/test/dictation.test.ts::startDictation: the mic asks the OS to dictate > sends nothing where the OS doesn't let an app start it, or has no dictation - packages/client/test/dictation-layout.test.ts::AC3: the hint is one short line beside the mic > never wraps: a narrow box cuts it with an ellipsis - packages/client/test/dictation-layout.test.ts::AC3: the hint is one short line beside the mic > is small secondary text, from the tokens - apps/desktop/e2e/dictate.spec.ts::dictate: the mic in the composer starts the OS's dictation or says how, and the words wait at the cursor for Send
- [x] Dictated text goes into the box at the cursor and is never sent on its own - packages/client/test/components/dictate.test.tsx::AC4: dictated text goes into the box at the cursor and is never sent on its own > takes the words where the cursor was, and sends nothing until Send - apps/desktop/e2e/dictate.spec.ts::dictate: the mic in the composer starts the OS's dictation or says how, and the words wait at the cursor for Send
- [x] Featra records no audio itself, downloads nothing, and calls no model - packages/client/test/components/dictate.test.tsx::AC5: Featra records no audio, downloads nothing and calls no model > never asks the page for the microphone or a speech service, on either OS - apps/desktop/test/dictation.test.ts::guardWindowSession: Featra never hears the user itself (AC5) > refuses the page the microphone and camera, and grants what Electron grants by default - apps/desktop/test/dictation.test.ts::guardWindowSession: Featra never hears the user itself (AC5) > answers the window's permission requests with that rule - apps/desktop/test/dictation.test.ts::guardWindowSession: Featra never hears the user itself (AC5) > answers the page's checks of what it has with that rule too, so the mic never reads as granted - apps/desktop/test/dictation.test.ts::guardWindowSession: Featra never hears the user itself (AC5) > has no code that records audio or calls a speech service, in the window or the desktop

## Tasks

- [x] Research per OS whether an app can start dictation; record findings and sources in ADR 0059
- [x] Client: the per-OS rule (`dictationWay`), the host's `bridge.dictation`, the mic before Send in the box's end slot and its one-line hint
- [x] Desktop: preload offers dictation where there is a way; main's seam sends macOS `startDictation:` over `dictation:start`; the window's session refuses `media`
- [x] Unit, component, layout and e2e tests; spec-changed STORY-82 e2e updated
- [x] PR #112 review: macOS line on where to turn Dictation on; `registerDictationIpc` injected and tested; permission checks refuse `media`; the line re-announced on each click, with its title; per-OS literals in the e2e; allowlist idea on ROADMAP.md
- [x] PR #112 CI: the hint is no second `status` in the chat (roles.spec); regression test
- [x] ADR 0059, the ADR index and decisions.md

## Notes

Added 2026-11-30. The user chose the operating system's dictation over a local speech model.

- Per OS (ADR 0059): macOS starts Dictation (`startDictation:`, the Edit menu's action); Windows has no documented way for an app to open voice typing, so the mic shows "Press Win+H to dictate"; Linux and a browser tab have no mic.
- Spec-changed test (no assertion weakened): `apps/desktop/e2e/standard-composer.spec.ts` (STORY-82, STORY-84) counted two buttons in the box and had Tab go from + to Send. Where the OS has dictation the mic is a third button, before Send, so the count is three there and Tab reaches the mic between + and Send. On Linux both stay as they were.
- Screenshots: `feat22-dictate-composer` (Windows, macOS) and `feat22-dictate-hint` (Windows), each with `-dark`, in the ux-screens artifacts.
- CI (PR #112, run 47014299453): `roles.spec.ts` found two `status` regions in a full-access chat on Windows and macOS, its warning and the mic's empty hint. The hint is now a polite live region, not a `status`; regression test `dictate.test.tsx` > keeps the chat's one status (failed before the fix). Our own new tests (component and e2e) that checked `role="status"` on the hint now check `aria-live="polite"`.
- PR #112 review (M1): on macOS the mic still sends `startDictation:`, and now also shows "Dictation off? Turn it on in Keyboard settings", as Featra can't see whether Dictation started. Spec-changed tests (no assertion weakened): `dictation.test.ts` "starts Dictation on macOS" now expects that line with `start`; `dictate.test.tsx` AC2 (renamed, "…and says where to turn it on") expects the line where it expected none; the e2e asserts each OS's line from literals and takes `feat22-dictate-hint` on macOS too.
- Not verified on a real Mac: CI proves the mic reaches Electron's `Menu.sendActionToFirstResponder("startDictation:")`, not that macOS starts Dictation from it. No one on the project has a Mac (ADR 0059, Consequences).
- A voice command said to the OS's dictation, such as "press enter", is the OS pressing that key for the user: Enter sends as it does when typed. That counts as the user pressing Send, not the app sending on its own.
