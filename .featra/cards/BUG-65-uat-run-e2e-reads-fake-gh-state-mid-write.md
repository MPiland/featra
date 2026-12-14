---
id: BUG-65
type: bug
title: The UAT run end-to-end test can read the fake GitHub state mid-write
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: null
pr: null
created: 2026-12-12T22:00:00Z
history:
  - at: 2026-12-12T22:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-14T15:23:12Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-14T15:23:12Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

The UAT run end-to-end test can fail because it reads the fake GitHub CLI's state file while the fake is still writing
it.

## Acceptance criteria

- [x] The fake GitHub CLI writes its state file atomically (write a temporary file, then rename), and every reader sees either the old state or the new one.
- [x] A regression test with a reader and writer running at the same time fails before the fix.

## Tasks

## Notes

- Seen in CI on PR #140 (run 49004153150, first try, E2E macOS): `uat-run.spec.ts` failed with "SyntaxError: Expected
  ',' or '}' … in JSON" while reading the fake gh state. A rerun passed.
- Check every reader and writer of the fake's state file, not just this spec.
- Fixed in PR #140 (merged into feature/12-knowledge-promotion as 35945fab): `fake-gh.ts` and `fake-gh.cjs` write the
  state to a temporary file and rename it into place, retrying on Windows EPERM, EACCES or EBUSY.
  `packages/server/test/fake-gh-state.test.ts` failed on the old fake and passes now. Its checks still need to run
  here before it's Verified.
