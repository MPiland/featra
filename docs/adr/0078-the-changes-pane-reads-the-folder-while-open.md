# 0078 — The Changes pane reads a chat's folder again and again while it is open, and only reads

Date: 2026-12-31 · Status: accepted

## Context

The Changes pane (STORY-26) shows what a chat changed in its folder and follows the agent's work. A folder can hold
hundreds of thousands of files, an agent works in it at the same time, and what is in it isn't trusted. A story's work
goes on after its commits and after its merge, so "what changed" isn't only what git calls uncommitted. Environment
(STORY-28) will share the pane's place, and comments on lines (STORY-101) need to say which line they are about.

## Decision

- **What a chat's changes are.** A story: its folder against the commit where it left its feature's branch
  (`git merge-base`), committed or not, with the files git doesn't track or ignore. When the story takes the feature in,
  or is in the middle of that merge, what came from the feature is left out. A merged story: every merge of it, oldest
  first, found as elsewhere by the merge's message or, for a squash, by the pull request's number in the subject. Any
  other chat: the project folder against its last commit.
- **A story's folder that is off its branch is still listed when what it holds is the story's.** During a rebase or a
  bisect git keeps the branch's name in the folder. On a bare commit, two things must hold. The story's chat works in the
  folder, and the commit is the story's work: its branch's tip, one before it that the feature's branch doesn't have, or
  one after it that no other branch has. Without that last part, a branch that another story made from this one, or from
  the feature while this story has no commits yet, would count as this story's. In any other case, the pane says that no
  folder is on the story's branch, not that the folder is gone. Before it does, git is asked where the folder is now, as a
  rebase can end between the scan and this check. Searching the branches takes seconds when there are thousands, so the
  answer is kept until the folder's commit or a branch differs.
- **The folder is read again, not watched.** After a read that found a change, Featra waits a second. The wait grows to
  five seconds while nothing changes, and is always at least four times as long as the read took, so reading takes at
  most a fifth of the time however big the repository is. One read runs at a time. It starts when the pane opens and stops
  when it closes, its window goes, the project closes or Featra does, a read that is running too. From then on no git
  starts, and closing Featra waits only for the one it just ended. A merge is read once, and
  again only while that fails. Watching instead (`fs.watch`) would take a handle for each folder
  on Linux, would hear every build and install, and would still need git to say what changed.
- **Only what changed is sent.** A push goes out when the answer differs. Each file has a mark made from its size and
  time, so an edit that keeps the counts is a change too. The pane asks for one file's lines, and again when that file's mark
  or its base differs. The lines of a new file are counted again only when its mark differs.
- **Lines that can't be read are never "no changes".** A file's lines are looked for with the project's last scan,
  which is behind for a moment after a merge: the folder is gone and the merge isn't seen yet. In a story's chat, what
  can't be read is read once more with a new scan; any other chat's folder is the project's own, which no scan moves.
  When git fails twice in a row, the pane says why and stays so until the user chooses Try again, or the file changes.
- **Reading never writes and takes no lock.** Every command is one that only reads (`diff-index`, `ls-files`,
  `merge-base`, `log`, `diff`), run with `GIT_OPTIONAL_LOCKS=0`, without the project's file monitor, external diff
  tools or text converters, and without fetching what a partial clone lacks.
- **Nothing outside the folder is read.** Git names the files, and a path the pane asks for must be one of them. A new
  file is opened only when it is still in the folder once every link is followed; one behind a link that leads out is left
  out. Git for Windows walks into such links itself.
- **What can't be shown is said.** Git gives up on the whole list at the first file it can't read, so Featra finds those
  files, leaves them out of git's count and marks them; the rest is listed. So is a new file that can't be read, and one
  whose name isn't UTF-8 and so can't be asked for. A patch whose lines don't add up to its header's counts says it can't be
  read, never that it has no changes. Repositories inside the folder are named, as git doesn't look into them. Past the
  list's limit, new files aren't opened, and the pane says how many the totals leave out.
- **A file is text, never markup.** Characters that would hide or reorder text, as in "Trojan source" attacks, show by
  their code, from the one list that the cards' commands are checked with too (`hidden-characters.ts`). A Windows line
  end shows only where the changes mix it with the other kind, and the pane says when nothing but the ends changed. A binary file, a new file over 2 MB and changes over 5,000 lines or 500,000 characters say so instead. The list
  holds 2,000 files and counts the rest.
- **A line is known by its file, its side and its number there**: `old` for a removed line, `new` for any other.
- **The reader's place is a line, not a height.** When the file changes, the line at the top stays at the top, wherever
  it went; when it is gone, the nearest one that is left does.
- **One slot.** A chat's right side holds a card, its feature's progress or one of the chat's own panes. Those panes are one
  list (`chat-panes.ts`), from which the header's buttons, View and the shortcuts come, so the next pane is an entry there.
  A draft that opens by itself doesn't take the place of a pane the user opened.
- **View > Changes is there only while a chat is open.** The menu leaves out what doesn't apply and greys only Back and
  Forward (decisions.md). The shortcut does nothing then, and Settings lists it all the same.

## Consequences

- A change shows about a second after it is made, up to five after a quiet while, and later in a very big repository.
- A file touched but not changed is compared by its content at each read until git itself notes it, as Featra never
  refreshes the index. An agent's next `git status` does.
- Filters the project sets for its files, such as Git LFS's, still run on a changed file, as git needs them to compare it.
- When a story takes in `origin`'s copy of the feature's branch while the local one is behind, what others changed in between
  is listed as the story's until the local branch catches up. Leaving out what is in either copy would be wrong the other
  way: once `origin`'s copy has the story's own merge, the list would be empty.
- While a changed file can't be read, git makes the list twice, so a read of 20,000 changed files takes twice as long. When
  the names of such files together pass 20,000 characters, they don't fit in a command and the whole list can't be read.
- On a bare commit that someone also gave another branch, such as a backup, the story's later work isn't listed.
- Between a merge and the next scan, a file of the story whose folder still exists can briefly say it has no changes,
  as the story is still compared as not merged. The next scan puts it right.
- A squash whose subject lost the pull request's number can't be found, and the pane says so.
