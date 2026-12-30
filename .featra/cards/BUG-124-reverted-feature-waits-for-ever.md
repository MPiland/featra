---
id: BUG-124
type: bug
title: A merged feature that main reverted can wait for ever once its late work is merged by hand
status: Done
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
created: 2026-12-28T15:00:00Z
history:
  - at: 2026-12-28T15:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-30T00:23:42Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-30T00:23:42Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** A feature's pull request is merged on GitHub and then reverted there, and its branch has a commit that came
after the merge. The feature waits for main to get that commit, as it should. If someone then merges the branch into main by
hand, main has all of its commits, but the revert took the feature's card back to how it was before the merge: active and
without your Accept. Featra then never marks the feature Done and tells nobody. Merge and Approve both say "FEAT-1 has no
branch.", though the branch is still there. Nothing is lost.

To reproduce, with a feature that is accepted and has an open pull request whose checks pass:

1. Merge its pull request on GitHub, then revert it there, so main has the files it had before.
2. Commit something more to the feature's branch. The feature says "Its PR merged without this computer's latest commits."
3. Pull main, and merge the feature's branch into it by hand with `git merge --no-ff`.
4. Let Featra read the pull request again. The card stays active, with no reason, and Merge and Approve are refused as above.

It also happens with no late commit at all: merge the pull request on GitHub with a merge commit, revert it there, and pull
main before Featra next reads the pull request. The feature stays active, no reason is shown, and Merge and Approve say
"FEAT-1 has no branch.". If Featra reads it before you pull, the feature becomes Done, although its work was reverted.

## Acceptance criteria

- [x] A feature whose merge main reverted before it was Done stays open, also when Featra reads the PR before main is pulled
- [x] Its card says that main reverted it, the Dev Lead is told once, and Create PR sends the whole feature to main again
- [x] A feature that is already Done stays Done
- [x] Merge and Approve don't say that a branch that exists is missing
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found by the review of PR #200, and reproduced with the real feature end. It is older than that PR.
- Likely cause: once main has the branch's last commit, the branch counts as merged, so main's card is the feature's own.
  That card has no Accept, and `lookAtLanded` finds no branch to settle.
- What was reverted must stay reverted: a merge by hand brings back only the late commits. So it has to be decided whether
  such a feature is Done at all.

**Fixed:**

- The user decided that such a feature stays open, and can be sent again or abandoned (decisions.md, 2026-12-28). Featra has
  no Abandon for a feature yet, so the card offers Create PR; the gap is in ROADMAP.md. The rules are in ADR 0037.
- Before the fix, both first tests in `feature-reverted.test.ts` failed: read before the pull, the feature was Done; read
  after it, there was no reason and "FEAT-1 has no branch.". What the new PR brings is tested in `feature-rejoin.test.ts`,
  and what is and isn't a revert in `revert-judge.test.ts`, all with real git.
- Two older tests in `feature-work-in-main.test.ts` said that a feature is Done after its work was merged and reverted on
  GitHub. That is what the user decided against, so for those two shapes they now check that it stays open.
- The journey with the review screen, the card and the Inbox is in `feature-reverted.spec.ts`. Only CI runs it.
- **Not checked:** GitHub's own Revert button on a real repository. The tests make the same kind of commit with git.
- The second review found that work could be lost once the revert got into the feature's branch: Featra opened a PR
  without a click, or a merge left files out. The reverted merge is now remembered outside the branch. The first tests in
  `feature-revert-merged-in.test.ts` failed before that.
- The third review found that a squash merge reverted exactly could still make the feature Done, and that Create PR could
  send less than the whole feature when the revert got into the branch before Featra saw it. Main's history of the
  feature's card now tells what it had. Where that can't be told, Create PR and Approve refuse and say what to do. The tests
  in `revert-judge.test.ts`, `feature-reverts-kept.test.ts` and `feature-rejoin-whole.test.ts` failed before that.
- The fourth review found a false Done after a restart, Merge refused for good after GitHub's "Rebase and merge", a healthy
  feature that seemed reverted because one file was gone, and a merge that deleted main's files after the prepared commit
  was reverted. Each has a test that failed first, in `feature-reverts-kept.test.ts`, `feature-rejoin-whole.test.ts` and
  `feature-reverts-doubt.test.ts`. `feature-not-reverted.test.ts` follows the way out that the reason names, setting the card
  to Done. That showed that its Inbox item stayed, which is fixed too.
- Setting it to Done needs the Accept, and the review screen had Approve off, so a feature not accepted yet couldn't get
  there. Approve now stays on for one that only seems reverted and that Create PR can't bring back. It records the Accept,
  merges nothing, and the screen says what to do next. The tests go through the screen's own state
  (`feature-not-reverted.test.ts`, `feature-end.test.tsx`, `approval.test.ts`) and failed before that.
- The last review found two more, each fixed with a test that failed first. A feature that main was moved up to by hand, and
  that git reverted after main changed the same files, could become Done without its work
  (`feature-reverts-doubt.test.ts`, `feature-not-reverted.test.ts`). And after Create PR, a file that main itself deleted
  held up the merge for good (`feature-rejoin-whole.test.ts`).
- When files conflict, the Dev Lead resolves them in a merge that Featra prepared. The test does what the notice says.
- **Limits:** without GitHub there is no Create PR, so the revert is reverted by hand; there, reverting a merge that Featra
  made opens a Done feature again. After more than 20 later commits to the feature's files, Featra doesn't say "reverted"
  and logs why. After a fast-forward or a rebase whose revert got into the branch, it can't tell what the feature had, so
  only reverting the revert on main brings it back. ADR 0037 has the rarer ones.
- The check of that commit found that a feature that seemed reverted could still become Done without its files: once the
  Accept was on the branch, any other file that main changed ended it. Featra now keeps to the files that main and the
  branch share. The tests in `feature-seems-reverted.test.ts` go through Approve, UAT and Create PR, and ended in Done before
  that.
