---
id: STORY-99
type: story
title: Review facts in the Inbox
status: Done
parent: FEAT-12
order: 3
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-99-review-facts-in-the-inbox
pr: "139"
created: 2026-12-11T05:16:06Z
history:
  - at: 2026-12-11T05:16:06Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-12T04:30:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-12T05:13:01Z
    field: status
    from: In Progress
    to: Acceptance
    by: dev-lead
  - at: 2026-12-12T07:50:12Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-12T07:50:12Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

As the person running a project where agents may only read the knowledge files, or where stories finish without my
acceptance, I still want to approve what they learned.

## Acceptance criteria

- [ ] Under Read only, or under Propose edits with acceptance off, a story's or bug's knowledge changes become one Inbox item when it finishes. The work itself isn't held back.
- [ ] The item lists each change, ticked, and each can be unticked or reworded, as in the Accept view.
- [ ] Approving writes the kept changes to the branch the work merged into, as a commit by the user. Dismissing drops them all.
- [ ] If a file changed since the facts were proposed so a change no longer fits, that change says so and isn't written. The rest still are.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [ ] The Inbox item and its review
- [ ] Writing approved changes to the merged-into branch
- [ ] Changes that no longer fit
- [ ] Tests: which projects get an Inbox item, and stale changes (unit); an e2e journey that approves an item under Read only and finds the facts on the branch

## Notes

- Builds on STORY-98's review list.
- Under Read only the agent changes nothing; the write is the user's, from the Inbox.
