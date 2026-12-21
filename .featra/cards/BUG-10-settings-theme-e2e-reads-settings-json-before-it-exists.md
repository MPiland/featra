---
id: BUG-10
type: bug
title: Settings theme e2e reads settings.json before it exists
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-10-theme-settings-file
pr: "169"
created: 2026-11-09T14:10:00Z
history:
  - at: 2026-11-09T14:10:00Z
    field: status
    from: null
    to: New
    by: session:dev-lead
  - at: 2026-12-21T18:40:43Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-21T18:40:43Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

`apps/desktop/e2e/settings.spec.ts:35` "keyboard only: Ctrl+, opens Settings, the theme changes from the keyboard and
survives a restart (AC4, AC5, AC8)" failed once on E2E (Ubuntu) in CI run 42628722166 (PR #8, STORY-21, head
4fe9e49), after 765 ms:

```
Error: ENOENT: no such file or directory, open '/tmp/featra-e2e-P4BGfI/settings.json'
  at readSettings (e2e/settings.spec.ts:11:56)
  at e2e/settings.spec.ts:54:38
```

Line 54 is `await expect.poll(async () => (await readSettings(profile.dir)).theme).toBe("dark")`. The page had
already shown Dark, but the settings file wasn't written yet, and the read threw instead of being polled again. Windows
and the Gate passed in the same run. STORY-21 doesn't change this test or the settings code.

## Acceptance criteria

- [x] The cause is found and recorded in Notes: whether `expect.poll` stops on a thrown error, or the app writes the file late. If the product is wrong, a regression test fails before the fix.
- [x] The test passes 20 runs in a row on E2E (Ubuntu), with its assertions unchanged.

## Tasks

- [x] Find why the poll gave up on the first ENOENT
- [x] Fix the cause without weakening the test

## Notes

- Found by the Dev Lead while reviewing PR #8. Pre-existing; not caused by STORY-21.
- Second sighting: E2E (Windows), CI run 42630439092 (PR #8 head 766f1a3, a card-only commit), the same test hit
  the 60 s test timeout. Ubuntu passed in that run.
- Same race, another test: E2E (Ubuntu), CI run 42653229072 (PR #10, head 375c6e3), settings.spec.ts:136 read
  `.featra/config.yaml` with a plain `expect` right after the UI showed Overridden, and got the file before
  `progress: tasks` was written. Fix both reads the same way.
- Cause (developer): the test. Playwright's `expect.poll` stops on the first error its callback throws and only
  retries a value that doesn't match: on Playwright 1.64.1, a callback that throws, then answers, failed after one
  call in 8 ms. Settings shows a change at once and saves it after (BUG-32's `useSaves`). On a fresh profile
  `settings.json` doesn't exist until that save, so the read threw ENOENT and ended the poll (765 ms in, run
  42628722166). The Windows timeout was the same failure, then the `finally` deleting the profile under the running
  app. The app is not late: it writes at once (temp file and rename, no debounce) and the page shows what the save
  answered. No product change.
- Fix: `readSettings` moved to `apps/desktop/e2e/settings-file.ts`. A missing file reads as no settings (since
  9873594d, now tested), so the poll waits for the save, and any other error still throws. The read of `config.yaml`
  after Reset was a plain `expect` right after the page showed Stories, the same race as the run 42653229072 sighting.
  It now polls the file for the same text. No assertion changed.
- Fail-first: `apps/desktop/test/e2e-settings-file.test.ts` polls with Playwright's own `expect.poll` while the app's
  `createSettingsStore` makes the first save. With the old read both tests failed with "Error: ENOENT: no such file
  or directory"; with the fix both pass.
- Proof: soak of `settings.spec.ts` at 83dda7c6, no retries. Ubuntu (ubuntu-24.04), run 50863500528, 30 runs: 180 of
  180 passed. Windows (windows-2025), run 50863506282, 20 runs: 120 of 120 passed. PR #169.
