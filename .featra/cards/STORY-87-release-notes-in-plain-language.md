---
id: STORY-87
type: story
title: Release notes in plain language
status: Done
parent: FEAT-23
order: 1
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-87-release-notes-in-plain-language
pr: https://github.com/MPiland/featra/pull/115
created: 2026-12-03T00:00:00Z
history:
  - at: 2026-12-03T00:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-03T14:54:23Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-03T15:52:39Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-12-03T16:47:50Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-03T16:47:50Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As someone downloading Featra, I read the release notes and see in plain words what was added, changed, fixed or removed since the last release, with no story titles, ids or PR numbers.

## Acceptance criteria

- [x] The repo has a CHANGELOG.md with an Unreleased section and released sections, each grouped under Added, Changed, Fixed and Removed (empty groups left out). It starts with v0.1.0-rc.2's published plain-language changes. (test: packages/work-format/test/changelog.test.ts::the repo's own CHANGELOG.md (STORY-87) > has an Unreleased section, then v0.1.0-rc.2's published plain-language changes, grouped)
- [x] A release's notes take their changes from CHANGELOG.md, under the same headings: from the version's cut section (a full release adds its pre-releases' sections since the last full release), or from Unreleased on a dry run. They keep the tester, unsigned-build and checksum sections, and no longer list PR titles. (test: tooling/test/release/prepare.test.ts::the notes job, end to end (STORY-87) > cut in the version-bump PR, a release's notes say what changed in plain words, with no PR titles)
- [x] Cutting a release moves the Unreleased entries under a heading for that version and date. (test: tooling/test/release/cut.test.ts::cutting a release in its version-bump pull request (STORY-87) > sets the app's version and moves the Unreleased entries under that version and today's date)
- [x] A release with an empty Unreleased section fails with a short message saying the changelog needs entries, instead of publishing empty notes. (test: tooling/test/release/prepare.test.ts::the notes job, end to end (STORY-87) > fails a release whose Unreleased section is empty, saying the changelog needs entries, and writes no notes)
- [x] A check fails when a changelog entry contains a card id (EPIC-, FEAT-, STORY-, BUG-) or a PR number. (test: packages/work-format/test/changelog.test.ts::the changelog check (STORY-87) > names each bad line of a changelog: ids, PR numbers and lines out of the format)
- [x] docs/releasing.md and the developer guidance say each story adds its plain-language line to Unreleased, and that shaping, release and test-only work adds none. (test: tooling/test/release/changelog-docs.test.ts::the changelog's guidance (STORY-87) > docs/releasing.md and the coding standards say each story adds its line to Unreleased, and what adds none)

## Tasks

- [x] ADR: the changelog is the source of release notes

## Notes

- How the version move fits the release flow: `pnpm release:cut <version>` in the version-bump PR sets the app's version and moves Unreleased under `## [<version>] - <date>`; the maintainer tags the merged commit. Plan fails a pushed tag whose version wasn't cut. The workflow never writes to main (ADR 0060).
- The changelog rules are in `packages/work-format/src/changelog.ts` (import-free) for STORY-88 to reuse.
- The For testers section was written by hand in the v0.1.0-rc.2 notes; the notes now build it.
- Spec changed: STORY-65's tests of the PR-title listing (`mergedPullRequests`, the PR-title notes, the local-merge listing) went with that code; the notes job's tag, hook-variable and installer tests now assert "What's new since" instead of "Changes since".
- The builds after 0.1.0-rc.2 are 0.2.0-alpha.N, from v0.2.0-alpha.1 (the user's call, 2026-12-03): 0.1.0-alpha.N would sort before rc.2. v0.2.0-alpha.1's notes say what's new since v0.1.0-rc.2.
- Review fixes (PR #115): a full release lists its pre-releases' sections since the last full release (decisions.md, 2026-11-19); `release:cut` refuses a changelog that fails the check and writes neither file unless it can write both; Plan reads the version and changelog from its working folder, with failing-case tests; a wider id/PR check; one line per entry.
- Spec changed (review): a dry run now prefers Unreleased while it has entries (`changes.test.ts` 'are the Unreleased entries for a dry run, before the cut and after it while Unreleased has entries' replaced 'are the version's own section once it was cut, for a release and a dry run alike'); the parse test no longer joins wrapped lines, which are now a check problem; the check's pull-request message now says "a pull request or issue number"; a repeated section is reported at its own heading's line; AC2 reworded to match what was built.
