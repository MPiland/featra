---
id: STORY-98
type: story
title: Review facts when accepting
status: Done
parent: FEAT-12
order: 2
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-98-review-facts-when-accepting
pr: "138"
created: 2026-12-11T05:16:06Z
history:
  - at: 2026-12-11T05:16:06Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-11T14:00:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-11T21:45:16Z
    field: status
    from: In Progress
    to: Acceptance
    by: dev-lead
  - at: 2026-12-12T04:09:02Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-12T04:09:02Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

As the person accepting a story, I want to check what it's adding to the project's knowledge before it goes in, under
"Propose edits".

## Acceptance criteria

- [ ] Under Propose edits, a handed-in story's knowledge changes wait instead of being written, and the Accept view lists each one, ticked.
- [ ] Each change can be unticked, and its wording can be edited in place.
- [ ] Accepting writes the ticked changes, as edited, onto the story's branch before it merges. Unticked ones are dropped.
- [ ] Sending the story back keeps its pending changes, and the next hand-in replaces them.
- [ ] Bugs work the same way.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [ ] Holding the changes under Propose edits
- [ ] Ticks and inline editing in the Accept view
- [ ] Writing the kept changes on accept
- [ ] Tests: keep, drop and edit rules (unit), and an e2e journey that unticks one change, edits another and accepts

## Notes

- Builds on STORY-97.
