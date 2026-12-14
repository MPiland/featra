---
id: FEAT-12
type: feature
title: Knowledge promotion
status: done
parent: EPIC-2
order: 12
origin: planned
created: 2026-11-04T23:00:00Z
history:
  - at: 2026-11-04T23:00:00Z
    field: status
    from: null
    to: draft
    by: user
  - at: 2026-12-11T05:16:06Z
    field: status
    from: draft
    to: approved
    by: user
  - at: 2026-12-11T05:16:06Z
    field: status
    from: approved
    to: active
    by: dev-lead
  - at: 2026-12-14T13:52:25Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-14T13:52:25Z
    field: status
    from: active
    to: done
    by: user
---

## Description

Today what a story's session learns stays in its chat unless it happened to log a decision. With knowledge promotion,
every story and bug ends by putting what it learned into the project's knowledge files, under the project's "Agent
access to project knowledge" setting.

- At hand-in, before the work goes to acceptance, the session promotes durable facts while it still has the context:
  - domain terms into CONTEXT.md;
  - decisions not yet logged into decisions.md (an ADR for big ones);
  - answered open questions moved from open-questions.md into decisions.md, and new open questions added;
  - how-to notes and gotchas (build quirks, test traps, commands) into NOTES.md at the project root.
- Agents keep logging as they work. The hand-in adds only what's missing, and prunes the story's own entries that
  turned out unneeded (reversed, replaced or trivial). Other work's entries are never pruned.
- An older fact found wrong is corrected: terms and notes are fixed in place; a wrong decision keeps its history, with a
  new entry that supersedes it and the old one marked superseded. CLAUDE.md and AGENTS.md are never touched.
- **Edit**: the changes are written onto the story's branch, and the Accept view lists them, with no approval step.
- **Propose edits**: the Accept view lists each change ticked; you can untick or reword it, and accepting writes the
  ticked ones.
- **Read only**, or a project with acceptance off: the changes wait as an Inbox item, where you keep, drop or reword
  them; approving writes them to the branch the work merged into.

Stories, in order: STORY-97 Promote facts at hand-in; STORY-98 Review facts when accepting; STORY-99 Review facts in the
Inbox. Each builds on the one before it.

## Depends on

- FEAT-3 Sessions and roles
- FEAT-6 PRs, CI, merges and bugs
- FEAT-9 Approval screen (the Accept view)
