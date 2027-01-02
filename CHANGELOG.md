# Changelog

What changed in each release, in plain words. New changes go under Unreleased until the next release.

## [Unreleased]

### Added

- **See what an agent changed without leaving its chat.** Changes, at the top of every chat, lists the files with the lines added and removed, and shows a file's changes line by line. It keeps up while the agent works. You can also open it from the View menu, or with Ctrl+Shift+D (⇧⌘D on a Mac).
- **Comment on the lines an agent changed.** In Changes, select a line number, or several, and write what you think. Your comments collect in the chat's message box, also while the agent works, and go to it together when you send. If the code changes before that, the comment keeps the code you wrote it on and says so.

### Changed

- With a pane open beside a chat, the buttons at the top of the chat are now icons, so the model and mode are no longer cut off. Point at one to see its name.
- When an agent asks you to run a command, Featra now refuses more invisible characters in it, as they could hide what the command does. The agent is told to remove them and ask again.

### Fixed

- If GitHub stopped answering just as it merged a feature, or main couldn't be fetched right after, the feature could stay in progress for minutes after GitHub was back. Featra now looks again within seconds.
- When a story or bug in review had proof for every criterion but its checks had failed, were still running or weren't known yet, its card and its row in Work showed Verified as reached, though the card said "Not verified". Verified now stays empty until the checks pass; Proven keeps its tick.
- When main only seemed to have reverted a feature, the review screen said so twice. It now says it once, under Approve. If the feature's branch changes or gets local changes while you approve, Featra now asks you to approve again, not to merge.
- When a story was waiting for missing files in its folder and you pressed Stop, Featra forgot that it was waiting. A file that was only half back at the next try then ended automatic merging for that story. Featra now keeps waiting and merges the story once its files are whole.
- When a story was ready to merge on its own but its feature's folder was missing, it waited and nobody was told. The Dev Lead is now told once which folder is missing, and the story merges once the folder is back.
- If you accepted a story after its pull request was merged on GitHub while its folder was still there, for example because it was locked, your Accept and the knowledge changes you kept could be lost once the folder was removed. Both are now saved in the feature right away.
- A story merged on GitHub while it was still In Review could get stuck when its folder was gone: it couldn't be moved on, accepted or sent back. Its card now says that it's already merged and what to do next, and you can clear its design review, move it to Acceptance and accept it from there.
- A merged story could be moved past its design review, or to Acceptance by an agent. Now only you move it on, once its design review is cleared.
- A merged story no longer offers Send back, as its work is in the feature already. If something is still wrong, file a bug for it.
- If a story's card was changed in the feature while its folder was still there after the merge, that change is now kept when you accept the story, mark it done or review its knowledge changes.
- Mark done anyway no longer refuses a merged story whose folder is still there, or asks you to remove the folder first. When it can't finish, it says why.
- When someone brought a finished feature to main by hand, without a pull request, its review screen stayed on "Checking…". It now says that main already has its commits and asks you to check that its work is still there. One click then marks it Done. That click is also needed when you had accepted the feature before.
- When a feature was brought to main by hand and then taken out again, a later change on main to one of its files, such as the changelog, could still make it Done. Featra now goes on saying that main seems to have reverted it, as long as main's files show that. Without a pull request, it never marks such a feature Done by itself.
- When your computer lost track of a file change, a story that was ready to merge on its own could wait until something else changed. Featra now checks again by itself while a story waits.
- If you closed Featra while it was waiting for GitHub, for example during a merge, closing could hang. It now stops there, and finishes a merge that GitHub made when you start it again.
- If you held a story while its folder was missing files, and released the hold when a file was only half back, automatic merging ended for that story. Featra now keeps waiting and merges the story once its files are whole.
- When everything in a feature's folder was deleted but the folder itself was still there, its stories waited to merge and nobody was told. The Dev Lead is now told once which files to ask you for, and the stories merge once they're back. The same goes for a missing folder whose feature card can't be read.
- After a restart, the Dev Lead could be told that a story was merged on GitHub when Featra had merged it on its own, or be told again about a folder it already knew was missing.
- When a feature was Done on main but its branch was still open in the project, its review screen stayed on "Checking…". It now says that the feature is merged, and to switch the project to main. When the branch is open in another folder, it names that folder and says what to do there.
- A feature that someone had already brought to main on GitHub by hand still offered Create PR, which then failed. It no longer does.
- When only your computer's main had a finished feature, Create PR opened the pull request but then showed an error and didn't save it on the card. It now does.
- A story merged on GitHub while it was still in progress could get stuck there. Its card now says what to do next, and you can move it on from there.
- A bug in review couldn't be moved to Acceptance on its card while its feature's branch wasn't open on your computer. Now it can, and the card says so.
- When checks on your computer passed after a story was merged, that result was lost once the story's folder was removed. It's now saved in the feature too, if they ran on the work that was merged. If not, the card says so.
- A story merged on GitHub could become Done though its checks had passed on other code than what was merged. It now stays in Acceptance until the merged work passes, or you mark it done anyway.
- When a merged story's card was changed both in its feature and in its own folder, some changes left you with an error and no way on. Featra now joins the two where it can and lists any knowledge changes you still have to review. If both changed the same thing, it says what, and what to do.
- For a missing folder that is locked in git, Featra gave a command that git refused. It now gives the one to unlock it first.
- An accepted story or bug showed Proven as reached even when some of its criteria had no passing test, right above "Not proven". Proven now stays empty until every criterion's test has passed.
- Closing Featra while it waited for GitHub could be cut off after a few seconds, and on macOS and Linux an agent could then keep running in the background. Featra now stops its agents first and no longer waits for GitHub's answer.
- Clear review now lines up with the text above it on a story's card.

