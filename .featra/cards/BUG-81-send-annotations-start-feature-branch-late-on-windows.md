---
id: BUG-81
type: bug
title: Send annotations journey misses the started feature branch on Windows
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-81-start-branch-windows
pr: null
created: 2026-12-17T04:10:00Z
history:
  - at: 2026-12-17T04:10:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-17T13:49:00Z
    field: status
    from: New
    to: In Review
    by: developer
  - at: 2026-12-17T15:40:57Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-17T15:40:57Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

The end-to-end journey `send-annotations.spec.ts:44` failed once on Windows CI, on BUG-79's accept commit (run
49971151895, job E2E (Windows)). After Start on the approved FEAT-2 draft, the shared helper
`apps/desktop/e2e/browser-journey.ts:18` waits for the branch `feature/2-shaping`. After 5 s the repo still had only
`main`. Every other journey passed, and the same code had passed CI twice on the PR.

## Acceptance criteria

- [x] The kept logs of that run (`e2e-windows-logs`, `electron-78-logs/main.log` and the window screenshot) are read, and the card names the cause: Start was never received, Start was slow, or Start failed.
- [x] If Featra is at fault, a regression test that fails first proves the fix. If only the test is at fault, it waits on what the user sees, not on a longer timeout.
- [x] No wait is raised.

## Tasks

## Notes

- Not seen before. The new run on this commit counts as its one rerun.
- Cause: Start was slow. It was received and didn't fail (decisions.md, BUG-81). The log has
  `Start FEAT-2: reading git took 2818 ms` at 03:59:52.610: four small git reads, about 700 ms each. Start was clicked
  at about 03:59:49.35 and waited about 0.4 s behind Approve (`draft.approve answer took 2459 ms` at 49.787). Its
  commit step was still running when the poll gave up at about 53.4. The screenshot shows Start greyed out (in flight)
  with no error. The runner was starved then: the same app's server was blocked for 630 ms, and the next test's for
  1,458 ms. No other Start in the run's 128 logs was slow.
- Featra's part: Start ran twelve git processes one after another before the branch existed, so a slow process start
  cost twelve times over. It now runs the ones that don't need each other's answers together: seven waits on git.
- Fix and regression test: `feature-start.ts` reads git in one go, and `card-commit.ts` reads the parent and the git
  folder and writes the blobs together. `feature-start-git-rounds.test.ts` counted 12 waits on the old code
  ("expected 12 to be less than or equal to 7").
- This is the slow Start BUG-73 waits for: the log names "reading git", a step, not the lane or a queued scan. The
  evidence is recorded on BUG-73 (`.featra/cards/BUG-73-start-on-a-feature-can-still-be-slow-on-windows.md`).
- Risk left: at that run's pace, seven waits on git is still about 5 s, so a starved Windows runner can still miss the
  5 s poll in `browser-journey.ts:18`. It is tracked under BUG-73.
