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
its case (a project's `context.md` stays `context.md`), and a file that is a link is written through to its target.

`planHandIn` is pure. It applies the list in order to the files' text and refuses the whole hand-in on any problem: an
entry that isn't there, a name that matches two entries, another card's entry, or a decision already superseded by
another. A change already applied, or a fact already logged, is left out and named in the result, so a hand-in can be
repeated:

- Each change has an id, a hash of its content. The card keeps the ids of the changes it has written, and a change
  handed in again with the same id is left out, whatever the files say now.
- A term, note, decision or question already in its file (by its whole entry) is left out. A question already answered
  in decisions.md (`Answers:`) is too. A decision equal to one that was superseded is logged again.
- A supersede whose new decision is already logged only marks the old one superseded.
- An ADR is already written only when one has exactly its title, whatever its file is called. A new ADR gets a
  `proposed` row in docs/adr/README.md after the last one.
- `Supersedes:` and `Answers:` lines carry the whole title of the entry they name.

STORY-99 reuses the same planner, and the ids, to tell whether stored changes still apply.

Who may hand in for a card follows `update_card` (shared `reportTarget`): a story session hands in for its own card
through its worktree, and the feature's Dev Lead can hand in for any of its stories or bugs. A feature is refused, and
so is a card with no worktree of its own: its working copy would be the feature's checkout or the user's own folder.

The list is kept on the card, in the front-matter key `knowledge: { written, pending, applied }`, so it travels with
the story's branch like the rest of the card. Each kept change has its id and the markers of the entries it wrote.
The lists have no length limit; the limit of 30 is for one hand-in's input.

- Under **Edit**, Featra writes the files into the card's worktree and so its branch, all or none. Every file is
  checked against what was read before any is written; if one fails (changed underneath, held open by another program)
  or the card's own write fails after them, the files already written are put back. A missing NOTES.md starts from its
  scaffold header. Written changes add to `written`, and their ids to `applied`. A removal of an entry the card only
  added takes the add out of `written` instead, so the pair leaves no trace in the list.
- Under **Propose edits**, nothing is written. The hand-in's changes replace `pending`, for STORY-98 and STORY-99 to
  review, and `written` stays as it was, so switching from Edit keeps the record of what was written.
- Under **read-only**, the MCP is withheld, as it already is for every agent write.

Featra commits nothing: the agent commits the files and the card with its work. The Accept view lists the written
changes grouped by file (`CardView.knowledge`), with no ticks, and shows nothing when there are none.

The session is told to hand in three ways: by the Developer role's rule, by a line in the story's first message, and by
the tool's description. The rule and the line follow the project's knowledge setting: under Edit "Featra writes them",
under Propose edits "they wait for review", and under read-only there is neither. The rule is added to the Developer's
prompt when a chat starts, not kept in the preset, so Settings shows the role as written. The move to Acceptance does
not depend on a hand-in.

NOTES.md becomes a scaffold and setup item, beside the other knowledge files.

## Consequences

- One shape serves the write now and the reviews later. STORY-98 adds ticks and edits over `pending`, and STORY-99
  uses the ids and markers to tell applied changes from stale ones.
- A session can't damage files outside the knowledge set, or another card's entries, whatever it sends.
- A refused hand-in changes nothing, so the agent fixes its list and hands it in again.
- Under Edit, a file the user saved while Featra was writing is not overwritten, and nothing else of that hand-in
  stays written. The agent hands in again; changes already written are left out by their ids.
- Entries a hand-in writes carry a marker `<card>-<id>` at the end of their title, so the card can remove them later.
- A session that never hands in still reaches Acceptance. The rule is taught, not enforced.
