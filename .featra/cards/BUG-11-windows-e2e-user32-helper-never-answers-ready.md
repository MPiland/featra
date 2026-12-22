---
id: BUG-11
type: bug
title: Windows e2e user32 helper never answers ready
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-11-27-windows-helpers
pr: "176"
created: 2026-11-09T16:30:00Z
history:
  - at: 2026-11-09T16:30:00Z
    field: status
    from: null
    to: New
    by: session:dev-lead
---

## Description

E2E (Windows) failed before running any test in CI run 42648027018 (PR #9, head f25b42b, a commit that only changes a
card):

```
Error: The user32 helper didn't answer "ready" in 15000 ms
  at Timeout._onTimeout (apps/desktop/e2e/foreground.ts:76:20)
Error: e2e: harness processes outlived the run (a teardown leak):
  2868 powershell.exe ... -File apps/desktop/e2e/user32-helper.ps1
  at global-teardown.ts:11
```

The PowerShell user32 helper started but never printed "ready" within 15 s, and it was still running at teardown.
Gate and E2E (Ubuntu) passed in the same run. This is the harness, not product code. The helper came from BUG-3's fix.

## Acceptance criteria

- [ ] The cause is found and recorded in Notes: slow PowerShell start on the runner, a blocked Add-Type compile, or
  something else
- [x] The helper is stopped when it fails to start, so a start failure doesn't also show as a teardown leak
- [ ] E2E (Windows) passes 20 runs in a row with the tests' assertions unchanged

## Tasks

- [ ] Find why the helper didn't answer "ready"
- [ ] Fix the cause without weakening any test

## Notes

- Found by the Dev Lead while merging PR #9.
- Developer, 2026-12-22 (branch claude/bug-11-27-windows-helpers, with BUG-27): cause found only as far as the logs
  go, so the first criterion stays open. The helper didn't answer while the Windows runner as a whole was stalled:
  a cold PowerShell start plus `Add-Type` takes about 1 s on a quiet PC, and this one was still not ready about 27 s
  after it started (teardown still listed pid 2868). The same stall broke the busy-user window three times (BUG-27).
  Which step the stall holds up (PowerShell's start, the csc.exe compile, or something else) the old harness couldn't
  say: it kept no stderr. The helpers now write timed steps to stderr, and a helper that doesn't answer is reported
  with its state, exit code, stderr, child processes and the busiest processes, then stopped with its children, so the
  next failure names the slow step. A helper that failed to start is dropped and stopped, so it no longer shows as a
  teardown leak: proved on Windows by `e2e-helper-start.test.ts` against the real `foreground.ts`. Under WSLg it is
  not covered: there `child.kill()` ends only WSL's interop stand-in, not the Windows PowerShell. The 15 s wait is
  unchanged (see decisions.md, 2026-12-22). Evidence and fail-first output are in decisions.md.
- Not covered by unit tests: busy-user.ps1's steps (only user32-helper.ps1's are, in `e2e-helper-steps.test.ts`) and
  the WSLg path. `e2e-helper-steps.test.ts` runs only on Windows (the pre-commit run and Soak), not in the Ubuntu Gate.
- Review fixes (PR #176): a busy-user line that comes while the window is being stopped is ignored, so the
  failure isn't lost and the window isn't killed under a running test; a helper that ends while its processes are
  listed isn't killed by its pid, which Windows may have given another process; a late ready isn't logged as
  answered; a listing that times out says so. Each has a test that failed first.
- 2026-12-22: the user merged PR #176 with this card kept open until a failure caught with these diagnostics names the stalled step.
