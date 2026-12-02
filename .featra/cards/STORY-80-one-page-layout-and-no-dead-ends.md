---
id: STORY-80
type: story
title: One page layout and no dead ends
status: Done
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
  - at: 2026-12-02T00:11:27Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-02T00:11:27Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As a builder, every page I open has the same frame, and nothing in the main navigation leads to an empty placeholder.

## Acceptance criteria

- [x] Setup, Settings, Review and Inbox share one centred page container and page header. Work and the board stay full width - packages/client/test/components/page-layout.test.tsx::AC1: Setup, Settings, Review and the Inbox share one page container and header > the Inbox is a page with one header - packages/client/test/components/page-layout.test.tsx::AC1: Setup, Settings, Review and the Inbox share one page container and header > Settings is a page with one header on every page, its list of pages in the column - packages/client/test/components/page-layout.test.tsx::AC1: Setup, Settings, Review and the Inbox share one page container and header > the setup page is a page with one header - packages/client/test/components/page-layout.test.tsx::AC1: Setup, Settings, Review and the Inbox share one page container and header > a feature's review is a page with one header, Back leading it on the title's row, and its title takes focus - packages/client/test/components/page-layout.test.tsx::AC1: Setup, Settings, Review and the Inbox share one page container and header > Work stays full width: its list is no page - packages/client/test/components/page-layout.test.tsx::AC1: the column's width is one token, set in one place > only page.css sets a page's max width, from --page-w, and no area keeps its own centred column - packages/client/test/components/page-layout.test.tsx::AC1: the column's width is one token, set in one place > keeps the column's left edge whether the page scrolls or not: the scrollbar's gutter is always kept - packages/client/test/components/page-layout.test.tsx::AC1: the column's width is one token, set in one place > gives a page header one control's height, from the token buttons and fields take theirs from - packages/client/test/components/review-screen.test.tsx::the review screen's header (STORY-69, from the screenshot review) > lines Back up with the title and content: the action button's own left margin doesn't apply - apps/desktop/e2e/one-page-layout.spec.ts::STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves
- [x] Inbox has a header, readable rows, and a designed empty state that says what will appear there - packages/client/test/components/inbox-page.test.tsx::AC2: the Inbox has a header, readable rows and an empty state > says nothing is waiting and what will show up there, under its header, while empty - packages/client/test/components/inbox-page.test.tsx::AC2: the Inbox has a header, readable rows and an empty state > counts what is waiting in its header and lists each as its own row, with no empty state - apps/desktop/e2e/one-page-layout.spec.ts::STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves
- [x] Artifacts and Plugins are hidden from the main navigation until they're built - packages/client/test/components/page-layout.test.tsx::AC3: Artifacts and Plugins are hidden from the navigation until they're built > the sidebar doesn't offer them, and their views and placeholders stay - packages/client/test/components/page-layout.test.tsx::AC3: Artifacts and Plugins are hidden from the navigation until they're built > keeps their views' code: each still renders its placeholder - packages/client/test/menu.test.tsx::AC5: app menu > opens File, Edit, View, Go and Help, modelled on Claude's menu in Title Case, with each item's shortcut - packages/client/test/app.test.tsx::AC3: sidebar entries > lists New chat (STORY-5), then Work, Inbox and Settings, under the project switcher (STORY-19), and Artifacts and Plugins are hidden until built (STORY-80) - apps/desktop/e2e/one-page-layout.spec.ts::STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves
- [x] Settings saves the same way on every field (no mix of auto-save and a Save button) - packages/client/test/components/page-layout.test.tsx::AC4: Settings saves the same way on every field > no Settings page has a button that commits a form, but Confirm on a changed command - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > saves when it is left, not per keystroke, and says Saved quietly - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > saves on Enter, once, even when the field is then left - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > sends nothing when the text didn't change, trimmed - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > an emptied field saves null, which clears the setting - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > Escape puts the stored value back and saves nothing - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > a refused save shows why beside the field and keeps the typed text - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > text that isn't valid is never sent, and says why - packages/client/test/components/auto-save-text.test.tsx::AC4: a Settings text field saves itself > typing again clears the Saved note - packages/client/test/components/auto-save-timing.test.tsx::AC4: an edit made while a save is on its way > is kept when that save answers, and saved after it once the field is left again - packages/client/test/components/auto-save-timing.test.tsx::AC4: an edit made while a save is on its way > Use this while a save is on its way is kept, and saved when the field is left - packages/client/test/components/auto-save-timing.test.tsx::AC4: an edit is saved when the field goes away before it is left > saves the typed text when the field is unmounted - packages/client/test/components/auto-save-timing.test.tsx::AC4: an edit is saved when the field goes away before it is left > saves the typed text when the window reloads or closes, once - packages/client/test/components/auto-save-timing.test.tsx::AC4: an edit is saved when the field goes away before it is left > saves nothing on leaving when nothing changed, or the change was put back - packages/client/test/components/auto-save-timing.test.tsx::AC4: a value from outside > clears a refusal that no longer applies, and its invalid mark - packages/client/test/components/auto-save-timing.test.tsx::AC4: a value from outside > doesn't overwrite text typed after the last save was sent - packages/client/test/components/auto-save-timing.test.tsx::AC4: Saved is announced in a status that is always there > keeps one empty status beside the field, and fills it when a save answers - packages/client/test/components/settings/field-save-refused.test.tsx::AC4: a refused save keeps the section and the typed text > Checks: the other fields keep their values, the typed text stays, and why shows beside the field - packages/client/test/components/settings/field-save-refused.test.tsx::AC4: a refused save keeps the section and the typed text > Proof: the other fields keep their values, the typed text stays, and why shows beside the field - packages/client/test/components/settings/field-save-refused.test.tsx::AC4: a refused save keeps the section and the typed text > Pull requests: the minutes keep the typed number, and why shows beside them - packages/client/test/components/settings/field-save-refused.test.tsx::AC4: a refused save keeps the section and the typed text > a section's own error stays when a field then saves: only that field's note changes - packages/client/test/components/settings/RolesPageEdit.test.tsx::AC3: custom roles are created, duplicated, renamed and deleted > renames a custom role in place and shows a refused name with the name now - packages/client/test/components/settings/RolesPageEdit.test.tsx::AC3: custom roles are created, duplicated, renamed and deleted > saves a role's prompt when it is left, and says Saved beside it, as every Settings field does - apps/desktop/e2e/one-page-layout.spec.ts::STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves
- [x] Every surface is captured in a dark-theme screenshot run as well as light - apps/desktop/test/ux-shot.test.ts::AC5: the dark theme's screens > fails when the dark screen can't be taken, and puts the theme back first - apps/desktop/test/ux-shot.test.ts::AC5: the dark theme's screens > takes the dark screen with the theme switched, then switches it back - apps/desktop/test/ux-shot.test.ts::AC5: the dark theme's screens > names each light screen saved without its dark twin - apps/desktop/test/ux-shot.test.ts::AC5: the dark theme's screens > reads a run's screens folder, and finds nothing missing in one that holds none - apps/desktop/e2e/one-page-layout.spec.ts::STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves

