---
id: BUG-71
type: bug
title: E2E sidebar locators match a project whose name holds their words
status: In Progress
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

- [ ] Every e2e locator for a sidebar view finds it by its own name, alone or with its count, through one shared
      helper. The project switcher and a chat whose name holds the view's title don't match it.
- [ ] Every button or text locator on the whole page or the sidebar whose name the switcher could hold names it
      exactly. No assertion is weakened, removed or reordered, and no wait is raised.
- [ ] A test that doesn't depend on a random name proves both: it fails on the loose locators before the fix.

## Tasks

- [x] Add the sidebar helper (`e2e/nav.ts`) and move the view locators to it
- [x] Make the page-wide short names exact
- [x] Extend the e2e locator scan to any name the switcher could hold

## Notes

- Found in CI run 49399080439 (macOS), `plain-language.spec.ts:47`, at line 94.
- The proof is `tooling/test/e2e-locators.test.ts` (BUG-71 block), which scans every e2e file for a button or text
  locator on the page or the sidebar with a name the switcher could hold, without `exact: true`. "Could hold" uses the
  temp folder prefixes the e2e files make and the 6 random letters and digits `mkdtemp` adds. Before the fix it failed
  and listed all 74 sites. `apps/desktop/test/e2e-nav.test.ts` proves the helper's name matches "Work" and
  "Inbox, 2 waiting" but not "Switch project: featra-draft-e2e-lwoRkQ".
- Merging main brought in BUG-66's `uat-start-refused.spec.ts`, whose Work and Inbox locators now use the helper.
