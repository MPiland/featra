---
id: BUG-143
type: bug
title: After a restart, a merge notice can name the wrong merger, and an unreadable feature card is silent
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
created: 2026-12-30T16:40:38Z
history:
  - at: 2026-12-30T16:40:38Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T14:49:19Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T14:49:19Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** Two rare leftovers of BUG-126, both while a feature's folder is missing. Nothing merges wrongly.

- Featra merges a story's PR on its own, but can't finish the story, and restarts. If the Dev Lead is told of it again,
  because something else is left behind, the notice says the PR was merged "on GitHub", not "on its own".
- The feature's card, as last committed on its branch, can't be read. Its stories then wait, and nobody is told: there is
  no notice to the Dev Lead and nothing in the log.

## Acceptance criteria

- [x] A story that Featra merged is said to be merged on its own, also after a restart
- [x] A PR that the user merged on GitHub is still said to be merged on GitHub
- [x] The Dev Lead is told once that a story waits because its feature's card can't be read, and which card
- [x] A regression test per case fails before the fix

## Tasks

## Notes

- Found by the second review of PR #207.
- `before` in `story-merge.ts` only knows that the PR was already merged, not who merged it.
- `auto-merge-ready.ts` doesn't try a story whose feature's committed card can't be read.
- Fixed so: `auto-merge.json` keeps that Featra asked GitHub to merge the story, and what the Dev Lead was told. The
  notice names the feature's card that can't be read.
- Limit: when GitHub gave no clear answer to Featra's merge and the user then merges it by hand, the notice says "on its own".
- Tests: `auto-merge-asked.test.ts`, `auto-merge-feature-folder.test.ts`.
