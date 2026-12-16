---
id: BUG-76
type: bug
title: Work shows Set up project for a project that is set up
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-76-setup-status
pr: null
created: 2026-12-15T17:30:00Z
history:
  - at: 2026-12-15T17:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-16T09:00:00Z
    field: status
    from: New
    to: In Progress
    by: session:bug-76
  - at: 2026-12-16T09:40:00Z
    field: status
    from: In Progress
    to: In Review
    by: session:bug-76
  - at: 2026-12-16T18:07:03Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-16T18:07:03Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

In CI, on Windows, Work showed the "Set up project" page for a project that was already set up, so the work list
never showed. The setup page shows when the server's `setup.status` answers anything but "ready" for the project
when it opens (`useProjectSetup.tsx`, `project-setup.ts`). It may be a real race at launch, where the status answers
not-ready for a set-up project.

## Acceptance criteria

- [x] The cause is found: why `setup.status` answered not-ready, or why the page showed, for a project with `.featra/` in a git repository.
- [x] A regression test that reproduces it, without depending on timing luck, fails before the fix.

## Tasks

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
- 2026-12-16 (session:bug-76), found: the window's trace (`electron-16.zip`, `trace.trace`) holds one console error,
  at launch, before the test did anything: the page's WebSocket to the server failed with
  `net::ERR_NO_BUFFER_SPACE` (Windows' WSAENOBUFS, a transient socket error). Every call waiting on that connect
  rejected with "Featra's local server isn't running", including the setup status the page asks once, when the project
  opens. `serverSetup.status` turns a transport failure into `{ state: "error" }`, and any answer but "ready" shows the
  page. Watches try again after `REWATCH_MS`, so the chat, list and card all came back; the status was never asked
  again, so Work kept the page. The page's own plan, read later on the healthy connection, found git and `.featra/`
  (hence "Kept"). The trace proves the page's first connect failed; the code shows the path from that failure to the
  page. The status answer itself isn't in the trace, so that it was this error and not `no-featra` is read from the
  code, not seen.
- Fix: a status check that never reached the server (`unreachable`: the server unavailable or the connection lost) is
  no answer about the project. `useProjectSetup` shows no page for it and asks again after `REWATCH_MS`, as a dropped
  watch does, until the server answers; an error the server answers (a missing folder, a git failure) still shows the
  page with Try again. Regression test `packages/client/test/components/setup-status-retry.test.tsx` (real hook,
  bridge and client; only the socket and clock faked) failed on the old code with "expected { …(10) } to be null"
  and passes now.
- 2026-12-16 (session:bug-76), after review:
  - The server client now rejects every way a call fails to reach the server with one of the two messages: the host
    failing to hand out the endpoint or the socket failing to open is "the server unavailable"; a socket that is closing
    or refuses the frame is "the connection lost". Before, those reached the hook as other text, so they still showed
    the page and were never asked again. Tests in `packages/client/test/server-client.test.ts` failed first: the endpoint
    and socket-creation cases received the raw error text, the refused frame received "Failed to execute 'send'…", and
    the closing-socket call never settled (timed out).
  - `setup-status-retry.test.tsx` adds a project switched to while a check waits to try again (only the new project is
    asked) and a re-check after Done that can't reach the server (the page stays away).
  - Work no longer shows "No cards yet." under the error while the server can't be reached and no list has come; the
    alert shows alone until a list arrives. `packages/client/test/components/work-list-unreachable.test.tsx` failed
    first with "expected <p class="meta"></p> to be null".
  - Filed BUG-79: a late close from an old socket can drop a new connection.
- 2026-12-16 (session:bug-76), after re-review:
  - The UAT view had the same flaw, from before this fix: `useUatApp` (`uat-nav.tsx`) read the empty list beside an
    error-first update as "UAT is off" and moved the UAT view back to Work. It now waits for a list the server sent
    (`listed`). Test in `packages/client/test/components/uat.test.tsx` (switching from UAT to a project the server can't
    reach yet stays on UAT) failed first with `Unable to find an accessible element with the role "region" and name
    "UAT"`: Work, with its error, had replaced it.
  - The client's two transport errors keep the failure underneath as their `cause`; the messages are unchanged.
