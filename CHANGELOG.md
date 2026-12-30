# Changelog

What changed in each release, in plain words. New changes go under Unreleased until the next release.

## [Unreleased]

### Added

- Turn on user acceptance testing in a project's settings. When a feature's last story is accepted, an agent writes test scenarios for it, and the feature waits in the new UAT view instead of merging. The Inbox tells you when it's ready to test. If the agent can't start, the feature says why and you can write the scenarios again.
- Run a feature's test scenarios one by one and mark each Pass or Fail. Your results are saved as you go, so you can pick up where you left off. When every scenario passes, the feature is accepted and merges to main once its checks pass; if they fail or the merge can't go through, the run and the card tell you why.
- When a test scenario fails, say what went wrong. At the end of the run, or when you choose Send now and stop, the failures go to the Dev Lead, who reopens the story each one belongs to or files a bug, and the run shows where each went. Once the fixes are done, the next run holds only the failed scenarios and those the fixes may have changed; the rest keep their results.
- Leave feedback during a test run that isn't a failure. The Dev Lead turns it into a draft card or a roadmap entry, and the run shows which. It doesn't hold the feature back.
- Test a web app right beside its test scenarios. If the project has a dev server, the test run starts it and shows the app in the browser next to the scenarios, or tells you why it can't. Annotations you make while a scenario is open go to the Dev Lead with that scenario's failure or your feedback.
- When a story finishes, its agent hands in what it learned: new terms, decisions, answered questions and how-to notes. If agents may edit the project's knowledge, they're written on the story's branch and listed by file when you accept it. New projects also get a NOTES.md for how-to notes.
- If agents may only propose knowledge edits, what a story or bug hands in waits for you when you accept it. Untick what you don't want or reword it, and Accept writes the rest on its branch. If a change no longer fits the file, nothing is written and Accept tells you which change. Bugs now have Accept too, even when their feature's branch isn't checked out. While changes wait, Accept on a Work row or in a chat opens the card so you can review them, and Merge waits until you accept. Changes handed in after you accept are offered for review again. With acceptance turned off, waiting changes don't hold up the merge.
- If agents may only read the project's knowledge, or may propose edits with acceptance turned off, what a finished story hands in waits in the Inbox. Untick what you don't want or reword it, then Approve writes the rest on the branch the work merged into, or Dismiss drops them all. A change that no longer fits its file stays in the Inbox and says why, and the rest are still written.
- Bugs are checked like stories. Featra runs the project's checks on a bug's fix, on this computer or from CI, even when its feature's branch isn't checked out, and shows a failure on the bug's card. When CI is set up, the results come from CI once a pull request includes the fix and CI has checked it; until then, or when GitHub can't be reached, the checks run on this computer and the card says why, and CI's result replaces that one once it comes. If CI then fails a bug that's already done, it goes back to Acceptance and holds its feature again, until the feature is merged. A bug that passes and that you accept moves to Done on its own, so its feature can be approved; with acceptance turned off, it moves to Done once it passes. If the fix changes afterwards, the checks run again. Knowledge a bug hands in for the Inbox shows up there once the bug is done.

### Fixed

