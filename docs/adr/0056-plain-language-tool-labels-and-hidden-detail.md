# 0056 — Plain language: tool labels, hidden machine detail and evidence words

Date: 2026-12-01 · Status: proposed

Builds on ADR 0051 (design tokens and the readable chat), ADR 0053 (one set of controls) and ADR 0054 (evidence first
on the card).

## Context

The whole-app critique of 2026-11-29 found that the app talks like its plumbing:

- A tool row read as the tool's raw name, such as `mcp__featra__update_card` or `Bash`, then its input.
- Replies and card text showed YAML front matter, session ids, and temp or worktree paths.
- Copy told the user to push, pull or check out, and named worktrees.
- The evidence words (Reported, Verified, Proven, Accepted, Held, Merged) were never explained.

## Decision

- **One tool-label mapping, in work-format** (`work-format/src/tool-label.ts`). It is pure and provider-neutral.
  - `toolLabel(name, input)` gives `{ done, ask, group?, quotes? }`: what the call did ("Read app.ts", "Ran tests",
    "Updated STORY-12") and what it asks to do ("Run tests"), for an approval, the Inbox and a notification.
  - `baseToolName` strips a provider's server prefix (`mcp__server__`, `server.` or `server/`), so Featra's tools
    read the same under any provider.
  - Built-in tools and Featra's own tools have their own labels. A command reads by what it does (tests, installs,
    checks, a build), never the command line.
  - A tool the map doesn't know reads as words made from its name ("create_issue" is "Created issue"), or
    "Used <name>". No row ever shows an `mcp__` name.
  - The client, the Inbox and the desktop notifier all read it. No other module names a tool for the user.
- **Calls fold.** Two or more finished, successful calls of the same group in a row (reads, edits, searches, web)
  show as one line, "Read 3 files" (`work-format/src/tool-runs.ts`). The line opens to each call's own row. A failed
  call, one waiting on the user, or one still running never folds.
- **The raw detail stays one click away.** An open tool row shows the raw tool name, then its input and result.
- **Machine detail is left out of what is shown, never deleted** (`work-format/src/hidden-detail.ts`).
  - `shownText` takes out front matter, session ids, temp paths, and a worktree's prefix (keeping the path inside
    the story's folder). The reply and a card's story and notes show what is left.
  - Whenever something was left out, a Details disclosure (`components/MoreDetails.tsx`) shows the text as written.
    The editor always edits the text as written.
- **Product words, not git words.** Copy says "merge into the feature", "send back", "switch the project to" and "the
  story's folder" or "the story's branch". It names a branch only where the user needs it. `plain-words.test` reads
  every copy object the UI shows and fails on a git command or git word.
- **Evidence words explain themselves.** Their definitions live in one place, `EVIDENCE_WORDS` in
  `work-format/src/evidence-ladder.ts`. `EvidenceWord` and the ladder's steps show them in the shared `[data-tip]`
  tooltip, with a dotted underline on the inline words.

## Consequences

- A new tool, Featra's or a provider's, gets its label in `tool-label.ts`, not in a view. Until it does, it reads in
  words made from its name.
- A new view that shows agent-written text runs it through `shownText` and offers `MoreDetails` when anything was
  left out.
- A new copy string with a git command fails `plain-words.test`.
- A new evidence word gets its definition in `EVIDENCE_WORDS`. The tooltip is hover-only on the inline words, which
  aren't focusable. The same words are said in full where the card's actions offer them.