## [0.2.0-alpha.2] - 2026-12-30

### Added

- **User acceptance testing.** Turn it on in a project's settings. When a feature's last story is accepted, an agent writes test scenarios, and you run them in the new UAT view before the feature merges.
- Mark each scenario Pass or Fail and stop whenever you like. What fails goes to the Dev Lead, who gets it fixed, and the next run holds only what needs testing again. You can also leave feedback that doesn't hold the feature back.
- If your project has a dev server, a test run shows your app right beside the scenarios.
- **Agents hand in what they learned** when a story or bug finishes: new terms, decisions and how-to notes. You choose in the project's settings whether they're written straight away, wait for your Accept, or wait in the Inbox.
- Bugs are now checked and accepted like stories, with the results on the bug's card.
- Mark done anyway finishes a story that was merged on GitHub though its checks failed. It keeps showing Not verified.
- A project can set how long its checks may run (`checkTimeoutMinutes` in its config file).

### Changed

- If your project is on GitHub, Featra merges nothing while it can't read the checks there. Stay signed in with `gh`.
- When someone deletes a story's or feature's branch on GitHub, Featra leaves it deleted. Create PR sends it again.
- When a pull request was merged into the wrong branch, or a feature was reverted on main, the work is no longer marked Done. Its card says what happened and offers Create PR.
- If your project has git hooks, saving a card on a checked-out branch needs git 2.36 or later.

### Fixed

- Merging or abandoning a story could delete work in its folder that was saved nowhere else. Featra now keeps the folder and says what's in it.
- Card changes, your Accept and test results could be lost when a git worktree was removed at the wrong moment.
- Stories and features could wait forever without a reason: after a merge on GitHub, while you were signed out of GitHub, or when a folder was missing. They now go on by themselves where they can, and otherwise say what they're waiting for.
- Actions could fail when another program was using git at the same moment. Featra now waits briefly and goes on.
- Many messages showed git's, GitHub's or the system's own error text. They now say in plain words what went wrong and what to do.
- Long messages in Work, on cards and in chats were cut off or squeezed.
- One slow or stuck check could hold up all the others.
- Settings could show a value that wasn't saved, or stay on Loading while GitHub didn't answer.
- Starting a feature or story could be slow or fail on Windows, and Featra missed some file changes on Linux.

## [0.2.0-alpha.1] - 2026-12-07

### Added

- On Windows and Linux, Featra downloads new releases in the background and shows Restart to update in the title bar when one is ready.
- Check for a new version any time from Help > Check for Updates, or turn off automatic checks in Settings.
- Restarting to update while agents are working now asks first, and can wait until they finish.
- On a Mac, Featra tells you in the title bar when a new version is out, with a link to download it. Help > Check for Updates says the same.
- New projects get a changelog, and agents add a plain-language line to it for each change you'd notice.

### Changed

- Release notes now say in plain words what was added, changed, fixed or removed.

### Fixed

- A request that had waited long enough sometimes never showed in the Inbox.
- On Windows, Featra could stop responding for several seconds the first time you opened a project.
- A download of a new version that stopped partway could keep checking for updates stuck, and later checks waited on it too. Featra now gives up after a minute without progress, says so, and the next check starts over.
- Checking for and downloading updates now works on networks that reach the internet only through a proxy, using your system's proxy settings.

## [0.1.0-rc.2] - 2026-12-03

### Added

- Download Featra as an installer for Windows, macOS or Linux.
- See at a glance which projects need you, with a badge on the taskbar or Dock.
- Agents can ask you to do something for them, and wait until you're done.
- Answer an agent's question straight from the chat list.
- Review a whole feature on one screen: each requirement with its proof, screenshots beside it, and a design check of those screenshots.
- Ask for changes before approving, or approve to merge the feature into your main branch.
- Choose what counts as proof for your project, and have screenshots captured for you.
- Preview your app in a built-in browser, mark up parts of the page, and send those notes to the agent.
- Agents can open and use the built-in browser themselves.
- Attach images and files to a message.
- Dictate a message with your voice (Windows and macOS).

### Changed

- A cleaner, more readable look across the whole app, with one consistent set of buttons, fields and menus.
- A simpler message box with the usual controls in the usual places.
- Cards show their proof first.
- Every screen follows one layout, with no dead ends.
- Plainer wording throughout.
- The bar showing that an agent is working stays up until it has finished.

### Fixed

- Featra no longer hangs waiting on your system's proxy settings before it connects.
