# 0067 — A story hands in its knowledge as a list of changes, kept on its card

Date: 2026-12-10 · Status: proposed

## Context

FEAT-12 promotes what a story or bug learned into the project's knowledge files (CONTEXT.md, decisions.md,
open-questions.md, NOTES.md and docs/adr/) when its work is done. Logging during work already goes straight in, with
Undo (ADR 0019, STORY-47). The hand-in is different. It is a sweep at the end, and the user may want to review it
before anything lands: in the Accept view (STORY-98), or in the Inbox when acceptance is off or the setting is
read-only (STORY-99). If the session edited the files itself, Featra could not tell what changed and could not keep
it to the knowledge files. It could not refuse an edit to another card's entry, keep a duplicate out, or hold a change
back for review. It would also need a way to stop the agent touching CLAUDE.md or AGENTS.md.

## Decision

The session submits its changes through a separate MCP tool, `hand_in_knowledge` (agent method `knowledge.handIn`). The
list is data in work-format (`KnowledgeChange`):

- `term`, `note`: add a CONTEXT.md term or a NOTES.md note, or correct one in place (`fix`).
- `decision`: add a decisions.md decision; with `supersedes` it names the decision it replaces, which is marked
  "Superseded by".
- `question`: add an open question. `answer`: move an open question to decisions.md as a decision that says what it
  answers.
- `adr`: a new ADR, numbered after the last one, in the project's ADR shape.
- `remove`: take out an entry this card logged earlier. An entry is the card's when a `Card:` line under it names the
  card, or the marker that ends its title starts with the card's id. A marker anywhere else in a line is the line's
  text, and a session's text has every marker-like comment taken out, however it is nested, so it can't claim an entry.

