---
id: BUG-88
type: bug
title: "Windows E2E: a UAT run's PR stays open after Merge"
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
created: 2026-12-23T03:00:00Z
history:
  - at: 2026-12-23T03:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

On Windows CI, `uat-run.spec.ts:163` failed once: the feature's PR stayed OPEN instead of MERGED for 30 s. The final
screenshot says "Checks haven't passed on its latest commit yet".

Seen on PR #179 (run 51213405617, head 4b3ae11a, E2E Windows). That PR changes no product code and nothing this spec
imports. The spec passed 25 times in a Windows soak and in the CI run before.

## Acceptance criteria

- [ ] The cause is named from evidence, or the card says it couldn't be
- [ ] If a `gh` call that ran out of time is the cause, the user can tell that from checks that haven't passed, and the
      app reads them again
- [ ] A regression test fails before the fix

## Tasks

- [ ] Break down when picked up

## Notes

- Lead from BUG-87's developer, not proved: the first CI read after a focus event took 15.0 s, exactly the app's limit
  for a `gh` call (`GH_TIMEOUT_MS`). The app may have given up on a stalled stand-in `gh`, as in BUG-28, and logged
  nothing about it. A real slow `gh` would then look the same to a user.
