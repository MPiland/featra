# Releasing Featra

A release publishes the installers to GitHub Releases (ADR 0040, STORY-65). Pushing a `vX.Y.Z` tag starts it, so only
the maintainer pushes release tags: a tag publishes, with no second step.

## The changelog

`CHANGELOG.md` says in plain words what each release added, changed, fixed or removed, and a release's notes are built
from it (ADR 0060). New changes go under `## [Unreleased]`, grouped under `### Added`, `### Changed`, `### Fixed` and
`### Removed`; a group with nothing in it is left out.

- **Each story adds its line**: the story's developer adds one plain-language line per change a user would notice,
  in the story's own pull request, and review checks it. Say what a user can now do or what is different, as they
  would say it: "Attach images and files to a message", not the story's title.
- **Keep each entry on one line**: one line per entry, `- ` and the whole entry, however long. A wrapped or indented line, a nested
  list, an empty entry, a `* ` bullet or a group other than the four fails the check, so nothing is lost when a release
  is cut.
- **No card titles, ids or PR numbers**: an entry naming a card id (`STORY-87`, `story_87`, `STORY 87`, and the same
  for `EPIC`, `FEAT` and `BUG`), or a pull request or issue number (`#114`, `PR-114`, `GH-114`, `/pull/114`), fails the
  gate and CI (`packages/work-format/test/changelog.test.ts` checks the repo's changelog).
- **Shaping, release and test-only work adds no line**, nor does anything else a user wouldn't notice.

## Cut a release

1. **Cut the version** on a branch for the version-bump pull request. Use SemVer: the builds after `0.1.0-rc.2` are
   `0.2.0-alpha.1`, `0.2.0-alpha.2` and on, then `0.2.0` for a full release. They aren't `0.1.0-alpha.N`, which SemVer
   sorts before `0.1.0-rc.2`, so tag order stays the order of release.

   ```bash
   pnpm release:cut 0.2.0-alpha.1
   ```

   This sets the version in `apps/desktop/package.json`, the one place it is kept, and moves the Unreleased entries in
   `CHANGELOG.md` under `## [0.2.0-alpha.1] - <date>`, with today's date in UTC, leaving Unreleased empty. It fails,
   changing nothing, when Unreleased has no entries (the changelog needs entries before there is anything to release),
   and when `CHANGELOG.md` has a line it can't read, naming each one. Commit both files, open the pull request and
   merge it to main. Main stays protected: the workflow never pushes to it.

2. **Tag that commit on main** with `v` and the version, and push the tag:

   ```bash
   git switch main && git pull
   git tag v0.2.0-alpha.1
   git push origin v0.2.0-alpha.1
   ```

3. **Watch the Release workflow** in the Actions tab. When it's green, the release is on the Releases page.

## What the workflow does

`.github/workflows/release.yml` runs four jobs:

- **Plan** (`tooling/release/plan.ts`) checks the tag against the app's version, and the changelog, before anything is
  built. A tag that doesn't match fails here, naming both versions. So does a pushed tag whose version wasn't cut in
  `CHANGELOG.md`, a changelog with nothing to say ("The changelog needs entries"), and an entry naming a card or PR.
- **Release installers** runs the same package jobs as CI (`package.yml`): each platform's installer is built,
  installed and smoke-tested on its own runner.
- **Notes and checksums** (`tooling/release/prepare.ts`) writes the release notes and `SHA256SUMS.txt`. The notes
  point testers to the tester guide, say the build is unsigned, list what's new from the version's section of
  `CHANGELOG.md` under Added, Changed, Fixed and Removed, and give the checksums. "What's new since" names the last
  release tag this commit came from: a full release counts back to the last full release, past its release
  candidates, and lists their sections too, combined under each group; a pre-release counts back to the last tag of
  any kind below it and lists only its own section.
- **Publish** (`tooling/release/publish.ts`) runs only for a pushed tag, and only when every smoke test passed. It
  checks the tag on GitHub still names the commit the run built, then creates the release with `gh` as a draft holding
  the installers and `SHA256SUMS.txt`, and publishes it. A release is never public with files missing.

0.x versions and versions with a pre-release part (`1.0.0-rc.1`) are published as pre-releases. From 1.0.0 a release
is the latest one.

## Dry runs

Any run that isn't a pushed tag is a dry run: it builds and smoke-tests the installers and writes the notes and
checksums (uploaded as the `release-notes` artifact), but publishes nothing. A dry run's notes list what is under
Unreleased, so they show what the next release would say; once the cut has left Unreleased empty, they list the
version's own section.

- A pull request that changes `release.yml`, `package.yml`, `tooling/release/` or the changelog's rules
  (`packages/work-format/src/changelog.ts`) dry-runs the release.
- **Run workflow** on the Actions tab, or `gh workflow run release.yml -R MPiland/featra --ref <branch>`. GitHub only
  offers manual runs for workflows on the default branch, so this works once `release.yml` is on main.

## If a release fails

Nothing is published unless every job before Publish passed.

- **Publish failed** (an upload, say): the release is left as a draft, which only maintainers see. **Re-run failed
  jobs** on the run: Publish uploads every file to the draft again, replacing any, then publishes it.
- **Plan failed on the changelog**: cut the version (`pnpm release:cut`) or fix the entries in a pull request, then
  move the tag as below.
- **A build or smoke test failed**: fix the cause in a pull request, then delete the tag and push it again on the fixed
  commit. Delete any draft release for the tag on the Releases page first.

  ```bash
  git push origin :refs/tags/v0.2.0
  git tag -f v0.2.0 <fixed commit>
  git push origin v0.2.0
  ```

Publish refuses a tag whose release is already published, and a tag that was moved after the run started.
