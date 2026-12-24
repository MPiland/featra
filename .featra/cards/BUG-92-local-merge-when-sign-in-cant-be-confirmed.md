---
id: BUG-92
type: bug
title: "A feature or story can merge locally with its CI failing when GitHub sign-in can't be confirmed"
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: high
sessions: []
branch: null
pr: null
created: 2026-12-23T06:00:00Z
history:
  - at: 2026-12-23T06:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**High priority.** A feature accepted at UAT can merge into main with CI failing on its PR, when Featra can't confirm
that the user is signed in to GitHub. Nobody clicks anything, the PR stays open, and nothing is logged. A story's Merge
can go ahead with its CI failing in the same way.

When `gh auth status` fails or gives no answer in time, Featra takes it for signed out, and treats GitHub as not set up
for a minute. A feature then ignores `checksWhere: ci`. If the project also has a check command, and it passes here, the
feature merges locally.

Found in the review of BUG-88.

## Acceptance criteria

- [ ] "Couldn't tell whether the user is signed in" is kept apart from "signed out"
- [ ] No answer from `gh --version` isn't taken for "not installed"
- [ ] A feature with an open PR, or whose checks run on CI, never falls back to a local merge
- [ ] Nor does a story, by its Merge or by auto-merge
- [ ] The failure to confirm the sign-in is logged
- [ ] A regression test fails before the fix on each path: a feature's merge, a story's Merge and auto-merge

## Tasks

- [ ] Break down when picked up

## Notes

- By reading, all in `packages/server/src`:
  - `github-detect.ts`, `detectGithubUse`: no answer from `gh auth status` gives the same result as a failure, "signed
    out". No answer from `gh --version` gives "not installed". No `log` is passed.
  - `check-settings.ts`, `cached`: the result is kept for a minute (`DETECT_TTL_MS`).
  - `feature-facts.ts`, `factsOf`: with GitHub not usable the PR isn't read, and the checks count as local whatever
    `checksWhere` says.
  - `feature-merge.ts`, `merge`: with GitHub not usable it takes `mergeLocally`.
- Proved by the reviewer in two parts. The two together weren't run:
  - A stand-in `gh` whose `auth` hangs past the limit gives "signed out".
  - With the stand-in `gh` signed out, a feature accepted at UAT with a passing check command and a FAILURE on its PR
    was marked Done. There was no `gh pr merge`, the PR was still OPEN, and nothing was logged.
- A project with no check command doesn't merge: its checks have nothing to run.
- **A story's Merge can go ahead with its CI failing**, reproduced by the reviewer. With `checksWhere: ci`, a story
  Verified by this computer at its current commit, and FAILURE on its PR: signed in, Merge was refused; signed out, after
  the 60 s cache ran out, it merged locally. The folder was removed, the PR stayed OPEN, `gh pr merge` was never called,
  and nothing was logged.
  - It was refused when CI's own pass was the last evidence, because CI's verdict clears the recorded commit. So it needs
    local evidence that CI hasn't replaced, such as after switching checks from local to CI.
  - Auto-merge calls the same merge, so it's probably exposed too; that's untested.
