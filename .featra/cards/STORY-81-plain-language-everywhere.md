---
id: STORY-81
type: story
title: Plain language everywhere
status: Done
parent: FEAT-21
order: 6
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-81-plain-language
pr: https://github.com/MPiland/featra/pull/108
created: 2026-11-29T22:30:00Z
history:
  - at: 2026-11-29T22:30:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-02T00:21:53Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-02T01:20:00Z
    field: pr
    from: null
    to: https://github.com/MPiland/featra/pull/108
    by: session:story-81
  - at: 2026-12-02T01:20:00Z
    field: status
    from: In Progress
    to: In Review
    by: session:story-81
  - at: 2026-12-02T04:29:12Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-02T04:29:12Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As a builder who isn't an engineer, I can read every screen without knowing tool names, file paths or git jargon.

## Acceptance criteria

- [x] Tool activity in the chat shows a human label ("Updated STORY-12", "Ran tests"), never an mcp__ name or "Tool said:" (test: packages/client/test/components/plain-chat.test.tsx::AC1: tool activity shows a human label, never an mcp__ name > reads a Featra tool under its provider prefix as what it did, with the raw name under the row; packages/client/test/components/plain-chat.test.tsx::AC1: tool activity shows a human label, never an mcp__ name > reads an unknown tool in words made from its name; packages/client/test/components/plain-chat.test.tsx::AC1: tool activity shows a human label, never an mcp__ name > never says Tool said; packages/work-format/test/tool-runs.test.ts::foldToolRuns > folds finished calls of one group in a row into one line that counts them; apps/desktop/e2e/plain-language.spec.ts::STORY-81: a chat's tools read in words, machine detail stays behind Details, and evidence words explain themselves)
- [x] YAML front matter, session ids and temp or worktree paths don't show in the chat or the card; the details stay one click away (test: packages/client/test/components/plain-chat.test.tsx::AC2: front matter, session ids and temp or worktree paths stay out of the chat and the card > leaves them out of a reply, and shows the reply as written under Details; packages/client/test/components/plain-chat.test.tsx::AC2: front matter, session ids and temp or worktree paths stay out of the chat and the card > leaves them out of a card's notes, and shows the notes as written under Details; packages/work-format/test/hidden-detail.test.ts::shownText: front matter > takes front matter out from the middle of a reply, with its code fence; packages/work-format/test/hidden-detail.test.ts::shownText: temp and worktree paths > names a worktree's own folder in words; apps/desktop/e2e/plain-language.spec.ts::STORY-81: a chat's tools read in words, machine detail stays behind Details, and evidence words explain themselves)
- [x] UI copy uses the product's words (merge into the feature, send back) instead of git commands (test: packages/client/test/plain-words.test.ts::AC3: UI copy uses the product's words, not git commands > has no git command or git word in any string the app shows; packages/client/test/plain-words.test.ts::AC3: UI copy uses the product's words, not git commands > says merge into the feature where a PR is opened; packages/server/test/plain-notes.test.ts::AC3: merge notes use the product's words > says what to do without push, pull or check out)
- [x] Verified, Proven and the other evidence words explain themselves in a tooltip (test: packages/client/test/components/evidence-words.test.tsx::AC4: evidence words explain themselves in a tooltip > gives each step of the ladder its definition; packages/client/test/components/evidence-words.test.tsx::AC4: evidence words explain themselves in a tooltip > gives Held and Merged their definitions, with the text read before them in the same mark; apps/desktop/e2e/plain-language.spec.ts::STORY-81: a chat's tools read in words, machine detail stays behind Details, and evidence words explain themselves)
- [x] Every surface passes the critique's minor list: Work truncation, the "0 of 0" row, the Review title, the Back chip, and the stacked focus rings in the switcher (test: packages/client/test/components/minor-list.test.tsx::AC5: the minor list > shows a Work title cut short whole on hover; packages/client/test/components/minor-list.test.tsx::AC5: the minor list > says a feature has no stories yet in words, with no empty bar, never 0 of 0; packages/client/test/components/minor-list.test.tsx::AC5: the minor list > names the feature once in the review's heading, under a quiet Back with its arrow; packages/client/test/components/minor-list.test.tsx::AC5: the minor list > marks a menu's item reached from the keyboard with the focus ring alone, never a ring on a fill; apps/desktop/e2e/plain-language.spec.ts::STORY-81: a chat's tools read in words, machine detail stays behind Details, and evidence words explain themselves)

