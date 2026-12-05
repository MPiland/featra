---
id: STORY-88
type: story
title: Agents keep a plain-language changelog
status: Done
parent: FEAT-23
order: 2
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-88-agents-keep-a-plain-language-changelog
pr: https://github.com/MPiland/featra/pull/118
created: 2026-12-03T00:00:00Z
history:
  - at: 2026-12-03T00:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-04T03:57:01Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-04T04:04:40Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-12-04T05:37:25Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-04T05:37:25Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As a builder using Featra, my agents keep my project's CHANGELOG.md in plain language as they finish work, so I can tell others what changed without rewriting it.

## Acceptance criteria

- [x] The built-in Developer preset tells the agent to add one plain-language line per user-visible change to CHANGELOG.md's Unreleased section, under Added, Changed, Fixed or Removed, with no card titles, ids or PR numbers. (test: packages/work-format/test/agent-changelog.test.ts::AC1: the Developer preset > tells the agent to add a line per change someone using the product would notice, in plain words)
- [x] The built-in Dev Lead preset tells the agent to check that line at review and to write release notes from the changelog in the same style. (test: packages/work-format/test/agent-changelog.test.ts::AC2: the Dev Lead preset > checks the line at review and writes release notes from the changelog in the same style)
- [x] Setting up a new project creates CHANGELOG.md with an empty Unreleased section, unless the project already has one, which is left as it is. (test: packages/server/test/project-setup-plan.test.ts::STORY-88 AC3: a new project gets a CHANGELOG.md, unless it has one > keeps the project's own CHANGELOG.md byte for byte, whatever its format)
- [x] Presets the user has edited are not overwritten. (test: packages/server/test/role-changelog-rule.test.ts::AC4: presets the user has edited are not overwritten > an edited Developer prompt stays the user's own, and its file is left byte for byte)

## Tasks

- [x] Reuse STORY-87's section format

## Notes

- The rules are `DEVELOPER_CHANGELOG_RULE` and `DEV_LEAD_CHANGELOG_RULE` in `packages/work-format/src/roles.ts`, appended to the built-in prompts and built from `changelog.ts`'s `CHANGELOG_FILE` and `CHANGE_GROUP_LIST`.
- A new project's CHANGELOG.md is `newChangelog()` in `changelog.ts`: `formatChangelog` of STORY-87's preamble and an empty Unreleased section. It is in `FEATRA_SCAFFOLD` (Featra init) and a setup item, "CHANGELOG.md", ticked by default. An existing one is kept byte for byte (exclusive writes).
- Edited presets: an override file with its own prompt keeps it; an override that changes only model or effort follows the built-in prompt, so it gets the rule. Nothing is written to projects, so no migration and no ADR.
- End to end (CI): `apps/desktop/e2e/setup.spec.ts` (a new project gets CHANGELOG.md with Unreleased; an existing one is listed as Kept and left as it was) and `apps/desktop/e2e/roles.spec.ts` (Settings > Roles shows the Developer and Dev Lead prompts with the rule).
- Spec changed: the scaffold, setup-item and setup-page lists in STORY-2's and STORY-42's tests now include CHANGELOG.md.
- Review fixes (the user's call, "Only if it exists"): both rules apply only when the project already has a CHANGELOG.md, keep to that file's own format (else Unreleased with Added, Changed, Fixed or Removed), and never create it. The Dev Lead also accepts a story with no line when someone using the product won't notice the change. ADR 0060 amended in place.
- Review fixes: setup finds an existing changelog in any letter case (`changelog.md` is Kept, no second file); regression test `packages/server/test/project-setup-plan.test.ts` > "a changelog named in another case is the project's changelog: kept, and no second one is added" failed before the fix.
- End to end: `apps/desktop/e2e/roles.spec.ts` now starts a Developer chat and checks the system prompt the stand-in SDK received is the built-in prompt, rule included.
