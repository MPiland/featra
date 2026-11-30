---
id: STORY-77
type: story
title: Design tokens and a readable chat
status: Done
parent: FEAT-21
order: 1
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-77-design-tokens-readable-chat
pr: https://github.com/MPiland/featra/pull/103
created: 2026-11-29T22:30:00Z
history:
  - at: 2026-11-29T22:30:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-11-30T18:15:53Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-11-30T19:13:59Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-11-30T20:21:48Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-11-30T20:21:48Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As a builder, I read a story's chat in a calm, centred column where agent replies look like formatted text, and every screen shares one spacing, type and corner scale.

## Acceptance criteria

- [x] tokens.css defines spacing, type size, line height, weight and radius scales, and an on-accent text colour. Every stylesheet uses them; a test fails on a raw px font-size, padding, gap, margin or radius, on a raw white, and on any var() that isn't defined (test: packages/client/test/styles-lint.test.ts::the app's stylesheets > use only tokens for spacing, type, corners, white and outlines, and name only defined properties; packages/client/test/styles-lint.test.ts::the app's stylesheets > define spacing, type size, line height, weight and radius scales and an on-accent colour; packages/client/test/styles-lint.test.ts::the app's stylesheets > reads every stylesheet index.css imports; packages/client/test/styles-lint.test.ts::the token rules > flag a raw px font size, padding, gap, margin and radius; packages/client/test/styles-lint.test.ts::the token rules > allow px in widths, borders and tokens, and zero spacing; packages/client/test/styles-lint.test.ts::the token rules > flag a raw white in any spelling, outside the colour tokens; packages/client/test/styles-lint.test.ts::the token rules > flag a var() no stylesheet defines, in any sheet, and accept one another sheet defines; packages/client/test/styles-lint.test.ts::the token rules > flag a raw weight, a unitless line height and an outline that isn't the ring; packages/client/test/styles-lint.test.ts::the token rules > ignore comments and report the line a declaration starts on; packages/client/test/styles-lint.test.ts::the token rules > flag a raw rem or em on a spacing, type or corner property; packages/client/test/styles-lint.test.ts::the token rules > flag a raw length held in a custom property outside tokens.css, but for the listed grid; packages/client/test/styles-lint.test.ts::the token rules > read a rule's last declaration with no semicolon, and a property in capitals; packages/client/test/styles-lint.test.ts::the token rules > flag a weight and a unitless line height inside the font shorthand; packages/client/test/styles-geometry.test.ts::the token measures > start a feature's toggle in the caret column, and indent a story title 18 px; packages/client/test/styles-geometry.test.ts::the token measures > keep the card pane's handle and a read-only value where they were)
- [x] The app bundles its UI font, so text looks the same on Windows, macOS and Linux (test: packages/client/test/styles-lint.test.ts::the app's stylesheets > set the body in the bundled UI font first; apps/desktop/e2e/readable-chat.spec.ts::a chat reads well: the bundled font, a formatted reply, one reading column, a framed composer and the accent focus ring)
- [x] The transcript and the composer share one centred reading column of at most 760px. Your messages sit at the column's right edge, not the window's (test: packages/client/test/components/readable-chat.test.tsx::AC3: the transcript sits in one reading column > holds every message, the user's and the agent's, in the one column; packages/client/test/styles-geometry.test.ts::the token measures > line the composer up with the transcript's column, scrollbar and all; apps/desktop/e2e/readable-chat.spec.ts::a chat reads well: the bundled font, a formatted reply, one reading column, a framed composer and the accent focus ring)
- [x] Agent replies render markdown: headings, lists, code blocks, inline code, links and tables. Raw markdown symbols don't show (test: packages/client/test/components/readable-chat.test.tsx::AC4: an agent's reply renders its markdown > shows headings, lists, code blocks, inline code and tables, with no markdown symbols; packages/client/test/components/readable-chat.test.tsx::AC4: an agent's reply renders its markdown > opens an https link in the OS browser, not in the app; packages/client/test/components/readable-chat.test.tsx::AC4: an agent's reply renders its markdown > shows any other link as its text, with nothing to follow; packages/client/test/components/readable-chat.test.tsx::AC4: an agent's reply renders its markdown > never renders raw HTML or fetches an image; packages/client/test/components/readable-chat.test.tsx::AC4: an agent's reply renders its markdown > keeps a single tilde as written, so a path such as RUNNER~1 isn't struck through; packages/client/test/components/readable-chat.test.tsx::AC4: an agent's reply renders its markdown > leaves the user's own message as typed; packages/client/test/components/readable-chat.test.tsx::AC4: an agent's reply renders its markdown > sets its headings under the page's own: # is an h3, and the levels below stop at h6; packages/client/test/styles-geometry.test.ts::the token measures > let a wide table in a reply scroll, not break its words; apps/desktop/e2e/readable-chat.spec.ts::a chat reads well: the bundled font, a formatted reply, one reading column, a framed composer and the accent focus ring)
- [x] A story's opening brief is collapsed to its title, with the full text one click away (test: packages/work-format/test/story-brief.test.ts::a story's opening brief > is known by its first line, and names the story and its title; packages/work-format/test/story-brief.test.ts::a story's opening brief > isn't any other message, one that quotes the brief later on included; packages/client/test/components/readable-chat.test.tsx::AC5: a story's opening brief is collapsed to its title > shows the story's id and title, and the full brief one click away; packages/client/test/components/readable-chat.test.tsx::AC5: a story's opening brief is collapsed to its title > is only the message Featra opens a story with; apps/desktop/e2e/start-story.spec.ts::Start on a story row makes its worktree, nests the session in the sidebar, and the row shows its agent and model)
- [x] The composer has a visible frame at 3:1 contrast or more, and every focusable control shows the accent focus ring instead of the browser's default (test: apps/desktop/test/field-contrast.test.ts::the composer's frame > is the --field-line token; apps/desktop/test/field-contrast.test.ts::the composer's frame > meets 3:1 on the window and sidebar in the %s theme; packages/client/test/styles-lint.test.ts::the app's stylesheets > give every focusable control the accent focus ring; packages/client/test/styles-lint.test.ts::the token rules > flag an outline switched off, or any outline longhand, but on the listed rules; packages/client/test/styles-geometry.test.ts::the token measures > set the segment control's ring 1 px off its label; apps/desktop/e2e/readable-chat.spec.ts::a chat reads well: the bundled font, a formatted reply, one reading column, a framed composer and the accent focus ring)

## Tasks

- [x] Scales in tokens.css (spacing, type, line height, weight, radius, --on-acc) and every stylesheet moved onto them
- [x] Token lint test over the real stylesheets
- [x] One accent focus ring for every control, and a framed composer (--field-line)
- [x] Bundle Inter (OFL-1.1) as the UI font
- [x] Reading column for the transcript and composer
- [x] Render agent replies as markdown (react-markdown, remark-gfm)
- [x] Collapse a story's opening brief to its title
- [x] E2E journey, ux screens, ADR 0051 and decisions.md

## Notes

From the whole-app critique of 2026-11-29 (P0 1, P0 2, P2 7).

Spec-changed tests: review-screen.test.tsx reads `margin-left: var(--space-2)` (was `8px`, the same value) from card-review.css; badge-contrast.test.ts reads the palettes through the shared `test/token-colours.ts` (the scales now sit after them in tokens.css); start-story.spec.ts also checks the collapsed brief and takes its screens at the review size.

Review fixes (PR #103): the token rules now flag `#fffe` as a raw white (it was allowed) and `outline: none` outside the listed rules (the fixture that allowed it now uses the ring); a reply's `## Plan` is an h4, so readable-chat.test.tsx and readable-chat.spec.ts look for heading level 4 (was 2); readable-chat.spec.ts also checks the column and composer at the window's smallest size with a wide table that scrolls, and reads a control's ring from its `[data-focus-frame]` wrapper when it has one.