- Closing the window just after changing Settings > General > Close button could still follow the previous choice: on macOS, with Quit just picked, the window hid and Featra kept running. A close now waits until the new choice is saved, then follows it.
- Parts of a project's Workflow settings (Checks, Pull requests and UAT) could stay on Loading, for good if GitHub didn't answer. They now load together. If GitHub can't be checked within 15 seconds, the page says so and shows the rest of its settings, and saving a setting doesn't wait for GitHub again.
- When another program was using git in the project for a moment, merging, abandoning or starting work, or discarding a copy's changes, could fail at once, sometimes saying there were local changes to commit or stash. Featra now waits briefly for git to be free, and if it stays busy, says so.
- If a setting couldn't be saved, Settings kept showing the new value as if it had been. It now goes back to the saved value and says why it wasn't saved.
- On Windows, starting a feature or a story could take several seconds, or fail with "nothing was changed", when Windows held a temporary file Featra had just written. Featra no longer waits for that file to be removed.
- With the same project open in two copies of Featra, opening it in one could remove the feature preview the other was still showing in its Browser pane. Only previews whose Featra has quit, or that are more than a day old, are removed now.
- Right after Featra saved a change to a feature, started it or started one of its stories, the next step could fail saying the branch had changed, or miss the change, mostly on a Mac. Filing a bug, dismissing the changes you asked for, writing the summary again, approving the feature and starting a story now see it at once, and a story you start shows in the Work list as started right away.
- After a fix for a failed test scenario was committed from another worktree that was then removed, the follow-up test run could fail to start. Featra now commits what it records about a feature's testing to the feature's branch, instead of leaving it as an uncommitted change in a worktree that might be removed. If git won't take that commit, for example because a commit hook refuses it, the Inbox says the agent couldn't start and why, and you can try again.
- If a feature's branch was checked out in another worktree that was then removed, your Accept after a failed merge, the changes you asked for or dismissed, and the Dev Lead's reply and summary could be lost. Featra now commits them to the feature's branch. If git won't take that commit, for example because a commit hook refuses it, nothing is saved and Featra says why.
- After you ran a feature's checks again, Approve could look ready while they were still running. Clicking it then recorded your Accept, and the merge failed. Approve now stays off until the checks finish, and an Approve refused because they're still running no longer records your Accept.
- Run checks could look like it worked when it was refused, if it came while another check of the same card was still running. It now says why it was refused.
- Run checks on a bug whose branch was deleted said the branch was gone only the first time. Asked again, it said the bug wasn't in review. It now says the branch is gone each time.
- On Windows, merging a story or saving a change Featra commits could wait while git cleaned up the repository. Featra no longer waits for git's clean-up; your own git still does it.
- If Featra briefly couldn't reach its local server as it opened, Work could offer to set up a project that was already set up. Featra now asks again once the server can be reached.
- While Featra can't reach its local server, Work shows only that error, not "No cards yet." as if the project were empty.
- After Featra failed to reach its local server once, its next connection could rarely drop at once, so what you'd just asked failed with "Lost the connection" and Work showed that error until it connected again. A failed attempt no longer affects the next one.
- Switching projects from UAT no longer moves you to Work while Featra can't reach its local server.
- If you checked out a feature's branch at the very moment Featra saved a card on it, your next commit there could undo Featra's change. Featra now leaves the branch as you checked it out, and the save is refused instead.
- A check that hung could hold up every other card's checks for ten minutes. An outdated check now stops as soon as a newer one is asked for, and a project can set how long its checks may run in its config file (`checkTimeoutMinutes`).
- A check that left a background process running could keep other checks waiting even after it was stopped or ran out of time. A stopped or timed-out check now frees its place at once.
- On a busy computer, mostly on Windows, starting a feature could take several seconds before its branch was made. Featra now runs the git steps that don't depend on each other at the same time, so Start, and the card changes Featra commits, wait on git less.
- On Windows, merging a story in Featra or abandoning it while something was using its folder, such as an open terminal, could leave its folder and branches behind, and Featra didn't mention the remote branch. Featra now waits briefly for the folder to be free and removes the branches either way. If the folder is still in use, Featra tells you where it is so you can delete it, including after you discard the card. Anything new you put in that folder meanwhile is kept.
- When GitHub didn't answer in time, a feature waiting to merge said its checks hadn't passed, even if they had, and could wait minutes before looking again. It now says it couldn't read the pull request or its checks, and looks again within seconds. If you click Merge or Approve and GitHub doesn't answer, on a feature or a story, Featra says so and asks you to try again.
- Merging a story could delete another git worktree or repository inside its folder, with work that was saved nowhere else, and nothing said so. The story's folder now stays if anything in it has uncommitted files, stashes or commits that aren't anywhere else, and Featra says where they are. Abandoning a story lists them before you confirm.
- When you applied or discarded a copy of a card edited in another folder, the card's file was missing for a moment while Featra put it back, so its "Edited outside its owner" flag could go too early. The file is now replaced in one step, and an edit you make to it meanwhile is kept. If another program is using the file, Featra says that your edit was applied but the old copy couldn't be put back. If nothing could be changed, it says which file is in the way instead of showing the system's own error text.
- If a worktree's folder was deleted, or was on a drive that isn't connected, merging, starting or accepting work on its branch, or saving a card there, only said that something was gone. Featra now names the missing folder and says how to go on: bring it back, or remove the worktree with git. Sending back a draft names it too, and an agent that reports on a card there is told to ask you for the folder.
- While a git worktree was being made or removed, as when a feature's checks start or end, whatever you did in Featra at that moment could fail with git's own error text. Featra now waits briefly and goes on.
- In the Work list, a long message about why Merge or Accept was refused was cut off at the edge of the story's row. It now wraps so you can read all of it.
- If Featra couldn't confirm that you were signed in to GitHub, a feature or story could merge on this computer even though its checks were failing on GitHub, and its pull request stayed open. Featra now merges nothing until it can check. It says when it couldn't reach GitHub and tries again, or tells you to sign in or install the GitHub CLI. Projects that don't use GitHub merge as before. A project on GitHub can't merge while GitHub can't be reached, even if its checks run on this computer. If your project is on GitHub with workflows and you never chose where its checks run, sign in or choose in Project settings before you merge.
- In rare cases, merging a story still deleted work with its folder: changes git had set aside during an unfinished rebase or merge, a repository that a worktree somewhere else depends on, or commits whose only other copy was in a folder since deleted. The folder now stays, and Featra says why. Abandoning the story lists them before you confirm.
- Merging a story whose folder had an unfinished rebase or merge sometimes went ahead, and sometimes said that the story had no folder of its own. Merge is now refused and says what to finish first. With auto-merge on, the story merges once that is done.
- Abandoning a story in the middle of a rebase left its folder behind without saying so. Featra now lists the work in it, and removes the folder once you confirm.
- Removing a git worktree at the moment Featra saved a card in it, such as a test result or your Accept, could delete that card from its branch. If another program changed the card at that moment, its text could be committed as Featra's. Approving a draft could do the same. Featra now commits only what it wrote itself. If the folder or file is gone, nothing is saved and Featra says so; if another program changed the card, that version stays as an uncommitted change. If your project has git hooks, saving a card where its branch is checked out now needs git 2.36 or later.
- Running a feature's or a bug's checks, or previewing a feature, could make git forget one of your worktrees if its folder wasn't there at the time, such as on an unplugged drive. Changes you had staged in it were lost. Git now keeps it, and it works again once the folder is back.
- On Windows, merging a story while something was using its folder could rarely leave the folder and its branch behind, even once the folder was free. A likely cause is fixed: Featra's own check of the folder could look like new work in it.
- When a story's pull request was merged on GitHub instead of in Featra, nothing told you if its folder or branches couldn't be removed. The Inbox now lists what's left until it's gone or you dismiss it. If the story's folder is in the middle of a rebase, the Inbox says to finish that first; the story then shows as merged.
- With auto-merge on, a story whose folder was in the middle of a rebase waited without saying so. The Dev Lead is now told once what it's waiting for.
- A long message about why Start, Stop or Resume was refused ran past the edge of the story's row, its card and its chat, and why Accept or Merge was refused was squeezed into a narrow column beside the button. It now has lines of its own and wraps, so you can read all of it.
- While a chat was still loading, a screen reader might not announce an error in it, such as why a message wasn't sent or a merge was refused. Only the message list counts as loading now.
- When a file or folder in the way stopped you from starting, stopping, resuming, holding, accepting, merging or abandoning a story, the reason was the system's own error text. Featra now says which file or folder it is and what to do about it. An error it doesn't recognise still shows the original words.
- When a merge conflicted but the story's session couldn't be told, or its card couldn't be moved back, Featra said that both had happened, or showed the system's own error text. It now says which of them didn't, and what to do.
- A story that went to review while you were signed out of GitHub, or while GitHub couldn't be reached, never got its pull request. Its card now says what's needed, in plain words, and Featra opens the pull request by itself once GitHub answers, also after a restart. This includes stories that were already in review without one, if Featra opens story pull requests in this project. Featra doesn't replace a pull request you closed, or open a second one beside one you opened into another branch; Create PR still can.
- Abandoning a story while you were signed out of GitHub could leave its pull request open without a word. Featra now warns you before you confirm, with a link, and reminds you afterwards to close it.
- After you abandoned or merged a story, its card could go from the pane for a moment, and what Featra had to say, such as that its pull request may still be open, was never shown. The card now stays, and so does the message.
- While GitHub couldn't say whether your repository is public, a story's or a bug's checks ran on your computer, even if they belong on CI. They now wait, the card says so, and they start by themselves once GitHub answers or you choose where they run in Project settings. If you close Featra meanwhile, use Run checks.
- With auto-merge on, a story could stay unmerged, with nothing said, if git didn't answer at the moment Featra tried to merge it, for example just after you brought its missing folder back. Featra now tries again within seconds, and keeps trying.
- When git or GitHub refused to take a story's or a feature's pull request, its card quoted their own error text. It now says in plain words what is wrong and what to do, for example to sign in or to ask for write access. The error text is in the log.
- When a story's pull request was merged into a branch other than its feature's, because someone changed where it goes on GitHub, Featra showed the story as merged although the feature didn't have the work. The story now stays where it is, and its card and the Inbox say which branch the work went to. From the card, create a new pull request into the feature, or abandon the story. While such a pull request is still open, Merge and auto-merge no longer merge it into the other branch, and say to change it back on GitHub.
- When git couldn't list a project's worktrees, for example because a crash had left a worktree's record in git half written, starting or merging a story said its card was gone, and starting a feature said the folder wasn't a Featra project. Both took many seconds to answer. Featra now says that it can't read the project's cards, with git's own reason, and answers sooner.
- When a merge conflicted and the story's card file had been deleted from its folder, Featra could move the feature branch's copy of the card instead and say that the story was back. It now leaves the other copies alone and says that the card couldn't be moved back.
- When a story's folder was removed and put back, Featra could stop noticing changes in it, and automatic merging could leave the story unmerged. It now notices the folder again as soon as it's back.
- When someone changed where a feature's pull request goes on GitHub, Featra could merge it into that other branch, or find it merged there, and mark the feature Done although main didn't have the work. Featra now refuses to merge it and says to change it back. If it was already merged there, the feature isn't Done, its card and the Inbox say which branch the work went to, and you can create a new pull request into main from the card. An Accept you already gave stays.
- When a feature's pull request was merged but main on your computer conflicted with main on GitHub, Featra only said, again and again, that it would mark the feature Done. It now says once that main must be brought up to date with GitHub.
- On a repository with a GitHub merge queue, Featra took a pull request as merged as soon as it was queued. It now waits until GitHub has merged it. While a feature's pull request is in the queue, Featra no longer asks the Dev Lead to merge main into it.
- If you abandoned a story while signed out of GitHub, Featra could leave out of its warning commits that were only on a branch since deleted from GitHub. It now checks which branches are still there, and lists the commits if it can't tell. Commits that are already on main are no longer listed.
- When a story's pull request goes into the wrong branch, the Dev Lead is now told to ask you to put it right, instead of being given your steps.
- The Inbox could list what a merge on GitHub left behind twice, if you had two folders of the same repository open. It also went on saying a story's folder had uncommitted changes after you'd committed them, and could bring back an item that no longer applied.
- When a draft couldn't be saved, approved or rejected, a story's session couldn't start, or a feature didn't merge after acceptance testing, the reason could be the system's own error text. Featra now says it in plain words, and the full text goes to the log without any passwords or tokens. If a rejected draft's cards couldn't be put back, it no longer says that nothing was changed.
- When a feature's branch was deleted on GitHub, Featra sent it there again by itself with the next pull request or commit. It now leaves it deleted and says so on the card; Create PR sends it again and opens the pull request.
- When a story's folder was being put back while Featra tried to merge it on its own, Featra took the files that weren't back yet for changes not committed, and never tried again. It now says that files are missing, waits, and merges the story once they're all back. If files stay missing, the story's card says which.
- On Linux, Featra missed changes to a card after a program saved it by replacing the file, as many editors and agents do. It also missed your later commits on a branch in the project's main folder. Both now show each time, and Featra uses far fewer of the file watchers Linux allows.
- When a story ready to merge on its own lost its folder while Featra was reading the project, the Dev Lead was sometimes never told that the folder is missing. It's now always told.
- When Featra couldn't read a project's cards, as when git's record of a worktree was broken, most actions on a card, such as Resume, Hold, Accept, Send back, Abandon, approving a draft, reporting a bug, starting a preview and merging a feature to main, said that the card, branch or project was gone. They now say why the project can't be read, and what was already done.
- Stop did nothing while a project's cards couldn't be read, and the agent kept running. It now stops the agent and says that its card isn't marked as stopped. When reading the cards is only slow, Stop no longer waits more than a second for them before it stops the agent.
- If a story was still waiting for its turn to start and Stop couldn't mark its card, Featra said to send it a message, though it had no chat. It now says to start it again.
- When a project's cards couldn't be read right after a story merged on this computer, Featra didn't say that the story's folder was still there, and merging again made a second merge commit. It now says so, and merging again only finishes the clean-up.
- A commit added to a feature's branch at the moment Featra marked the feature Done could be left out of main without a word. The feature now waits until main has that work too.
- A feature you'd accepted and merged on GitHub was marked Done even if a story had been added to it since. It now waits until that story is finished, and the Dev Lead is told.
- When a merged feature can't be marked Done yet, the Dev Lead is now told each new reason, not only the first, and is no longer told to merge it again when local changes are in the way.
- When a story merged into a feature whose folder was missing, the Dev Lead was given the command that makes git forget the folder. The Dev Lead is now told to ask you to bring it back.
- After a restart, the Dev Lead is now told what a story that was ready to merge is waiting for while its folder is missing or in the middle of a rebase.
- When a story's own branch was deleted on GitHub, Featra sent it there again by itself with the story's next commits. It now leaves it deleted and says so on the card, where Create PR sends the branch again and opens a new pull request in place of the closed one.
- Once a story had a pull request, its card never said why Featra couldn't send new commits to it, for example because the pull request has commits the story's branch doesn't. It now does, until the pull request has them.
- A story you accepted while GitHub couldn't be read, right after Featra restarted, could become Done with its Verified mark kept, though it had newer commits that GitHub's checks never ran on. Featra now remembers which commit the checks passed for. If it doesn't know, the story waits in Acceptance, its card says why, and it becomes Done by itself once GitHub's checks have passed for its newest commit.
- A story you accepted stayed in Acceptance for good when its pull request was merged on GitHub before Featra had read that its checks passed, and its feature couldn't be approved. It now becomes Done by itself once the checks have passed for what was merged, also when it was already stuck. Until then its card says why it waits.
- When GitHub refused the new pull request that Create PR opens in place of a closed one, the card no longer offered Create PR after Featra restarted. It now still does, and says that the pull request is still closed.
- If someone reverted a feature on main after its pull request was merged, Featra could mark the feature Done anyway, or leave it in progress without saying why. The feature now stays open and its card says that main reverted it. Create PR brings the whole feature back in a new pull request, and it merges only when you click Merge to main. If files conflict, the Dev Lead gets a prepared merge to resolve.
- A story you accepted could never be finished, nor its feature, when its pull request was merged on GitHub though its checks had failed or could no longer run. Its card now says why it isn't verified and offers Mark done anyway. The story keeps showing Not verified, and becomes Verified if its checks on GitHub pass later.
- Merging a story could be refused over an uncommitted file that wasn't yours: a temporary file that Featra makes for a moment while it saves a card, or that a crash left behind. An agent could commit such a file too. Featra no longer counts these files as unsaved work, and git leaves them out in every project folder where you start a feature or story.
- When a story's pull request was merged on GitHub before you accepted the story, Accept said "Can't edit it here." unless its feature's branch was checked out, so the feature couldn't finish. You can now accept it from its card or its row in Work, wherever the branch is.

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