## Tasks

- [x] One provider-neutral tool-label mapping in work-format, used by the chat, approvals, the Inbox and notifications (ADR 0056)
- [x] Fold runs of finished calls of one kind into one line
- [x] Leave front matter, session ids and machine paths out of replies and card text, with Details
- [x] Reword git words in every UI copy object; a test that reads them all
- [x] Evidence word definitions in one place, shown in the shared tooltip
- [x] Minor list: Work titles on hover, "No stories yet", review heading, Back, one focus mark in menus
- [x] E2E journey with new shots feat21-plain-chat-tools and feat21-plain-evidence-tip
- [x] ADR 0056 and decisions.md
- [x] Review of PR #108: command labels by program, narrow hidden-detail rules, notices and prompts through shownText, the copy-table gate, tooltip placement, quiet tool rows

## Notes

From the whole-app critique of 2026-11-29 (heuristic 2 and the minor observations).

- "Tool said:" is only in the e2e fake agents' own text, never in the app; it was left alone.
- Evidence tooltips are hover-only on the inline words (Held, Merged, Reported), which aren't focusable controls.
- CI found that a closed Details still kept the text as written in the page's text (e2e plain-language, all three OSes). Details now renders that text only while open; plain-chat's AC2 tests gained a regression check that failed before the fix.
- Tests changed because the spec changed (the words shown changed, not what is checked):
  - Tool rows, approval names and notifications: client chat, chat-approvals, chat-questions, story-approval, inbox; desktop notifier, notifier-request; e2e chat, chat-approvals, inbox, nested-subagents, projects-need-you, taskbar-badge.
  - Worktree and check-out wording: work-format card-view, owner-copies, ownership, work-list, abandon; client SettingsView, work-list; server card-actions, copy-actions, feature-start, work-scan-unread, work-scan, ws-work, draft-review-scope; e2e card-pane, work-list.
  - The Reported tip now comes from EVIDENCE_WORDS: client card-evidence.
  - "0 of 0 tasks done" is now "No tasks yet": work-format rollup.
  - The review heading is "FEAT-2 <title>": client review-screen; e2e one-page-layout, review-feature, approve-feature.
- Review of PR #108 (M1-M7, L1-L3, S1, S2) fixed on the same branch; each bug has a regression test that failed first: plain-chat (M1, M6, S2), tool-label (M2, L1), hidden-detail (M3, M4, M5), plain-words (M7), evidence-words (L3, wired through the app), tip-placement (S1).
  - Spec-changed by the review: hidden-detail's session cases ("Started session for you.", "Resumed (session id: ...)."); server claude-rules and work-format chat-rules (an MCP tool named in words); the plain-chat reply fixture and e2e fake-agent-plain (the id labelled "session id"); the reworded notes in work-format abandon, story-hold; client abandon-story, draft-review, merge-story; mcp request-merge; server draft-review-branches, draft-review-reject, draft-writer-safe, feature-start-refusals, story-checks-linked, story-merge-github, story-merge-local, story-prs-open, story-spawn-edge.
  - CI (run 46797765068) found that the Dev Lead's notice, with the story's front matter now left out (M6), quotes the story's own words ("I get a drafted feature"), which the e2e fake agent routed as a draft request. The fake now routes the app's notice by its marker alone, as it already did a story's brief (e2e fake-agent-sdk); this fixed story-notice, accept-story and ci-proven, whose assertions are unchanged.
  - e2e roles raced on this branch (Ubuntu in run 46797765068, macOS in 46801991463): it waited for Reset's file to go, not for the reset prompt to reach the editor, so a late value could land during `fill` and "Be strict." was typed after the built-in prompt. It now waits for the editor to leave "Be picky." before filling; no assertion changed.
