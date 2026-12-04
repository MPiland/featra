---
id: BUG-54
type: bug
title: E2E Stop button locator matches a project named with "stop"
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-46-windows-e2e-server-waits
pr: https://github.com/MPiland/featra/pull/116
created: 2026-12-03T19:00:00Z
history:
  - at: 2026-12-03T19:00:00Z
    field: status
    from: null
    to: New
    by: session:bug-46
  - at: 2026-12-03T23:00:00Z
    field: status
    from: New
    to: In Review
    by: session:bug-46
  - at: 2026-12-03T23:39:17Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-03T23:39:17Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

Split from BUG-46. On E2E (Windows), CI run 47154983980 attempt 2, `story-pr.spec.ts:18` failed at `draft-chat.ts:34`:
`expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0)` found one button after 5 s. The turn had ended
(`turn-end` at 1,780 ms in the page's socket frames) and the composer showed Send. The button found was the project
switcher, "Switch project: featra-draft-e2e-HisTOP": the project folder's random `mkdtemp` suffix holds "sTOP", and a
role name without `exact` matches any name that contains it, ignoring case. Server timing played no part.

The same loose `{ name: "Stop" }` is in `draft-chat.ts:34`, `ask-changes.spec.ts:70`, `chat.spec.ts:72`,
`design-review.spec.ts:97`, `send-back.spec.ts:33`, `standard-composer.spec.ts:166` and
`installed/installed.smoke.ts:100`. A suffix holds "stop" in about 3 runs in a million, per locator.

## Acceptance criteria

- [x] Every e2e locator for the composer's Stop button matches the name "Stop" exactly, so no project, chat or card name that contains "stop" can match it. The assertions stay as they are otherwise, and no wait is raised.
- [x] A test proves a project whose folder name contains "stop" doesn't satisfy, or break, the Stop locators.

## Tasks

- [x] Make the Stop locators exact, in one shared place if it fits

## Notes

- Found by BUG-46. The kept files are in the `e2e-windows-traces` artifact of run 47154983980 attempt 2, `story-pr`
  test: its `error-context.md` and the app trace's socket frames.
- Fixed on BUG-46's branch (PR #116), in its own commit. All seven locators take `exact: true`. The proof is
  `tooling/test/e2e-locators.test.ts`: it scans every file under `apps/desktop/e2e` for a `{ name: "Stop" }` without
  `exact: true`. Before the fix it failed and listed all seven. It also proves the scan flags a loose locator, including
  one spread over lines. Playwright's exact match compares the whole name, so a project folder whose name contains
  "stop" no longer satisfies the locator. That part is Playwright's behaviour and isn't re-tested here.
