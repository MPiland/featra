---
id: BUG-92
type: bug
title: A feature or story can merge locally with its CI failing when GitHub sign-in can't be confirmed
status: Done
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
  - at: 2026-12-26T06:09:59Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-26T06:09:59Z
    field: status
    from: New
    to: Done
    by: user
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

- [x] "Couldn't tell whether the user is signed in" is kept apart from "signed out"
- [x] No answer from `gh --version` isn't taken for "not installed"
- [x] A feature with an open PR, or whose checks run on CI, never falls back to a local merge
- [x] Nor does a story, by its Merge or by auto-merge
- [x] The failure to confirm the sign-in is logged
- [x] A regression test fails before the fix on each path: a feature's merge, a story's Merge and auto-merge

## Tasks

- [x] Break down when picked up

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
- **Reproduced whole, with the real detection:** the reviewer's two halves ran together, with only `gh` and the clock
  faked. Before the fix, with `gh` signed out, hanging, failing or not installed, a feature with failing CI merged after
  UAT, by Merge to main and by Approve. A story merged by Merge on this computer's evidence. Auto-merge was exposed too.
- **Fix (ADR 0074):** whether GitHub is usable has a third answer, "couldn't tell". One rule, `mergeRoute`, decides every
  merge. Nothing merges while Featra can't tell. A merge is made here only when the checks run here, there is no PR, and
  GitHub is known not to be usable.
- **What the user reads:** "Couldn't check GitHub. Trying again. If this goes on, run gh auth login." ("Try again."
  after a click), or what to do, such as
  "Sign in to GitHub first: run gh auth login."
- **It carries on by itself:** an answer other than "usable" is kept for 5 s, not a minute, and is asked again after 15 s, then 30 s
  and so on. No restart is needed.
- **`checksWhere: local`, a GitHub remote and no PR:** unchanged. Signed in, Merge asks for the PR first. Clearly signed
  out or with no `gh`, it merges here on this computer's checks.
- **Also fixed:** Abandon left the PR open when the sign-in couldn't be confirmed, and now refuses. A story moved into
  review meanwhile never got its PR, and now does once GitHub answers. A long refusal was cut off in a Work row.
- **Changed for some projects:** on GitHub with workflows, no choice of where checks run and no signed-in `gh`, merges
  were made here. They now wait for a sign-in or that choice.
- **From the review of PR #183:** nothing could still merge wrongly, but items could get stuck. Fixed: a stale second
  account in `gh` blocked every merge; a refused token had no way out; auto-merge gave up on a story whose PR Featra was
  about to open; Project settings showed "This computer" as chosen when it wasn't, so choosing it did nothing; and a new
  sign-in took up to a minute to count. The second review found that auto-merge still gave up after "has no PR" once
  Create PR had opened one, and that Create PR went away after a click that said to try again. Both are fixed.
- **Not changed (BUG-97):** abandoning a story while clearly signed out still leaves its PR open, and a story moved into review
  then gets no PR until Create PR.
