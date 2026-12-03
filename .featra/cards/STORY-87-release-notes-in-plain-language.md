---
id: STORY-87
type: story
title: Release notes in plain language
status: In Progress
parent: FEAT-23
order: 1
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-87-release-notes-in-plain-language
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
---

## Description

As someone downloading Featra, I read the release notes and see in plain words what was added, changed, fixed or removed since the last release, with no story titles, ids or PR numbers.

## Acceptance criteria

- [ ] The repo has a CHANGELOG.md with an Unreleased section and released sections, each grouped under Added, Changed, Fixed and Removed (empty groups left out). It starts with v0.1.0-rc.2's published plain-language changes.
- [ ] A release's notes take their changes from CHANGELOG.md's Unreleased section, under the same headings, and keep the tester, unsigned-build and checksum sections. They no longer list PR titles.
- [ ] Cutting a release moves the Unreleased entries under a heading for that version and date.
- [ ] A release with an empty Unreleased section fails with a short message saying the changelog needs entries, instead of publishing empty notes.
- [ ] A check fails when a changelog entry contains a card id (EPIC-, FEAT-, STORY-, BUG-) or a PR number.
- [ ] docs/releasing.md and the developer guidance say each story adds its plain-language line to Unreleased, and that shaping, release and test-only work adds none.

## Tasks

- [ ] ADR: the changelog is the source of release notes
