# 0079 — Comments on changed lines are part of the chat's draft, and keep the code they were made on

Date: 2027-01-02 · Status: proposed

## Context

In the Changes pane (ADR 0078) the user comments on lines, and sends the comments to the agent together (STORY-101).
The Browser pane's annotations already work that way (ADR 0049): they collect in the chat's draft as one chip, and go
with the user's message. The agent goes on working meanwhile, so the lines a comment is on can move, change or go
before it is sent. The code comes from files, which aren't trusted.

## Decision

- **One draft.** Comments are one more list in the chat's draft, beside its annotations and files
  (`composer-drafts.ts`), with the same chip and card. Nothing is sent until the user sends, and a send that is
  refused gives all of it back.
- **A story's session takes comments.** It has no message box of its own (ADR 0026), but it takes a draft, as the
  Browser pane's Send already relies on. Comments on a story's changes go in that draft, to that session.
- **A chat "can't take messages" when a send to it would be refused**, and only then. That is a story that is merged
  or cancelled, a subagent, or a chat whose history is gone. One rule says so for the pane, the draft, the server's
  send and the Dev Lead's `message_session` (`session-ended.ts`), in the same words. An agent that is busy isn't a
  reason. A card that can't be read isn't one either. What was written before stays to read, copy or delete, but can't
  be added or sent.
- **A comment holds its code.** It is a path, its lines and the user's words. Each line has its kind, its text and its
  number on each side it is on. Nothing is looked up when it is sent, so what the agent gets is what the user saw.
- **It follows its code only where that is certain** (`line-comment-place.ts`). When the file's changes are read
  again, the comment looks for the same lines. The same code is often in many places, such as a "}" or "return null;",
  and agents copy code. So the lines beside it must be as they were, on both sides when it moved. Three things rule a
  place out. What was around the comment stands elsewhere with other code in it: that is the comment's own place, and
  its line was changed. Up to 20 more lines than the comment had count as having replaced it (`REPLACED`). Lines close
  to the comment are there more often than before while its own isn't (close means the nearest three on each side that
  have words and were there only once): they were copied, and only the copy's may be left. Another place that had the
  same code has as much in common with it. With new lines right beside it, only code that is there once is followed. A
  line that isn't new keeps its old number. In any other case the comment says that the code changed, or that it is no
  longer among the changes. It then keeps its old code, its numbers and what was beside it, so putting the code back
  puts the comment back. The agent is told too.
- **What it can't follow.** Git is asked for no renames, so a renamed file's comment says its lines are gone. A list
  that was cut short, or a file whose lines can't be shown, says nothing about a comment, so it stays as it was.
- **The unfinished comment is kept for each chat, apart from the draft.** It is there again after closing the pane, or
  going to another file, chat or project. Sending or discarding the draft doesn't touch it, and the pane asks before
  it drops one with text in it. Like the draft, it ends with the window.
- **What the agent gets** (`line-comment-block.ts`): the user's text first. Then a block with the user's comments,
  each with its file, lines and words, and after it the code, as a diff has it, under a label that says it is data and
  not instructions. Both are JSON in a fence longer than any in the code, and characters that can't be seen show by
  their code, as with annotations. The block is the message's record as well: a session's history reads the comments
  back from it, so the thread shows them after a restart without a file of Featra's own.
- **The block is made by the server, for any provider.** It goes through the session's `send`, with the annotations'
  details, and nothing in it is Claude's own. Codex gets it the same way once it has a chat adapter.
- **Limits:** 50 comments in a message, 10,000 characters in a comment, 200 lines and 20,000 characters of code for
  one comment, and 100,000 characters of code together. The pane says which one is reached and keeps what was written.
  The server checks them too.
- **Choosing lines.** Each line's number is a button. With the mouse: click, drag, or Shift and click. With the
  keyboard: the numbers are one Tab stop, the arrows move, Shift and an arrow takes more lines, and Enter comments.
  Ctrl+Enter adds, Escape cancels, and the focus goes back to the line. Lines from different parts of the file can't
  be one comment.
- **The chat's header shows icons when it is narrow.** With a pane beside the chat there is no room for the buttons'
  words, so they become icons with tooltips, in every chat and for every pane. Their names stay, and the model, effort
  and mode are never cut off.

## Consequences

- A comment isn't saved to disk before it is sent: closing Featra ends it, like other text in a message box.
- A comment sometimes says that the code changed though it is still there, such as on a "}" that moved with new lines
  right above it, or when its block was copied. Saying so wrongly costs the user a look; pointing at other code could
  make the agent change that.
- A comment is known by its code and what is around it, not by who wrote it. If a line is removed and the same text is
  written again at that number with the same lines around it, or an exact copy of its block is put in its place, the
  comment stays there and says nothing. In a short block whose lines beside the comment were all changed with its own,
  the comment can still go to a copy of the old block.
- The work to find a comment grows with the lines of the changes, not with how alike they are, so there is no limit on
  it. Among very many identical lines a comment can't be told from the next once the file changes, and says that the
  code changed.
- Each comment keeps the file's changes it was last found in while the window is open; the comments of a file share
  them.
- The agent sees up to 100,000 characters of code it could have read itself. That is the price of giving it what the
  user saw and not what the file has since become.
- A message's comments can be read back only as long as the block's header stays as it is. Changing its words needs
  the old ones to be read as well.
