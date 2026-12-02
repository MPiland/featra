# 0055 — One page layout, and Settings fields that save themselves

Date: 2026-12-01 · Status: proposed

Builds on ADR 0051 (design tokens) and ADR 0053 (one set of controls).

## Context

The whole-app critique of 2026-11-29 (P1 4, P2 8) found four problems:

- Setup, Settings, Review and the Inbox each drew their own column. Each had its own max width, centring, padding
  and header, so the same app had four page frames.
- The Inbox's empty state was one line of text with no header.
- Artifacts and Plugins sat in the sidebar and the Go menu, but led only to "Coming soon" placeholders.
- Settings saved in two ways. Switches, segmented controls and dropdowns saved on change. The project's Checks and
  Proof sections had a Save button, and the PR refresh minutes saved on blur.

## Decision

- **One page component** (`components/Page.tsx`) and **one stylesheet** (`styles/page.css`).
  - `Page` draws `.page`, the scrolling area, around `.page-column`, one centred column of max width `--page-w`
    (tokens.css). A page with a list of its own pages (Settings) passes `nav`. The list and the content then share
    that column as a grid, with the list `--page-nav-w` wide, so the column's left edge and width stay the same.
  - `PageHeader` is the one page header: a level-2 title, an optional one-line description, and optional actions
    on its right, and an optional leading control (`lead`) on the title's row: Review's Back. Settings' page header
    and Setup's heading wrap it. Its height is one control's, `--control-h`, the token buttons and fields use too.
  - Setup, Settings, Review and the Inbox use it. Work and the board stay full width and use neither.
  - No other sheet sets a page's max width or centres a column. `page-layout.test` holds this.
- **The Inbox** has the page header, with the count of what's waiting as its description. When nothing is waiting it
  shows one empty state: the Inbox icon, "Nothing is waiting for you." and one line on what will show up there.
- **Unbuilt views stay out of the navigation.** A view's `inNav` says whether it's offered. `NAV_VIEWS` feeds the
  sidebar and the Go menu. Artifacts and Plugins keep their views, ids and placeholders, so they come back by setting
  `inNav` once they're built (ROADMAP.md).
- **Every Settings field saves itself** (`components/controls/AutoSaveText.tsx`).
  - Switches, segmented controls and dropdowns save on change, as before.
  - A text field saves when it is left or on Enter, never per keystroke, and only when its trimmed text changed. An
    emptied field saves null, which clears the setting. Escape puts the stored value back.
  - A quiet "Saved" note shows under the field once the save answers. A refused save shows why under the field as an
    alert. The field is marked invalid and keeps the typed text, so it can be fixed.
  - Settings has no Save button. Every validation and confirmation stays. A changed command still waits for Confirm
    before it runs, and a proposal's "Use this" fills the field and focuses it, then leaving it saves.
  - One save at a time. An edit made, or a "Use this", while a save is on its way is kept and saved once that save
    answers; an answer never overwrites text typed since. A value changed from outside replaces the field only when
    nothing newer was typed, and clears a stale refusal.
  - A pending edit is saved when the field unmounts (leaving the page) and on `beforeunload` and `pagehide`.
  - Each field has one always-present, empty `role="status"` that is filled with "Saved", so screen readers hear it.
  - A refused field save keeps the section's last good view (`settings/use-section.ts`): the bridges answer a refusal
    with an empty view, which must never be shown. Only that field's note changes; an error over the section stays.
  - Roles' name and prompt are `AutoSaveText` too (the prompt is `multiline`: Enter is a new line, Ctrl+Enter
    saves): same behaviour, one implementation.

## Consequences

- A new full page (one that isn't a list or board) uses `Page` and `PageHeader`. It never sets its own width or header.
- A new Settings text field is an `AutoSaveText`. A Save button in Settings is a regression; `page-layout.test`
  fails on one.
- Each saved field keeps its own "Saved" note until it is edited again, so two saved fields show two notes.
- The design review gets every screen in both themes. `uxShot` and `browserShot` take each screen again with the
  dark theme emulated, as `<name>-dark`. Once a light screen is taken, a failed dark capture fails the test, and the
  e2e run's teardown fails if any light screen has no `-dark` twin.
- A commit-style button (Save, Apply, Update, Confirm, Submit, OK, Done) in Settings is a regression. The one listed
  exception is Confirm for a changed command.