Only the knowledge files can be named, never CLAUDE.md, AGENTS.md or any other path. An existing entry is named by its
marker id or by its whole title, joined when the file wraps it over lines. Each file is found by its own name whatever
its case (a project's `context.md` stays `context.md`, `Docs/ADR` stays `Docs/ADR`). A file that is a link is written
through to its target only when that target, links followed, is inside the project and is itself a knowledge file (an
entry file in any folder, or a `.md` file in `docs/adr/`), never CLAUDE.md or AGENTS.md; otherwise the hand-in is
refused.

`planHandIn` is pure. It applies the list in order to the files' text and refuses the whole hand-in on any problem: an
entry that isn't there, a name that matches two entries, another card's entry, or a decision already superseded by
another. A change already applied, or a fact already logged, is left out and named in the result, so a hand-in can be
repeated:

- Each change has an id, a hash of its content. A term, note, plain decision or question is judged by the files alone,
  so a fix back to an earlier wording, a note added again after its removal, or an entry the user deleted by hand is
  written again. The card keeps the ids of the answers, supersedes, removals and ADRs it has written (`applied`), and
  one of those handed in again with the same id is left out; a removal whose entry is back in its file removes it again.
- A term, note, decision or question already in its file (by its whole entry) is left out. A question already answered
  in decisions.md (`Answers:`) is too. A decision equal to one that was superseded is logged again.
- A supersede whose new decision is already logged only marks the old one superseded.
- An ADR is already written only when one has exactly its title, whatever its file is called. A new ADR gets a
  `proposed` row in docs/adr/README.md after the last one.
- `Supersedes:` and `Answers:` lines carry the whole title of the entry they name.

STORY-99 reuses the same planner, and the ids, to tell whether stored changes still apply.

Who may hand in for a card follows `update_card` (shared `reportCard`): a story session hands in for its own card
through its worktree, and the feature's Dev Lead can hand in for any of its stories or bugs. A feature is refused.
Nothing is ever written into the user's folder or a checkout that isn't the card's own:

- A card in its own worktree (a started story) is written there, and so onto its branch.
- A card with no worktree of its own, on a branch nobody has checked out (a bug filed on a feature, as Featra starts
  only stories in worktrees), gets one commit on that branch, made by plumbing on the commit the scan read, as Featra
  commits cards onto such branches (`commitCardOn`, published through `moveRefs`: ADR 0066). The commit holds the files
  and the card, or there is none. Its files are read from that commit; a knowledge file that is a link there, or
  is in a folder that is one, is refused.
- A card whose branch is checked out somewhere (the user's folder, a feature's checkout, or a worktree in the middle
  of rebasing it) is refused, saying where. A story is offered a worktree of its own; a bug, which Featra never starts
  in one, is offered only switching that folder to another branch, and a bug on the base branch checked out in the
  project's own folder is refused plainly, as that folder can't be switched away from it for a hand-in.

The list is kept on the card, in the front-matter key `knowledge: { written, pending, applied }`, so it travels with
the story's branch like the rest of the card. Each kept change has its id and the markers of the entries it wrote.
The lists have no length limit; the limit of 30 is for one hand-in's input.

- Under **Edit**, Featra writes the files into the card's worktree and so its branch, all or none. Every file is
  checked against what was read before any is written; if one fails (changed underneath, held open by another program)
  or the card's own write fails after them, the files already written are put back. A missing NOTES.md starts from its
  scaffold header, and a folder made for a new ADR is taken away again on undo. Written changes add to `written`, and
  the ids of answers, supersedes, removals and ADRs to `applied`. A removal of an entry the card only added takes the
  add out of `written` and its id out of `applied` instead, so the pair leaves no trace in the list and both can be
  handed in again.
- Under **Propose edits**, nothing is written. The hand-in's changes replace `pending`, for STORY-98 and STORY-99 to
  review, and `written` stays as it was, so switching from Edit keeps the record of what was written.
- Under **read-only**, the MCP is withheld, as it already is for every agent write. (Amended by STORY-99, below: Read
  only proposes, and its changes wait for the Inbox.)

In a worktree Featra commits nothing: the agent commits the files and the card with its work. On a branch with no
checkout, Featra's one commit is the hand-in. The Accept view lists the written
changes grouped by file (`CardView.knowledge`), with no ticks, and shows nothing when there are none.

A story session is told to hand in three ways: by the Developer role's rule (given only to a story's own session, as
no other Developer chat has a card to hand in for), by a line in the story's first message, and by the tool's
description. A bug has no session of its own, and only the Dev Lead may hand in for one, so the Dev Lead's prompt ends
with a one-line rule: when it closes a bug, it hands in what was learned for that bug. The rules and the line follow
the project's knowledge setting: under Edit "Featra writes them", under Propose edits "they wait for review", and
under read-only there are none. The rules are added to the prompt whenever a chat's role is looked up (start, reload,
role change), not kept in the preset, so Settings shows the roles as written. The move to Acceptance does
not depend on a hand-in.

NOTES.md becomes a scaffold and setup item, beside the other knowledge files.

**Review at Accept (amended 2026-12-11, STORY-98).** Under Propose edits, a story or bug waiting in Acceptance lists
its `pending` changes in the Accept view, each ticked, grouped by file (`CardView.review`). The user may untick one, or
reword its wording field by field; the file, the entry a change names and what it supersedes can't be changed. Accept
sends the review with `story.accept` (`ReviewedChange[]`: id, keep, the fields reworded). While any change waits, an
Accept with no review is refused, so nothing is written unseen: Accept on a Work row or in a chat opens the card
instead (`StoryRow.review`).

- The review must name every waiting change once (`reviewedChanges`), so a hand-in that came after the list was shown
  is never written unseen; the user is asked to look again. A rewording is read by `parseChange`, the rule for a
  session's input, so it can't forge a marker or name another path.
- Accept writes the kept changes by `planHandIn` on the commit at the tip of the card's branch, as one commit
  `<id>: knowledge accepted` with the card as it was there (`commitCardOn` on that tip). Its parent is the tip it read,
  so a branch that moved meanwhile refuses it. A worktree that has the branch checked out is fast-forwarded to it. A
  story's branch is its own; a bug's is its feature's (or the base branch). Then the card records the accept, with the
  changes in `written` and `pending` empty. All of it runs in the card lane, and nothing is recorded if the commit
  isn't made.
- A change that no longer fits (its entry was edited or removed since) refuses the Accept, naming the change; nothing
  is written and the story stays in Acceptance with its changes waiting. So does a term or note reworded to a name its
  file already has, which would otherwise be left out as already there. Unticked changes are dropped.
