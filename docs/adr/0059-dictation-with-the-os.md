# 0059 — Dictation with the OS's own dictation

Date: 2026-12-02 · Status: proposed

Builds on ADR 0052 (the standard composer and its slots) and ADR 0053 (one set of controls).

## Context

STORY-85 lets the user dictate a message. The user decided (2026-11-30) that Featra uses the operating system's own
dictation: Featra records no audio itself, downloads nothing and calls no model. The mic sits in the composer box, next
to Send. A click focuses the box and starts the OS's dictation where the OS lets an app start it. Where it can't, the
mic says how to start dictation on that OS, in one short line. Dictated text goes into the box at the cursor and is
never sent on its own.

So the question per OS is: can an app start the built-in dictation, and how?

## Findings, per OS

- **macOS: an app can start it.** Dictation is the Edit menu's _Start Dictation_ item (Apple, "Use Dictation on Mac",
  mh40584: "choose Edit > Start Dictation"). That item sends the `startDictation:` action up the responder chain to the
  focused text view. Electron sends a responder action with `Menu.sendActionToFirstResponder(action)` ("Sends the
  action to the first responder of application. This is used for emulating default macOS menu behaviors",
  <https://www.electronjs.org/docs/latest/api/menu>). Other Electron apps start Dictation this way, for example
  am-will/gooey-pi (`electron/main/system-dictation.ts`) and open-net-worth-ai/open-net-worth
  (`desktop/src/main/dictation.ts`). Where Dictation is off, or the responder chain doesn't handle the action, nothing
  tells the app.
- **Windows: an app can't start it.** Voice typing starts on the user's Win+H, with the cursor in a text box
  (Microsoft, "Use voice typing to talk instead of type on your PC", <https://www.microsoft.com/en-us/windows/tips/voice>
  and "Open the dictation toolbar", <https://support.microsoft.com/en-us/windows/hardware/input-devices/open-the-dictation-toolbar>).
  Windows documents no API for an app to open it. The only way would be to fake Win+H with `SendInput`, which needs
  native code or a PowerShell input injection, isn't documented for this, and can be blocked or mean something else
  under another keyboard layout or policy. Featra doesn't do that, so on Windows the mic says how: "Press Win+H to
  dictate".
- **Linux: no built-in dictation.** No desktop ships one, so there is no mic.
- **A browser tab: no mic.** The Web Speech API sends audio to a cloud service in Chromium, which the decision rules
  out, and a tab can't reach the OS's dictation.

## Decision

- **One rule, in the client.** `dictationWay(platform)` (`packages/client/src/dictation.ts`) gives macOS `start` with
  the line "Dictation off? Turn it on in Keyboard settings", Windows `hint` with "Press Win+H to dictate", and every
  other OS nothing. The window gets the rule from its host: preload offers `bridge.dictation` (`dictationBridge`) only
  where there is a way, and the browser bridge offers none. Where the host offers none, the composer shows no mic.
- **A small platform seam in desktop main.** `apps/desktop/src/dictation.ts`'s `startDictation(os)` sends the OS the
  `startDictation:` action where the rule says `start`, and nothing elsewhere. The renderer asks with `dictation:start`
  (`registerDictationIpc`, which takes the OS, the sender check and the send call, so each is tested). Main answers
  only Featra's own windows (`fromOurWindow`). The OS call (`Menu.sendActionToFirstResponder`) is the seam's only
  platform call, so tests fake only it. In an e2e run main records the action (`featraTest.dictation`) instead of
  sending it (`dictationSender`), as Playwright can't answer the OS's dictation.
- **The mic.** A ghost icon Button with the mic icon, in the box's end slot before Send, named and tooltipped
  "Dictate" (shared Button, `data-tip` above). A click focuses the box first, keeping the cursor where it was, so the
  OS types at the cursor. It then starts dictation where it can, and shows the OS's line either way. On macOS Featra
  can't see whether Dictation started, so the line says where to turn it on.
- **The line.** A polite live region beside the mic, not a second `status` beside the chat's own warning. It is small
  secondary text, cut with an ellipsis in a narrow box, with the whole line as its title. Each click puts it in anew,
  so a second click reads it out again. It goes away once the text changes or the message is sent.
- **Nothing is sent on its own.** Dictated words arrive as typed input, so they go through the composer's usual
  onChange. Only Send, or Enter, sends.
- **Featra never hears the user.** The window's session refuses the `media` permission (`guardWindowSession`), both
  when a page asks for it and when it checks whether it has it, so no page in the window can open the microphone or
  camera, or read them as granted. No window or desktop code records audio or calls a speech service; a unit test reads
  the sources to keep it so.

## Consequences

- On Windows the user presses Win+H themselves. If Windows later documents a way for an app to open voice typing, the
  rule changes for Windows and the seam gains that call.
- A voice command said to the OS's dictation (for example "press enter") is the OS pressing that key for the user.
  Enter in the box sends, as it does when typed: that is the user sending, not the app sending on its own.
- On macOS the user sees Apple's prompts the first time (turn on Dictation, the shortcut, the language). Featra doesn't
  check whether Dictation is on, so the line always says where to turn it on.
- **Not verified on a real Mac.** CI's macOS run proves the mic reaches Electron's menu call with `startDictation:`,
  not that macOS then starts Dictation: no one on the project has a Mac, and Playwright can't answer the OS's
  dictation. If it doesn't start, the line tells the user where to turn Dictation on, and the Edit menu's own Start
  Dictation and the Dictation shortcut still work.
- No page in Featra's window can use the microphone or camera. A later feature that needs them revisits this. A full
  permission allowlist for the window is on the roadmap.
