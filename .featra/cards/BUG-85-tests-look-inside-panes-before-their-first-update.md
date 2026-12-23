---
id: BUG-85
type: bug
title: Tests look inside panes before their first update
status: Done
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
  - at: 2026-12-23T01:23:14Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-23T01:23:14Z
    field: status
    from: New
    to: Done
    by: user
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
- [x] The tests found, by search and reading, to look inside a card pane, review or chat too early wait on its loaded state or its content, with their assertions unchanged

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
- **Proof:** `view-loading.test.tsx` fails its three loading tests without `aria-busy` and passes with it.
  `first-update.test.ts` fails if the first update goes back to a microtask.
- **Second criterion, reworded by the user at Accept** (it said "every test"): beyond the two failures above, the existing tests that looked too early were found by
  search and reading, and changed. No failing run proves that none is left, and a new test that finds a view with a
  plain `findByRole` can still look too early and pass.
- **Review of PR #178:** a chat isn't busy while it shows why an action failed, so the alert is announced (its test
  failed first). Tests that say a button the Work list brings isn't there wait for the list first (`findUatEntry`).
- No product bug found.
