# 0060 — The changelog is the source of release notes

Date: 2026-12-03 · Status: proposed

Amends ADR 0040's notes ("Notes come from git, not the GitHub API").

## Context

Until now a release's notes listed the pull requests merged since the last release, by title and number, and cards
merged locally by id and title (ADR 0040, STORY-65). Those titles are written for the team: "STORY-84: attach images and
files (#110)" tells a tester little. The v0.1.0-rc.2 notes were rewritten by hand in plain words, grouped under Added,
Changed and Fixed. The user decided (decisions.md, 2026-12-03) that release notes and changelogs always read that way,
with no card titles, ids or PR numbers, that each story's developer writes its own line, checked at review, and that
Featra calls no model for it.

Two questions followed. Where do the words live between releases? And how does a release record which words went out,
when main is protected and the release workflow, started by a tag, must not push to it?

## Decision

- **`CHANGELOG.md` at the repo's root, in Keep a Changelog's shape.** `## [Unreleased]` first, then
  `## [<version>] - <YYYY-MM-DD>` per release, each grouped under `### Added`, `### Changed`, `### Fixed` and
  `### Removed`, in that order, as `- ` lists, one line per entry. A group with no entries is left out. It starts
  with v0.1.0-rc.2's published changes.
- **One set of rules, in work-format.** `packages/work-format/src/changelog.ts` reads, writes, cuts and checks the
  format. It imports nothing, so the release tooling runs it with plain `node` (the release jobs don't install the
  workspace), and STORY-88 uses the same module for the changelog Featra gives new projects.
- **Stories write the words.** Each story's developer adds one plain-language line per change a user would notice to
  Unreleased in the story's pull request; review checks it. Shaping, release and test-only work adds none.
- **In other projects, only a changelog that exists** (the user's call, STORY-88). The built-in Developer and Dev Lead
  presets carry the rule for any project Featra runs: add, and check at review, one plain-language line per change
  someone using the product would notice, but only when the project already has a `CHANGELOG.md`, keeping to that
  file's own format, or to Unreleased with Added, Changed, Fixed and Removed when it has none. A story with no such
  change adds none. Agents never create the file. Project setup offers a new `CHANGELOG.md` in this format, with an
  empty Unreleased section, and keeps one the project has, in any letter case.
- **A check, in the gate.** An entry naming a card id (`STORY-87`, `story_87`, `STORY 87`, for each card type) or a
  pull request or issue number (`#114`, `PR-114`, `GH-114`, `/pull/114`), a heading or line out of the format (a
  wrapped line, a nested list, an empty entry, an unknown group), or a missing or repeated section fails. It runs as a work-format
  unit test on the repo's own `CHANGELOG.md`, so it runs in the content gate too: a commit that changes only Markdown
  still checks it. The release's Plan job runs it again.
- **The version is cut in the version-bump pull request.** `pnpm release:cut <version>` (`tooling/release/cut.ts`)
  sets the version in `apps/desktop/package.json` and moves the Unreleased entries under a section for that version
  and today's date in UTC, in one step, so the two can't drift. It fails, changing nothing, when Unreleased has no
  entries or the changelog fails the check, since a line it can't read would be lost; and it writes neither file
  unless it can write both.
  The pull request merges to main like any other; the maintainer then tags that commit. The workflow never writes to
  main: only Publish has write access, and only to create the release.
- **The notes take the version's section.** Plan fails a pushed tag before anything is built when the changelog has
  no section for the version (it wasn't cut), has no entries ("The changelog needs entries"), or fails the check. The
  notes job lists that section under "What's new since <last tag>"; a full release adds its pre-releases' sections
  since the last full release, combined under each group, as it says what's new since that release. A dry run lists
  Unreleased while it has entries, so its notes show what the next release would say, and the version's section once
  the cut has emptied it.
- **The rest of the notes stay**: a pointer to the tester guide and GitHub Issues, the unsigned-build note with the
  install guide, and the SHA-256 checksums. The For testers section, written by hand for v0.1.0-rc.2, is now built.
  The notes no longer read merge commits.

### Options not taken

- **The workflow moves Unreleased after publishing**, pushing to main or opening a pull request. Pushing needs a token
  that bypasses main's protection; a bot pull request needs write access for pull requests and a second merge after
  every release. Both make the release job write to the repo beyond its own release.
- **Notes from Unreleased at tag time, cut afterwards by hand.** Two steps where one does, and a forgotten cut leaves
  the next release listing the last one's changes again.
- **Pull request bodies as the source.** The words would live outside the repo, and need the GitHub API to gather.

## Consequences

- Release notes say what changed in a user's words; the team's titles and numbers stay on cards and pull requests.
- A story without a user-visible change has nothing to add, and a release with nothing under Unreleased can't be cut.
- The version and its changelog section change together in one reviewed pull request.
- Every story pull request touches `CHANGELOG.md`, so two open stories may both add lines to Unreleased: git merges
  them unless they land on the same line, a conflict that takes seconds to settle.
- Words still depend on the developer and the reviewer: the check catches ids and PR numbers, not unclear wording.
