# 0057 — Answering a question from the chat list

Date: 2026-12-01 · Status: proposed

Builds on ADR 0053 (one set of controls) and ADR 0056 (hidden machine detail and tooltip placement).

## Context

STORY-86 lets the user answer a chat's question from the sidebar's chat list, without opening the chat. The list
only knows that a chat waits on a question (`ChatSummary.waiting`). It does not have the question itself. The chat
view has it, but only for the chat in front. The Inbox hub on the server holds every pending ask, with the agent's
own question event, and the client already watches it.

There must not be a second way to answer. An answer from the list has to reach the agent exactly as one from the
chat's card or the Inbox does, and clear the same waiting marks.

## Decision

- **The list reads questions from the Inbox hub, at no wait.** `usePendingQuestions` opens `inbox.watch(dir, 0, …)`
  for the open project. It keeps each chat's oldest question (`questionsByChat`) and leaves tool approvals out: an
  approval is not a question. The watch is open only while a chat in the list waits on a question, so a project with
  none opens no extra watch. No server change: wait 0 is a watch the hub already serves.
- **It answers through the chat's own call.** The card sends `ChatBridge.answer` (`chat.answer`), with answers made
  by the same `answersOf` the chat's card uses, now in `work-format/questions.ts`. So the agent, the Inbox and the
  waiting dot see the same answer from all three places.
- **One step or Open chat.** `oneStepQuestion` decides: a single question with a choice of one shows its options as
  buttons, and a reply box unless the question takes only its options. Several questions, or a choice of several,
  show the questions and Open chat.
- **One hover card at a time** (`useHoverCard`). It opens after the pointer rests 400 ms on a row, or at once on
  keyboard focus (a press opens the chat, not the card). It closes on Escape (from anywhere while it is open, so a
  card opened by hover can be dismissed: WCAG 1.4.13), when focus leaves the row and its card, 200 ms after the
  pointer leaves both (unless focus is in the card), when the list scrolls, after its own answer, and when its chat no
  longer has the question. Focus goes back to the row. The open delay and the close grace are separate timers, each
  for one chat, so passing over other rows never cancels an open card's close.
- **Quiet for the keyboard.** Tab goes row to row. The row is described by the question (`aria-describedby`), and the
  card's controls stay out of the tab order until ArrowRight on the row enters the card (Enter already opens the chat).
- **Placed beside the sidebar, inside the window.** The card is `position: fixed`, so the sidebar's scrolling list
  never clips it. `popoverPlace` in `tip-placement.ts` sets it after the sidebar, level with the row, moved to stay
  inside the window, and again when the window changes size. It uses the menus' surface tokens, not a look of its own.

## Consequences

- The card only shows a question once the hub has it. The hub hears the question when the chat does, so there is
  no wait the user sees.
- A future card for tool approvals in the list would read the same watch. It is out of scope here.
- Any change to how a question is answered goes in `work-format/questions.ts`, and the chat, the Inbox and the list
  all follow.
