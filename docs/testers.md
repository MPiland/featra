# Trying Featra

Thanks for testing Featra. It's an alpha, so expect rough edges. This page covers what you need,
what to try and how to tell us what you found.

## If you already have Featra

On Windows and Linux, 0.2.0-alpha.1 downloads this version by itself. Choose Restart to update in the title bar when it
shows. On a Mac, download it from the Releases page. Coming from 0.1.0, install it by hand once.

## Before you start

- **Install** Featra from the [Releases page](https://github.com/MPiland/featra/releases). The installers aren't
  signed yet. [docs/install.md](install.md) shows how to open Featra anyway on Windows, macOS and Linux.
- **Install and sign in to** `git`, `gh` (run `gh auth login`) and `claude`, Claude Code's CLI (run `claude` once and
  sign in). Featra runs your own `claude`, so agents use your Claude plan. Featra itself calls no model and never
  reads your credential files.
- **Stay signed in to gh.** While Featra can't read a GitHub project's checks, it merges nothing.
- **Claude only for now.** Other agents come later.
- **Use a test repository first**, one with a GitHub remote you can push to. Agents create branches, worktrees and
  pull requests there.

## What to try

1. **Open a folder** from the project switcher and let Featra set it up. It adds `.featra/` and a few knowledge
   files.
2. **Start a chat with the Dev Lead** (New chat) and describe a small feature. The Dev Lead drafts it as a feature
   with stories. Review the draft, edit it and approve it.
3. **Watch the stories run.** Each story gets its own worktree, session and pull request. The Work list shows each
   story's stage and its evidence: reported, verified (CI passed), proven (its tests passed) and accepted (you
   signed off).
4. **Answer questions** from agents in the chat or the Inbox, then **accept or send back** each story.
5. **Attach and dictate.** Use + in the composer (or paste or drop) to send images and files. On macOS the mic starts
   Dictation. On Windows, press Win+H to dictate. Linux has no mic.
6. **Test a finished feature yourself.** Turn on User acceptance testing in the project's settings. Once you've accepted a
   feature's last story, an agent writes test scenarios, and you run them in the UAT view before the feature merges.
7. **Report a bug** with New bug in Work. Its fix is checked and waits for your Accept, like a story.
8. **Look around:** the card pane, the stage board, the burn-up, Settings and role presets.

## Known issues

- Merge a feature into main with its pull request. If someone pushes it to main by hand instead, its review screen can stay
  on "Checking…", and if it's later taken out of main again, its card can still become Done.
- If a story's folder can't be removed after its pull request was merged on GitHub, for example because a terminal is
  open in it, your Accept can be lost. Accept the story again once the folder is gone.
- If you delete the folder where a feature's branch is checked out, stories that merge on their own wait without saying
  why. Bring the folder back and they go on.
- A story in review can show Verified while its checks failed or are still running. The line below it is right.
- On macOS the mic's Dictation start isn't verified on a real Mac yet. If nothing happens, check that Dictation is on
  in Keyboard settings and tell us.

## Giving feedback

Open an issue at [github.com/MPiland/featra/issues](https://github.com/MPiland/featra/issues):

- **Bugs:** start the title with "Bug:". Include Featra's version (Settings, or Help > About Featra), your OS, what you
  did, what you expected and what happened. A screenshot helps.
- **Ideas and confusion:** start the title with "Idea:" or "Question:". If something was hard to find or understand,
  that's useful too.

Don't paste tokens, keys or private code into an issue.