- Verified is withdrawn by system whenever the branch's tip is not the commit the checks passed on
  (`evidenceState(card).checkedHead`), not only when this Accept made the commit, so an Accept retried after its card
  write failed still withdraws it. The story stays accepted in Acceptance until its checks pass on the new tip. A check
  result read before the commit (a local run, or CI read for the PR head) is dropped, in the lane, when its head is not
  the branch's tip now (`recordEvidence`), so it can't restore Verified for the old commit.
- A CI pass records the PR's head it is for (`checked:` and `ci:`, amended 2026-12-28, BUG-128), once for each head, so
  an Accept knows it after a restart while GitHub can't be read. The checks are asked for after the head, so the PR is
  read again before a pass is recorded for a head, and it isn't recorded when the head moved meanwhile. The record is
  written to the card in the story's folder and committed by no one, so it makes no commit to send or check. It is no
  run on this computer: a project switched to checks here still asks for one before a merge.
- A CI verdict of an older version names no commit: it is for the PR's head as last read. With that unknown too, it
  never keeps Verified: the story waits in Acceptance, accepted, and moves to Done by itself once CI's pass is read. The
  branch's upstream isn't asked, as it may be the feature's branch (`branch.autoSetupMerge=always`, BUG-121).
- With GitHub, the branch is pushed to its PR (never forced) when its local tip is past the head its PR was read at
  (`pushNeed`: that head is an ancestor of the tip). The push runs in the background after the lane, so Accept doesn't
  wait on the network or show an error for an Accept that was recorded; the PR poller pushes again, at each read, an
  accepted story whose PR lacks its local commits. When the PR has commits the branch lacks (GitHub's Update branch, say)
  nothing is pushed and the push doesn't withdraw Verified: the card says so once (`PR_NOTES.behind`), and the note
  goes once the branch is no longer behind, accepted or not. With checks in CI, each PR read still withdraws Verified
  while the branch's tip isn't the PR's head (`ciRead`), as for any story: the verdict isn't for the local commit.
- Merge, by the button or on its own, is refused while changes wait and the story isn't accepted
  (`MERGE_MESSAGES.knowledgeWaits`), so a merge can't take the branch away from under them; auto-merge waits for Accept.
  Only when the project requires acceptance: with it off nothing would ever accept them, so the changes stay pending on
  the card and don't block the merge (STORY-99 makes them an Inbox item).
- A hand-in on an accepted card that leaves changes waiting withdraws the Accept, by system (`handedIn`), so the review
  and Accept are offered again and Merge waits for them; the Accept can't let new changes past the gate unseen.
- An accepted story that lost Verified after its Accept (the knowledge commit withdrew it, or its checks then failed)
  can be sent back: Send back clears the Accept, so the session can fix it and it is accepted again. Only a withdrawal
  recorded after the latest Accept counts, so the knowledge commit's withdrawal is recorded after the Accept it follows.
  A story accepted while its checks hadn't passed (never, or not since a push) still refuses Send back, as before; so
  does one whose Verified was already behind its branch's tip at Accept (its checks to run again): that withdrawal is
  recorded before the Accept.
- The card keeps the hand-in's session name (`from`) while changes wait, so the entries Accept writes name the session
  that handed them in. Send back keeps `pending`; the next hand-in replaces it.
- A bug is accepted as a story is (its Accept was refused before). It has no session to send back to, so it has no
  Send back. The Dev Lead hands in for a bug only while its feature's branch has no checkout, so a bug's Accept is
  offered there too (`acceptsOnBranch`; `CardView.acceptOnBranch` on its otherwise read-only card): its accepted card,
  made from the card at the branch's tip, and the kept changes are one commit on that branch (`commitCardOn` with the
  tip as parent, `bare`), so neither lands without the other. Where the branch is checked out, its Accept is a card
  mark there, as before.

