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
branch: null
pr: null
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

- [ ] Every fake answers its first update a task later, as the real socket does
- [ ] Every test that looks inside a pane or view after finding it waits on its loaded state or its content, with its
      assertions unchanged

## Tasks

- [ ] Break down when picked up

## Notes

Found by BUG-49's developer; not fixed there.
