# 0062 — UAT: a feature's scenarios and status live on its card, written by a Tester session

Date: 2026-12-08 · Status: proposed

## Context

FEAT-11 adds user acceptance testing (decisions.md, 2026-12-08). With UAT on, a feature whose last story is accepted
waits at UAT instead of going to the merge to main. A Tester session writes the feature's scenarios from the feature's
and stories' descriptions and acceptance criteria, not from the code, and the user runs them in a UAT view (STORY-94
records the results). STORY-93 builds the first part: the setting, the Tester, the saved scenarios, the UAT view and the
Inbox item.

Four questions: where the scenarios and the feature's UAT status are kept, what starts the Tester, who may save the
scenarios, and how the merge to main waits.

## Decision

- **The switch is `uat` in `.featra/config.yaml`**, a project boolean off by default, set in Project settings
  (Workflow). With it off nothing changes: no Tester, no wait, no UAT view in the sidebar.
- **The scenarios are a `## Scenarios` section of the feature's card**, plain Markdown a person can read: one
  `### <title>` per scenario, `Story: <id>`, numbered steps and `Expected: <result>`
  (`packages/work-format/src/uat.ts`). They travel with the card, on the feature's branch while it is in progress, and
  survive a restart because they are written to the card's owner copy like any card edit: the file where the
  feature's branch is checked out, else a commit on it (ADR 0002's ownership; `feature-look.ts`'s `writeFeature`, in the
  card lane). A save replaces the scenarios before it. A separate file was not used: it would
  need its own ownership and merge rules, and the card already moves with the feature.
- **The UAT status is a `uat` event in the card's history**: `writing` when the Tester starts (by `system`), `ready`
  when its scenarios are saved (by `session:<chat>`). The UAT view and the card read the last one. A field in the
  frontmatter was not used: the history already records who and when, which the Inbox item's time needs. When no
  Tester can write, the event says why: `no-tools` when the project's agents get no Featra tools to save with (the MCP
  off, or knowledge read-only, which withholds the whole MCP), so no Tester is started; `failed` when its start failed.
  Either way the user's "Write scenarios again" (`feature.writeScenarios`) starts it once the cause is fixed.
- **A feature waits at UAT** when UAT is on, it is in progress and not accepted, and every story and bug under it is
  Done or Cancelled with at least one Done (`atUat`, built on ADR 0037's `featureFinishRefusal`).
- **The server starts the Tester from state, not from the Accept click** (`packages/server/src/uat-service.ts`). It
  watches each open project's scans; a feature that waits at UAT with no `uat` event yet gets `writing` written to its
  card first, in the card lane, and then a Tester chat on it, sent `testerPrompt`: the feature's and its stories'
  titles, descriptions and criteria, and how to save. Writing `writing` first is the guard: a restart, a second scan or
  a missed change never starts a second Tester. Starting from the Accept handler was not used: a story can finish in
  several ways (Accept, a later Verified, a cancel, an edit), and a restart between them would lose the start.
- **Tester is a sixth built-in role**, editable like the others (the role registry, ADR 0018), id `tester`. New chat
  offers it, and the Featra MCP lists `save_scenarios`, only while the project has UAT on; Settings > Roles lists it
  always, so it can be edited first.
- **Only the feature's Tester saves its scenarios**, through the Featra MCP's `save_scenarios` (`uat.scenarios` on the
  agent socket). The server refuses a chat whose role isn't `tester` or whose card isn't the feature, a feature not
  waiting at UAT, and a scenario whose story isn't the feature's. The input is checked by one rule shared with the MCP
  (`parseScenariosInput`): 1 to 50 scenarios, each one line of at most 500 characters per field, 1 to 20 steps. Only
  the MCP's off switch applies to the save, as for the Dev Lead's summary: it writes the card, no knowledge file.
- **The merge to main waits at Approve.** With UAT on, a feature that isn't accepted can't be accepted or approved from
  its review screen, which says "Waiting for UAT." (`uatWait`). The feature's PR may still open on its own, so its CI
  runs while the user tests. STORY-94's passing run is what accepts it.
- **The Inbox says when a feature is ready to test.** `inbox.watch` adds `ready` items (project, feature, title, when
  the scenarios were saved) beside the requests; each opens the feature's run.
- **The UAT view is in the sidebar only while the current project has UAT on**, read from its Work list (`uat: true`).
  It lists the project's features waiting at UAT with their status and links to each run, and the run links back to
  the card. In STORY-93 the run is read-only.

## Consequences

- The scenarios are reviewable and editable in the card file, and a feature's merge to main carries them into main's
  history with the card.
- A save by hand of a card that drops the `uat` events makes the server start a new Tester; that is the intended way to
  ask for the scenarios again.
- STORY-94 adds the run's results and the accept; STORY-95 sends failures back; STORY-96 runs web apps in the preview.