**Review in the Inbox (amended 2026-12-11, STORY-99).** Read only proposes rather than writes. Under Read only, or
under Propose edits with acceptance turned off, a story's hand-in waits for the user in the Inbox instead of at
Accept. A bug's waits on its card, which counts it ("N knowledge changes waiting for the Inbox once it's done"), until
the bug is done; then it is an Inbox item like a story's (amended 2026-12-12, STORY-100: a bug is checked and reaches
Done, ADR 0068).

- What a hand-in becomes is `handInState(knowledge, requireAccept)`: Edit writes (`written`); Propose edits with
  acceptance on waits for Accept (`pending`); anything else is kept for the Inbox (`inbox`): `pending` with
  `inbox: true` on the card. Changes kept for the Inbox hold nothing back: `reviewWaits` ignores them, so there is no
  Accept review, no merge gate, no withdrawn Accept, and Accept leaves them on the card.
- Under Read only the MCP is offered again, but lists only `hand_in_knowledge` (tools marked `readOnly`; the MCP asks
  the server `knowledge.readOnly` each time it lists or calls, and takes Read only as on when it can't tell). The
  server is the gate (`readOnlyGate`, amended in review): under Read only every agent call other than
  `knowledge.handIn` and `knowledge.readOnly` is refused with "Read only is on", whatever its tool says, so no other
  write reopens. Saving the knowledge setting tells every running chat's MCP its tools changed. The hand-in rules and
  the story's first line are given under Read only too, saying the changes wait in the Inbox for review once the work
  is finished; under Read only they hand in when the work is done (a session can't move its card there), and the Dev
  Lead when a bug's work is done.
- **What "finished" means** (amended in review). A story is finished once it has merged into its feature
  (`isMerged`), and the scan has its card on the feature's (or base) branch, not the story's worktree. Done alone is
  not finished: Accept and the hand-in write the worktree's card without committing it, so the story's branch tip
  disagrees with what the scan read until the merge. Until then it has no Inbox item. A bug is finished once it is in
  a done stage: it has no worktree, so its card is on its branch already (STORY-100).
- **Where the item lives.** On the card: its `pending`, wherever the card now is. A merged story's card is on the
  branch it merged into, so the item outlives the story's branch and worktree. The Inbox derives its items from each
  open project's work scan (`knowledgeItemOf`), so they hold across a restart and need no store of their own.
- **Approve** reads the card fresh from the tip of the branch it is on, and goes ahead only when that card's hand-in is
  the one the scan listed. Where that branch is checked out with the card changed and not committed, Approve and
  Dismiss are refused, saying so, rather than leaving the change behind. Approve then takes the same review as Accept
  (`reviewedPending`: every waiting change named once, rewordings read by `rewordChange` and `parseChange`). Unlike
  Accept it writes change by change (`planEach` over `planHandIn`): each kept change that no longer fits its file, or
  that a rewording names after an entry the file already has, stays in `pending`, as reworded, with why (`problem`),
  and the Inbox item stays with it for the user to reword again or dismiss. The rest are written. The files and the
  card are one commit `<id>: knowledge approved` on that branch, with its tip as parent (`commitCardOn`), by the
  user's git identity; a checkout that has the branch is fast-forwarded, as at Accept. When the branch is on GitHub,
  the result says it is now ahead, as Merge does (`aheadNote`). A stale review or a rewording the rules refuse is
  refused whole, writing nothing. A problem that names no change is the item's error, not every change's.
- **Dismiss**, once the user confirms, drops every waiting change in a commit of the card alone,
  `<id>: knowledge dismissed`.
- Both run in the card lane, like every other card write.

## Consequences

- One shape serves the write now and the reviews later. STORY-98 adds ticks and edits over `pending`, and STORY-99
  uses the ids and markers to tell applied changes from stale ones.
- A session can't damage files outside the knowledge set, or another card's entries, whatever it sends.
- A refused hand-in changes nothing, so the agent fixes its list and hands it in again.
- Under Edit, a file the user saved while Featra was writing is not overwritten, and nothing else of that hand-in
  stays written. The agent hands in again; changes already written are left out by their ids.
- Entries a hand-in writes carry a marker `<card>-<id>` at the end of their title, so the card can remove them later.
- A session that never hands in still reaches Acceptance. The rule is taught, not enforced.
