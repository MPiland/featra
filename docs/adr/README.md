# Architecture decision records

An ADR records one architecturally significant decision: one that's hard to reverse, changes a package boundary or a
dependency, or that a future contributor would reasonably question. Smaller decisions go in `decisions.md`.

## Writing one

- Copy the template below to `NNNN-short-title.md`, using the next number.
- Status is `proposed`, `accepted`, `superseded by NNNN` or `deprecated`. Never edit an accepted ADR's decision. Write a
  new ADR that supersedes it, and update the old one's status line.
- Add it to the index.

```markdown
# NNNN — Title

Date: YYYY-MM-DD · Status: proposed

## Context

What forces are at play, and what options were considered.

## Decision

What we're doing.

## Consequences

What becomes easier or harder, and what we must now do.
```

## Index

| ADR                                                                | Title                                                                                                    | Status   |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | -------- |
| [0001](0001-own-ade.md)                                            | Build our own ADE rather than a plugin or fork                                                           | accepted |
| [0002](0002-single-card-ownership.md)                              | Single card ownership, history inside the card                                                           | accepted |
| [0003](0003-computed-rollups.md)                                   | Rollups are computed, never stored                                                                       | accepted |
| [0004](0004-evidence-states.md)                                    | Evidence states                                                                                          | accepted |
| [0005](0005-no-forecast.md)                                        | No forecast                                                                                              | accepted |
| [0006](0006-mcp-default-on.md)                                     | Featra MCP on by default                                                                                 | accepted |
| [0007](0007-claude-via-agent-sdk.md)                               | Claude through the Agent SDK and the user's own `claude`                                                 | accepted |
| [0008](0008-erasable-typescript.md)                                | Erasable TypeScript, no build step for packages                                                          | accepted |
| [0009](0009-linux-supported.md)                                    | Linux is a supported M1 platform                                                                         | accepted |
| [0010](0010-agent-tools-via-mcp.md)                                | Agent tools through MCP, off by default                                                                  | accepted |
| [0011](0011-package-boundaries.md)                                 | Package boundaries: pure domain core, UI, platform                                                       | accepted |
| [0012](0012-local-server-and-index.md)                             | Local server with a rebuildable SQLite index                                                             | accepted |
| [0013](0013-testing-strategy.md)                                   | Tests run real code and fake only the platform                                                           | accepted |
| [0014](0014-quality-gate.md)                                       | OXC for lint and format, with a pre-commit quality gate                                                  | accepted |
| [0015](0015-local-server-process-and-protocol.md)                  | The local server's process model and WebSocket protocol                                                  | accepted |
| [0016](0016-work-list-owner-copies.md)                             | The Work list from owner copies                                                                          | accepted |
| [0017](0017-card-pane-edits-owner-copy.md)                         | The card pane edits the owner copy                                                                       | accepted |
| [0018](0018-chat-sessions-and-providers.md)                        | Chats: a session manager in the server, behind provider adapters                                         | accepted |
| [0019](0019-agent-socket-and-scoped-secrets.md)                    | The Featra MCP reaches the server over a narrow agent socket                                             | accepted |
| [0020](0020-composer-controls-and-context-meter.md)                | Composer controls and the context meter                                                                  | accepted |
| [0021](0021-agents-draft-cards-through-the-mcp.md)                 | Agents draft cards through the MCP; a later call updates in place                                        | accepted |
| [0022](0022-review-a-draft-in-its-chat.md)                         | A draft is reviewed in its chat, as a docked card pane                                                   | accepted |
| [0023](0023-approve-commits-a-draft-reject-deletes-it.md)          | Approve commits a draft's cards, all or nothing; Reject deletes                                          | accepted |
| [0024](0024-start-creates-the-feature-branch.md)                   | Start creates the feature's branch; ownership moves to it                                                | accepted |
| [0025](0025-story-sessions-in-worktrees.md)                        | Story agents are Featra-run sessions, each in its own worktree                                           | accepted |
| [0026](0026-stop-and-resume-story-agents.md)                       | Watching, stopping and resuming a story agent                                                            | accepted |
| [0027](0027-agents-report-on-their-card.md)                        | Agents report on their card with `update_card`; only Reported                                            | accepted |
| [0028](0028-story-agents-report-to-the-dev-lead.md)                | Story agents report to the Dev Lead; it steers with `message_session`                                    | accepted |
| [0029](0029-featra-plugins.md)                                     | Featra plugins: sandboxed UI with a permissioned API                                                     | proposed |
| [0030](0030-native-subagents-nested.md)                            | Native subagents are read-only chats nested under their session                                          | accepted |
| [0031](0031-local-checks.md)                                       | Checks run on this computer, or in CI                                                                    | proposed |
| [0032](0032-story-prs-through-the-users-gh.md)                     | Story PRs through the user's `gh`                                                                        | proposed |
| [0033](0033-proven-from-ci-test-reports.md)                        | Proven from CI's test reports                                                                            | proposed |
| [0034](0034-merging-a-story-into-its-feature.md)                   | Merging a story into its feature                                                                         | proposed |
| [0035](0035-abandoning-a-story.md)                                 | Abandoning a story                                                                                       | proposed |
| [0036](0036-filing-and-placing-bugs.md)                            | Filing and placing bugs                                                                                  | proposed |
| [0037](0037-accepting-a-feature-and-merging-it-to-main.md)         | Accepting a feature and merging it to main                                                               | proposed |
| [0038](0038-scope-baseline-is-the-start-of-the-feature.md)         | The scope baseline is the moment a feature goes in progress                                              | proposed |
| [0039](0039-burn-up-series-on-the-feature-row.md)                  | The burn-up series rides on the feature row                                                              | proposed |
| [0040](0040-installers-with-electron-builder-released-on-tag.md)   | Installers with electron-builder, released on a version tag                                              | proposed |
| [0041](0041-project-needs-one-watch-across-open-projects.md)       | What each project needs: one server watch across the open projects                                       | proposed |
| [0042](0042-changes-asked-before-approving.md)                     | Changes asked before approving a feature                                                                 | proposed |
| [0043](0043-serving-evidence-files.md)                             | Serving evidence files to the app                                                                        | proposed |
| [0044](0044-dev-servers-and-page-capture.md)                       | Dev servers and page capture                                                                             | proposed |
| [0045](0045-design-review-of-screenshots.md)                       | Design review of screenshots                                                                             | proposed |
| [0046](0046-the-windows-session-in-memory-and-direct.md)           | The window's session: in memory and direct                                                               | proposed |
| [0047](0047-the-browser-pane.md)                                   | The Browser pane: a view in the main window, its session and devices                                     | proposed |
| [0048](0048-annotate-the-page.md)                                  | Annotate: an overlay in an isolated world, reports read as untrusted, the list owned by the main process | proposed |
| [0049](0049-send-annotations.md)                                   | Send annotations: attachments on the message, images per provider                                        | proposed |
| [0050](0050-agents-drive-the-browser-pane.md)                      | Agents drive the Browser pane: tools over the Featra MCP, the user's pane, hosts asked first             | proposed |
| [0051](0051-design-tokens-ui-font-and-markdown.md)                 | Design tokens, a bundled UI font and rendered markdown in the chat                                       | proposed |
| [0052](0052-the-standard-composer.md)                              | The standard composer: one box, a row of menus, labelled choices                                         | proposed |
| [0053](0053-one-set-of-controls.md)                                | One set of controls: Button, Dropdown and one field style                                                | proposed |
| [0054](0054-evidence-first-on-the-card.md)                         | Evidence first on the card: the ladder, criteria standing, gaps, one action bar, one tone map            | proposed |
| [0055](0055-one-page-layout-and-auto-save.md)                      | One page layout, and Settings fields that save themselves                                                | proposed |
| [0056](0056-plain-language-tool-labels-and-hidden-detail.md)       | Plain language: tool labels, hidden machine detail and evidence words                                    | proposed |
| [0057](0057-answer-from-the-chat-list.md)                          | Answering a question from the chat list: the Inbox's questions, the chat's own answer                    | proposed |
| [0058](0058-attachments-in-the-composer.md)                        | Attachments in the composer: saved in the data folder, the provider's limits, its own message format     | proposed |
| [0059](0059-dictation-with-the-os.md)                              | Dictation with the OS's own dictation: macOS starts it, Windows says Win+H, none on Linux                | proposed |
| [0060](0060-the-changelog-is-the-source-of-release-notes.md)       | The changelog is the source of release notes, cut in the version-bump pull request                       | proposed |
| [0061](0061-updates-with-electron-updater-from-github-releases.md) | Updates with electron-updater, from the public repo's GitHub Releases, picked by maturity                | proposed |
| [0062](0062-uat-state-on-the-feature-card.md)                      | UAT: a feature's scenarios and status live on its card, written by a Tester session                      | proposed |
| [0063](0063-uat-run-results-and-accept-and-merge.md)               | UAT run: results on the feature's card, the last Pass accepts, and the feature merges once CI passes     | proposed |
| [0064](0064-uat-failures-go-back-and-follow-up-runs.md)            | UAT failures go back to the Dev Lead, and a follow-up run holds only what to run again                   | proposed |
| [0065](0065-uat-runs-in-the-preview.md)                            | UAT runs in the preview, and annotations go with the open scenario                                       | proposed |
| [0066](0066-own-commits-make-the-watch-read-git.md)                | Featra's own commits make the watch read git again                                                       | proposed |
| [0067](0067-knowledge-hand-in-as-a-change-list.md)                 | A story hands in its knowledge as a list of changes, kept on its card                                    | proposed |
| [0068](0068-a-bug-is-checked-at-its-own-commit.md)                 | A bug is checked at its own commit, and its evidence is recorded without moving past it                  | proposed |
| [0069](0069-a-branch-moved-alone-is-looked-at-again.md)            | A branch Featra moves alone is looked at again after the move, and moved back under a new checkout       | proposed |
| [0070](0070-card-checks-share-slots-fairly.md)                     | Card checks share the runner's slots fairly, a replaced run stops at once, and a project sets its limit  | proposed |
| [0071](0071-git-writes-wait-for-a-held-lock.md)                    | Every git write waits briefly for a held lock, and says "Git is busy" if it stays                        | proposed |
| [0072](0072-workflow-settings-wait-for-github-only-so-long.md)     | Workflow settings wait for GitHub only as long as one gh call, and load once                             | proposed |
| [0073](0073-a-new-session-may-ask-for-the-proxy-script-once.md)    | A session may start fetching the proxy script as it is made; nothing waits on it                         | proposed |
| [0074](0074-nothing-merges-here-when-github-has-the-say.md)        | Nothing merges on this computer when GitHub has the say, or when Featra can't tell                       | proposed |
| [0075](0075-a-card-is-committed-as-featra-wrote-it.md)             | In a checkout, a card is committed as Featra wrote it, never as the disk has it                          | proposed |
| [0076](0076-a-merged-story-can-be-marked-done-unverified.md)       | The user can mark a merged story done though it isn't verified                                           | proposed |
| [0078](0078-the-changes-pane-reads-the-folder-while-open.md)       | The Changes pane reads a chat's folder again and again while it is open, and only reads                  | accepted |
| [0079](0079-comments-on-changed-lines-are-part-of-the-draft.md)    | Comments on changed lines are part of the chat's draft, and keep the code they were made on              | proposed |