## Tasks

- [x] Page and PageHeader (components/Page.tsx, styles/page.css) with --page-w; Setup, Settings, Review and the Inbox moved onto it, their own columns removed
- [x] Inbox page header with the waiting count, and an empty state that says what will show up
- [x] inNav in views.ts: Artifacts and Plugins out of the sidebar and the Go menu, views kept; ROADMAP.md
- [x] AutoSaveText for every Settings text field; Save buttons removed from Checks and Proof; PR refresh minutes on the same field
- [x] uxShot and browserShot take each screen in the dark theme too, as name-dark; feat21-page-* shots
- [x] Unit tests, the e2e journey, spec-changed tests updated
- [x] ADR 0055, decisions.md, docs/testing.md
- [x] PR #107 review: a refused field save keeps the section (use-section.ts); one save at a time, flush on leave; outside values clear a stale refusal; one status per field; Roles on AutoSaveText; --control-h; Back in the page header; strict dark shots and the twin check; commit-style button check; Artifacts and Plugins rendered directly

## Notes

From the whole-app critique of 2026-11-29 (P1 4, P2 8).

Spec-changed tests (the navigation lost Artifacts and Plugins, Settings lost its Save buttons, screens are shot in both themes by uxShot): harness ENTRIES, app.test (sidebar list, the placeholder test now checks none is reachable), menu.test (Go menu), menu-commands.test, SettingsView.test (.page-header), ProjectChecks.test and ProjectProof.test (save by leaving the field or Enter), e2e shell, contrast and menu (Plugins became Settings by Ctrl+,), e2e card-evidence, ci-proven, local-checks and proof-setup.ts (Enter instead of Save), e2e card-evidence and one-set-of-controls shots (one uxShot, no -light suffix: name and name-dark).

The journey's first CI runs (46684700121, 46689651227) found two things. A long Settings page's scrollbar moved its column 7px left of the Inbox's; fixed in page.css with a regression test in page-layout.test. And the reopened setup page is shown in Work (STORY-42), so the journey leaves it with Skip before opening Work, as a user does.

PR #107 review fixes: each bug got a regression test that failed first (field-save-refused, auto-save-timing, RolesPageEdit rename and prompt, page-layout token and Back, ux-shot). Spec-changed tests: RolesPage.test, RolesPageEdit.test and e2e/roles (a role's name and prompt are fields, no Name or Prompt button); auto-save-text.test (the status is always present and empty until Saved); review-screen.test and page-layout.test (Back is inside the page header on the title's row); page-layout.test's AC4 check widened from Save to any commit-style button, Confirm on a changed command its listed exception.
