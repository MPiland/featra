---
id: BUG-29
type: bug
title: Settings Workflow shows two Loading… lines
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-29-settings-one-loading
pr: "164"
created: 2026-11-17T13:08:40Z
history:
  - at: 2026-11-17T13:08:40Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-21T15:12:24Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-21T15:12:24Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

In the FEAT-8 Settings screenshot (`feat-8-settings-auto-merge-on`: Workflow, project scope, 1280×800), two
"Loading…" lines sit under the Agents group after the rest of the page has loaded.

They are the Checks section (`ProjectChecks.tsx`, `CHECKS_PAGE_COPY.loading`) and the Pull requests section
(`ProjectPrs.tsx`, `PRS_PAGE_COPY.loading`). Each calls `checks.load(dir)` on its own, so the same server call runs
twice. On the server, `checkSettings.load` (`packages/server/src/check-settings.ts`) scans the project, then waits on
GitHub detection (`detectGithub` and `detectGithubUse`, which run git and gh) and the command proposals from files
before it answers. The rest of the page comes from the workflow config, which answers first, so both sections show
"Loading…" until that detection is done.

A failed call does resolve to a view with an `error`, but nothing bounds the wait: if detection hangs (gh stuck on
auth or the network), both sections stay on "Loading…" for good, with no message.

## Acceptance criteria

- [x] The Workflow page shows no lingering Loading text once its settings are loaded
- [x] Any part that fails to load says so, rather than staying on Loading

## Tasks

## Notes

Found in the STORY-62 screenshot review (PR #67, CI run 44064172411).

Fix (developer, 2026-12-20): the checks bridge shares one `checks.load` per folder while it runs, so the sections
wait on one answer. The server starts GitHub detection with the load and waits for it only as long as one `gh` call
(15 s, ADR 0072); past that the Checks reason and the Pull requests line say `Couldn't check GitHub. Open this page
again to retry.` and the rest loads. Detection goes on and is cached, so the next visit shows its answer.

Proof: AC1 by `packages/client/test/components/settings/workflow-loading.test.tsx` (one load, no Loading once it
answers) and the `bug-29-settings-workflow-loaded` shot in `apps/desktop/e2e/auto-merge-story.spec.ts`. AC2 by
`packages/server/test/check-settings-bound.test.ts` (a hung `gh` ends at the limit, on a clock moved by hand) and the
failed-load and GitHub-unchecked tests in `workflow-loading.test.tsx`.

Review of PR #164 (developer, 2026-12-21): a save after a hung detection no longer waits the limit again (a late
detection answers as unchecked until it settles), and with nothing chosen and GitHub unchecked no place is shown as
chosen, so either can be picked. Proof in the same two test files.
