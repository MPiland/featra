---
id: BUG-76
type: bug
title: Work shows Set up project for a project that is set up
status: New
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
created: 2026-12-15T17:30:00Z
history:
  - at: 2026-12-15T17:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

In CI, on Windows, Work showed the "Set up project" page for a project that was already set up, so the work list
never showed. The setup page shows when the server's `setup.status` answers anything but "ready" for the project
when it opens (`useProjectSetup.tsx`, `project-setup.ts`). It may be a real race at launch, where the status answers
not-ready for a set-up project.

## Acceptance criteria

- [ ] The cause is found: why `setup.status` answered not-ready, or why the page showed, for a project with `.featra/`
      in a git repository.
- [ ] A regression test that reproduces it, without depending on timing luck, fails before the fix.

## Notes

- Run 49591548528 (PR #150 at fb23e630, E2E on Windows): `card-evidence.spec.ts:172` ("STORY-79 AC6: a PR merged on
  GitHub shows as merged…") timed out after 30 s at `apps/desktop/e2e/proven-story.ts:105`, waiting for the
  "Shaping" button in Work. Not on the known-flake list; not seen in the 60 CI runs before it.
- Before that line the test had drafted FEAT-2 in a chat, approved it (the repo came back clean) and started it (the
  `feature/2-shaping` branch was there). Work was opened for the first time after that.
- The window screenshot: Work shows "Set up project". Git is "Required" and ticked, the Featra folder is "Kept" (so
  `.featra/` was there when the page read it), and CONTEXT.md, decisions.md, open-questions.md, NOTES.md, docs/adr/,
  CHANGELOG.md and .gitignore are offered, ticked. The sidebar lists the Shaping chat.
- main.log has only the start lines (started, tray, project, server listening, window shown, page connected): no
  server error and no slow-step line.
- The status is checked once, when the project opens: `git rev-parse --is-inside-work-tree` and a stat of `.featra/`.
  An error answer or a `no-featra` answer would both show the page. The trace doesn't hold the websocket frames, so
  which one came back isn't known.
- The same flow (`provenStory`) passed in the other Windows specs of that run, and the test passed on Ubuntu and macOS.
