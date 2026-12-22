---
id: BUG-85
type: bug
title: Tests look inside panes before their first update
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-85-first-update-task
pr: "178"
created: 2026-12-21T20:00:00Z
history:
  - at: 2026-12-21T20:00:00Z
    field: status
    from: null
    to: New
    by: session:bug-49
---

## Description

BUG-49's race, in the other fakes. BUG-49 made the Work list fake answer its first list a task later, as the real
socket does, and made the Work list `aria-busy` while it loads. The other fakes still answer their first update in a
microtask, so a test that looks inside before the update lands is hidden today, likely only because an awaited
`user.click` drains the microtask.

- `packages/client/test/card-server.ts:157` answers `watchCard` in a microtask. The card pane (`CardPane.tsx:105`)
  shows "Loading…" with no `aria-busy`. Many tests find the "X card" pane with `findByRole`, then use `getBy` inside
  it: for example `abandon-story:47`, `ac-evidence:50`, `accept-story:54`, `card-evidence:63` and `browser-pane:59`.
- The chat, inbox, needs, review and roles fakes do the same: `chat-server.ts:162`, `226` and `234`,
  `inbox-server.ts:77`, `needs-server.ts:13`, `review-server.ts:72` and `roles-server.ts:27`.

## Acceptance criteria

- [x] Every fake answers its first update a task later, as the real socket does
- [x] Every test that looks inside a pane or view after finding it waits on its loaded state or its content, with its
      assertions unchanged

## Tasks

- [x] Break down when picked up

## Notes

Found by BUG-49's developer; not fixed there.

- **Fail-first:** with every fake's first update a task later and the tests unchanged, 2 of 1,449 client tests failed,
  both in `chat-mode.test.tsx` ("shows the warning beside the message box", "shows the note under the header"): they
  found the chat, then looked for its mode and note with `getByText` before its first update. Far fewer than BUG-49's 244:
  Testing Library itself waits out a task after each click and find, which hides the other early lookups.
- **Fix:** the seven fakes that push updates (Work list, card, chat, inbox, needs, review, roles) use one `firstUpdate`
  helper. The card pane, a feature's review and a chat are `aria-busy` until their first update. Tests find them with
  the shared `findCard`, `findReview` and `findChat`, which wait for not busy, as `findWorkList` does. Assertions are
  unchanged.
- **Proof:** `view-loading.test.tsx` fails all three tests without `aria-busy` and passes with it.
- **Limit:** because of that hidden wait, a new test that finds a view with a plain `findByRole` can still look too early
  and pass. The other early lookups were found by reading the tests, not by a failing run.
- No product bug found.
