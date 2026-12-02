---
id: STORY-86
type: story
title: Answer a question from the chat list
status: Done
parent: FEAT-21
order: 7
origin: added
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-86-answer-from-chat-list
pr: https://github.com/MPiland/featra/pull/109
created: 2026-12-01T08:00:00Z
history:
  - at: 2026-12-01T08:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-02T04:40:47Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-02T05:46:58Z
    field: pr
    from: null
    to: https://github.com/MPiland/featra/pull/109
    by: session:story-86
  - at: 2026-12-02T05:46:58Z
    field: status
    from: In Progress
    to: In Review
    by: session:story-86
  - at: 2026-12-02T14:22:20Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-02T14:22:20Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As a builder, when a chat is waiting on my answer, I can answer it from the chat list without opening the chat.

## Acceptance criteria

- [x] Hovering a chat in the sidebar that has a pending question, or focusing it by keyboard, shows a card with the chat's title, the question, and its options as buttons (test: packages/client/test/components/answer-from-chat-list.test.tsx::AC1: hovering or focusing a chat with a pending question shows its card > shows the chat's title, the question and its options as buttons once the pointer rests on the row; packages/client/test/components/answer-from-chat-list.test.tsx::AC1: hovering or focusing a chat with a pending question shows its card > opens only after the pointer rests: a pass over the row opens nothing; packages/client/test/components/answer-from-chat-list.test.tsx::AC1: hovering or focusing a chat with a pending question shows its card > opens at once when the row gets keyboard focus; packages/client/test/components/answer-from-chat-list.test.tsx::AC1: hovering or focusing a chat with a pending question shows its card > shows the question as the chat shows it: hidden detail stays out (STORY-81); packages/client/test/components/answer-from-chat-list.test.tsx::AC1: hovering or focusing a chat with a pending question shows its card > shows one card at a time: focusing another chat's row moves the card there; packages/client/test/popover-place.test.ts::AC1: popoverPlace — the card beside the sidebar, inside the window > sits after the sidebar, level with the row; packages/client/test/components/answer-card-review.test.tsx::the card follows the window > is placed again when the window is resized; packages/client/test/popover-place.test.ts::answer-card.css: fixed to the window, on the menus' surface > draws the question's label chip in the menus' hover fill, which stands out on their surface in both themes; packages/client/test/pending-questions.test.tsx::AC1, AC6: questionsByChat — the question each chat waits on > is each chat's question, by chat; apps/desktop/e2e/answer-from-chat-list.spec.ts::a chat's question is answered from the chat list: by hover, by keyboard, with a reply, or opened when it can't be)
- [x] Choosing an option answers the question exactly as answering it in the chat does; the card closes and the chat's waiting mark clears (test: packages/client/test/components/answer-from-chat-list.test.tsx::AC2: choosing an option answers exactly as answering in the chat > sends the chat's own answer, closes the card, and the waiting dot clears once the agent goes on; packages/client/test/components/answer-from-chat-list.test.tsx::AC2: choosing an option answers exactly as answering in the chat > puts focus back on the chat's row once answered, without opening the card again; packages/client/test/components/answer-from-chat-list.test.tsx::AC2: choosing an option answers exactly as answering in the chat > stays open and says why when the answer is refused; packages/client/test/components/answer-card-review.test.tsx::a slow answer acts only on its own chat's card > leaves another chat's open card and focus alone when it lands; packages/work-format/test/one-step-question.test.ts::AC2, AC3: oneStepAnswers — the answer one option or the user's own words make > answers with the option chosen, keyed by the question, as the chat's card does; apps/desktop/e2e/answer-from-chat-list.spec.ts::a chat's question is answered from the chat list: by hover, by keyboard, with a reply, or opened when it can't be)
- [x] Where the question allows a free answer, the card has a reply box that sends it with Enter (test: packages/client/test/components/answer-from-chat-list.test.tsx::AC3: a question that takes the user's own words has a reply box that sends with Enter > sends the reply, trimmed, with Enter, as the chat's Other does; packages/client/test/components/answer-from-chat-list.test.tsx::AC3: a question that takes the user's own words has a reply box that sends with Enter > sends nothing for a blank reply; packages/client/test/components/answer-from-chat-list.test.tsx::AC3: a question that takes the user's own words has a reply box that sends with Enter > has no reply box for a question that takes only its options; packages/work-format/test/one-step-question.test.ts::AC2, AC3: oneStepAnswers — the answer one option or the user's own words make > is null for a blank reply: nothing is sent; apps/desktop/e2e/answer-from-chat-list.spec.ts::a chat's question is answered from the chat list: by hover, by keyboard, with a reply, or opened when it can't be)
- [x] A question the card can't answer in one step (several questions or multi-select) shows Open chat instead of the options (test: packages/client/test/components/answer-from-chat-list.test.tsx::AC4: a question one choice can't answer shows Open chat instead of options > shows each question and Open chat for several questions, which opens the chat; packages/client/test/components/answer-from-chat-list.test.tsx::AC4: a question one choice can't answer shows Open chat instead of options > shows Open chat for a single choice of several; packages/work-format/test/one-step-question.test.ts::AC4: oneStepQuestion — what the card can answer with one choice > is null for several questions, even of one choice each; packages/work-format/test/one-step-question.test.ts::AC4: oneStepQuestion — what the card can answer with one choice > is null for a choice of several; apps/desktop/e2e/answer-from-chat-list.spec.ts::a chat's question is answered from the chat list: by hover, by keyboard, with a reply, or opened when it can't be)
- [x] The card is keyboard reachable, closes on Escape and pointer leave, and returns focus to the chat row (test: packages/client/test/components/answer-from-chat-list.test.tsx::AC5: the card is reached by keyboard, closes on Escape and pointer leave, and focus returns to the row > is entered with ArrowRight from the row, and Escape closes it with focus back on the row; packages/client/test/components/answer-from-chat-list.test.tsx::AC5: the card is reached by keyboard, closes on Escape and pointer leave, and focus returns to the row > closes on Escape from the row itself; packages/client/test/components/answer-from-chat-list.test.tsx::AC5: the card is reached by keyboard, closes on Escape and pointer leave, and focus returns to the row > closes a moment after the pointer leaves the row and the card, so the pointer can travel into it; packages/client/test/components/answer-from-chat-list.test.tsx::AC5: the card is reached by keyboard, closes on Escape and pointer leave, and focus returns to the row > stays while a reply is being typed, even when the pointer leaves; packages/client/test/components/answer-from-chat-list.test.tsx::AC5: the card is reached by keyboard, closes on Escape and pointer leave, and focus returns to the row > closes when focus leaves the row and its card; packages/client/test/components/answer-from-chat-list.test.tsx::AC5: the card is reached by keyboard, closes on Escape and pointer leave, and focus returns to the row > opens the chat, not the card, when the row is clicked; packages/client/test/components/answer-card-review.test.tsx::an open card closes once the pointer has left, whatever rows it crosses > closes after the pointer crosses another waiting row within the grace; packages/client/test/components/answer-card-review.test.tsx::an open card closes once the pointer has left, whatever rows it crosses > closes after the pointer crosses a row with no question within the grace; packages/client/test/components/answer-card-review.test.tsx::Escape closes a card opened by hover (WCAG 1.4.13) > closes it from anywhere, with focus left where it was; packages/client/test/components/answer-card-review.test.tsx::the card follows the window > closes when the chat list scrolls; packages/client/test/components/answer-card-review.test.tsx::keyboard use is quiet: Tab goes row to row, ArrowRight enters the card > moves on from the row with Tab, past the card, which closes; packages/client/test/components/answer-card-review.test.tsx::keyboard use is quiet: Tab goes row to row, ArrowRight enters the card > enters the card with ArrowRight, whose controls then take Tab; packages/client/test/components/answer-card-review.test.tsx::keyboard use is quiet: Tab goes row to row, ArrowRight enters the card > describes the row by the question, so a screen reader hears it on focus; apps/desktop/e2e/answer-from-chat-list.spec.ts::a chat's question is answered from the chat list: by hover, by keyboard, with a reply, or opened when it can't be)
- [x] A chat without a pending question shows no card (test: packages/client/test/components/answer-from-chat-list.test.tsx::AC6: a chat without a pending question shows no card > shows none for a chat waiting on a reply; packages/client/test/components/answer-from-chat-list.test.tsx::AC6: a chat without a pending question shows no card > shows none for a chat waiting on a tool approval: that is not a question; packages/client/test/components/answer-from-chat-list.test.tsx::AC6: a chat without a pending question shows no card > shows none once the question is answered in the chat; packages/client/test/components/answer-card-review.test.tsx::the card goes with its question > closes when the question is answered elsewhere, puts focus back on the row, and doesn't pop up for the next; packages/client/test/pending-questions.test.tsx::AC1, AC6: questionsByChat — the question each chat waits on > leaves tool approvals out: an approval is not a question; packages/client/test/pending-questions.test.tsx::AC6: the chat list watches the Inbox at no wait only while a chat waits on a question > opens no watch of its own while no chat waits on a question; apps/desktop/e2e/answer-from-chat-list.spec.ts::a chat's question is answered from the chat list: by hover, by keyboard, with a reply, or opened when it can't be)

## Tasks

- [x] Share the answer logic: `answersOf`, `oneStepQuestion` and `oneStepAnswers` in work-format's questions, used by the chat's card and the list's
- [x] Read pending questions from the Inbox hub at no wait, only while a chat waits on a question (ADR 0057)
- [x] Hover card: options, reply box, Open chat; one at a time; open on rest or keyboard focus; close on Escape, focus out, pointer leave and answer
- [x] Place the card beside the sidebar inside the window (`popoverPlace`), on the menus' surface tokens
- [x] Unit and component tests for each AC; e2e journey with the shot feat21-hover-answer
- [x] ADR 0057 and decisions.md
- [x] Review of PR #109: separate open and close timers per chat; the card goes with its question; Escape anywhere; a slow answer acts only on its own card; placed again on resize, closed on scroll; the chip's fill in dark mode; Tab row to row with ArrowRight into the card; the question's words shared (`QuestionWords`)

## Notes

Requested by the user on 2026-12-01, while FEAT-21 was in progress (added scope). Featra's own look: do not copy another product's hover card styling. Pending tool approvals in the same card are a possible follow-up, not in this story.

- The chat's question card (QuestionCard) now imports `answersOf` from work-format instead of its own copy; its tests are unchanged and pass.
- A press on a row opens the chat, not the card; keyboard focus opens the card at once.
- Review of PR #109, the Dev Lead's keyboard decision: Tab goes row to row. The card still opens on focus, and the row is described by the question (`aria-describedby`); its controls stay out of the tab order until ArrowRight on the row enters it (Enter already opens the chat). Escape inside the card goes back to the row.
- Spec-changed tests: AC5's `is reached with Tab from the row…` became `is entered with ArrowRight from the row…` (ArrowRight in place of Tab, assertions unchanged), and the e2e's AC5 step presses ArrowRight instead of Tab.
