---
id: STORY-97
type: story
title: Promote facts at hand-in
status: Done
parent: FEAT-12
order: 1
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-97-promote-facts-at-hand-in
pr: "137"
created: 2026-12-11T05:16:06Z
history:
  - at: 2026-12-11T05:16:06Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-11T05:30:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-11T06:10:32Z
    field: status
    from: In Progress
    to: Acceptance
    by: dev-lead
  - at: 2026-12-11T20:12:09Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-11T20:12:09Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

As the person running a project, I want each story and bug to leave what it learned in the project's knowledge files,
so the next session starts from it instead of rediscovering it.

## Acceptance criteria

- [ ] When a story or bug is handed in for acceptance, its session hands Featra the knowledge changes it learned: terms for CONTEXT.md, decisions for decisions.md, answered and new open questions, and how-to notes and gotchas for NOTES.md.
- [ ] A change can add an entry, fix a term or note in place, supersede a wrong decision (a new entry naming the old one, which is marked superseded), or remove an entry this story logged earlier that turned out unneeded. Removing another card's entry is refused.
- [ ] Facts already logged during the work aren't added again.
- [ ] Under Edit, the changes are written onto the story's branch before it goes to acceptance. NOTES.md is created if it's missing.
- [ ] The Accept view lists the changes, grouped by file, with no ticks. A story with none says nothing.
- [ ] CLAUDE.md, AGENTS.md and any file outside the knowledge files can't be changed this way.
- [ ] NOTES.md is a setup item for new projects, like the other knowledge files.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [ ] The hand-in change list and how a session submits it
- [ ] Writing the changes under Edit, with pruning limited to the story's own entries
- [ ] NOTES.md in setup
- [ ] The list in the Accept view
- [ ] Tests: each change kind and the refusals (unit), and an e2e journey that hands in a story under Edit and sees its changes in the Accept view and on the branch

## Notes

- Under Propose edits and Read only this story writes nothing yet and the Accept view shows nothing; STORY-98 and
  STORY-99 add those. Until then they behave as today.
- The session submits a list of changes rather than editing the files itself, so the same list can be reviewed in
  STORY-98 and STORY-99.
- Agents keep logging as they work (decisions of STORY-47).
