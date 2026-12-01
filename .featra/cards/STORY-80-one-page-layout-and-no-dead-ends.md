---
id: STORY-80
type: story
title: One page layout and no dead ends
status: In Review
parent: FEAT-21
order: 5
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-80-one-page-layout
pr: https://github.com/MPiland/featra/pull/107
created: 2026-11-29T22:30:00Z
history:
  - at: 2026-11-29T22:30:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-01T14:46:05Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-01T16:52:23Z
    field: status
    from: In Progress
    to: In Review
    by: session:story-80
---

## Description

As a builder, every page I open has the same frame, and nothing in the main navigation leads to an empty placeholder.

## Acceptance criteria

- [x] Setup, Settings, Review and Inbox share one centred page container and page header. Work and the board stay full width - packages/client/test/components/page-layout.test.tsx::AC1: Setup, Settings, Review and the Inbox share one page container and header > the Inbox is a page with one header - packages/client/test/components/page-layout.test.tsx::AC1: Setup, Settings, Review and the Inbox share one page container and header > Settings is a page with one header on every page, its list of pages in the column - packages/client/test/components/page-layout.test.tsx::AC1: Setup, Settings, Review and the Inbox share one page container and header > the setup page is a page with one header - packages/client/test/components/page-layout.test.tsx::AC1: Setup, Settings, Review and the Inbox share one page container and header > a feature's review is a page with one header, Back above it, and its title takes focus - packages/client/test/components/page-layout.test.tsx::AC1: Setup, Settings, Review and the Inbox share one page container and header > Work stays full width: its list is no page - packages/client/test/components/page-layout.test.tsx::AC1: the column's width is one token, set in one place > only page.css sets a page's max width, from --page-w, and no area keeps its own centred column - apps/desktop/e2e/one-page-layout.spec.ts::STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves
- [x] Inbox has a header, readable rows, and a designed empty state that says what will appear there - packages/client/test/components/inbox-page.test.tsx::AC2: the Inbox has a header, readable rows and an empty state > says nothing is waiting and what will show up there, under its header, while empty - packages/client/test/components/inbox-page.test.tsx::AC2: the Inbox has a header, readable rows and an empty state > counts what is waiting in its header and lists each as its own row, with no empty state - apps/desktop/e2e/one-page-layout.spec.ts::STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves
- [x] Artifacts and Plugins are hidden from the main navigation until they're built - packages/client/test/components/page-layout.test.tsx::AC3: Artifacts and Plugins are hidden from the navigation until they're built > the sidebar doesn't offer them, and their views and placeholders stay - packages/client/test/menu.test.tsx::AC5: app menu > opens File, Edit, View, Go and Help, modelled on Claude's menu in Title Case, with each item's shortcut - packages/client/test/app.test.tsx::AC3: sidebar entries > lists New chat (STORY-5), then Work, Inbox and Settings, under the project switcher (STORY-19), and Artifacts and Plugins are hidden until built (STORY-80) - apps/desktop/e2e/one-page-layout.spec.ts::STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves
- [x] Settings saves the same way on every field (no mix of auto-save and a Save button) - packages/client/test/components/page-layout.test.tsx::AC4: Settings saves the same way on every field > no Settings page has a Save button - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > saves when it is left, not per keystroke, and says Saved quietly - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > saves on Enter, once, even when the field is then left - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > sends nothing when the text didn't change, trimmed - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > an emptied field saves null, which clears the setting - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > Escape puts the stored value back and saves nothing - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > a refused save shows why beside the field and keeps the typed text - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > text that isn't valid is never sent, and says why - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > typing again clears the Saved note - apps/desktop/e2e/one-page-layout.spec.ts::STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves
- [x] Every surface is captured in a dark-theme screenshot run as well as light - apps/desktop/e2e/one-page-layout.spec.ts::STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves

## Tasks

- [x] Page and PageHeader (components/Page.tsx, styles/page.css) with --page-w; Setup, Settings, Review and the Inbox moved onto it, their own columns removed
- [x] Inbox page header with the waiting count, and an empty state that says what will show up
- [x] inNav in views.ts: Artifacts and Plugins out of the sidebar and the Go menu, views kept; ROADMAP.md
- [x] AutoSaveText for every Settings text field; Save buttons removed from Checks and Proof; PR refresh minutes on the same field
- [x] uxShot and browserShot take each screen in the dark theme too, as name-dark; feat21-page-* shots
- [x] Unit tests, the e2e journey, spec-changed tests updated
- [x] ADR 0055, decisions.md, docs/testing.md

## Notes

From the whole-app critique of 2026-11-29 (P1 4, P2 8).

Spec-changed tests (the navigation lost Artifacts and Plugins, Settings lost its Save buttons, screens are shot in both themes by uxShot): harness ENTRIES, app.test (sidebar list, the placeholder test now checks none is reachable), menu.test (Go menu), menu-commands.test, SettingsView.test (.page-header), ProjectChecks.test and ProjectProof.test (save by leaving the field or Enter), e2e shell, contrast and menu (Plugins became Settings by Ctrl+,), e2e card-evidence, ci-proven, local-checks and proof-setup.ts (Enter instead of Save), e2e card-evidence and one-set-of-controls shots (one uxShot, no -light suffix: name and name-dark).

The journey's first CI runs (46684700121, 46689651227) found two things. A long Settings page's scrollbar moved its column 7px left of the Inbox's; fixed in page.css with a regression test in page-layout.test. And the reopened setup page is shown in Work (STORY-42), so the journey leaves it with Skip before opening Work, as a user does.
