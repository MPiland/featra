---
id: BUG-71
type: bug
title: E2E sidebar locators match a project whose name holds their words
status: In Review
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-71-exact-nav-locators
pr: https://github.com/MPiland/featra/pull/149
created: 2026-12-14T16:00:00Z
history:
  - at: 2026-12-14T16:00:00Z
    field: status
    from: null
    to: In Progress
    by: dev-lead
  - at: 2026-12-15T00:37:25Z
    field: status
    from: In Progress
    to: In Review
    by: session:bug-71
---

## Description

On E2E (macOS), CI run 49399080439, `plain-language.spec.ts:47` failed with a strict-mode violation:
`getByRole('navigation', { name: 'Featra' }).getByRole('button', { name: 'Work' })` found two buttons. One was the
Work view. The other was the project switcher, "Switch project: featra-draft-e2e-lwoRkQ": the project folder's random
`mkdtemp` suffix holds "woRk", and a role name without `exact` matches any name that contains it, ignoring case.

BUG-54 fixed this for the Stop button only. The same loose name is on every sidebar view locator (Work, Inbox,
Settings, UAT) and on page-wide buttons with short names (Menu, Send, Back, Create): 74 sites in 48 files. Any of them
fails whenever a temp folder's suffix happens to hold its name. For a four-letter name, that's about 3 runs in a
million, per locator.

## Acceptance criteria

- [x] Every e2e locator for a sidebar view finds it by its own name, alone or with its count, through one shared
      helper. The project switcher and a chat whose name holds the view's title don't match it.
- [x] Every button or text locator on the whole page or the sidebar whose name the switcher could hold names it
      exactly. No assertion is weakened, removed or reordered, and no wait is raised.
- [x] A test that doesn't depend on a random name proves both: it fails on the loose locators before the fix.

## Tasks

- [x] Add the sidebar helper (`e2e/nav.ts`) and move the view locators to it
- [x] Make the page-wide short names exact
- [x] Extend the e2e locator scan to any name the switcher could hold

## Notes

- Found in CI run 49399080439 (macOS), `plain-language.spec.ts:47`, at line 94.
- The proof is `tooling/test/e2e-locators.test.ts` (BUG-71 block). It scans every e2e file for a button or text
  locator on the page or the sidebar whose literal name, without `exact: true`, is part of a label the switcher can show
  for an e2e temp folder, ignoring case. That label is "Switch project: ", the folder's prefix, up to 6 random letters
  and digits from `mkdtemp`, then nothing or what other projects need (", another project needs you", ", 3 other
  projects need you"). The prefixes come from the e2e files, given to `tmpdir()` directly or through a helper such as
  `tempFolder(prefix)`; the switcher's words come from the client's own copy. Before the fix it failed and listed all 74
  sites.
- `apps/desktop/test/e2e-nav.test.ts` proves the helper's names against the client's copy: a view matches by its title
  alone or with its count, and the switcher, with or without what other projects need, matches only the switcher's
  name. Chats named "Work on the login" or "Inbox triage" don't match a view; the first pattern did, and that test
  failed before the name was pinned whole.
- With a count, Chromium names a view "Inbox , 1 waiting": the count's screen-reader text is a block of its own, so a
  space comes before the comma. CI run 49417031032 timed out on the first pattern, which wanted "Inbox, ". The helper
  allows the space; the test has that name as a case.
- The page-wide `/^Inbox/` locators and the three local `switcher` helpers now use `e2e/nav.ts` too.
- Merging main brought in BUG-66's `uat-start-refused.spec.ts`, whose Work and Inbox locators now use the helper.