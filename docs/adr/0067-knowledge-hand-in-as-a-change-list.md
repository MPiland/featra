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
  card, or its marker id starts with the card's id.

Only the knowledge files can be named, never CLAUDE.md, AGENTS.md or any other path. An existing entry is named by its
marker id or by its first line.

`planHandIn` is pure. It applies the list in order to the files' text and refuses the whole hand-in on any problem: an
entry that isn't there, a name that matches two entries, another card's entry, or a decision already superseded. A fact
already in its file is left out and reported, so it is not added twice. STORY-99 reuses the same planner to tell
whether stored changes still apply.

Who may hand in for a card follows `update_card` (shared `reportTarget`): a story session hands in for its own card
through its worktree, and the feature's Dev Lead can hand in for any of its stories or bugs. A feature is refused.

The list is kept on the card, in the front-matter key `knowledge: { state, changes }`, so it travels with the story's
branch like the rest of the card:

- Under **Edit**, Featra writes the files into the card's working copy, the story's worktree and so its branch. A
  missing NOTES.md starts from its scaffold header. The state is `written`, and later hand-ins add to the list.
- Under **Propose edits**, nothing is written. The state is `pending`, and the next hand-in replaces the list, for
  STORY-98 and STORY-99 to review.
- Under **read-only**, the MCP is withheld, as it already is for every agent write.

Featra commits nothing: the agent commits the files and the card with its work. The Accept view lists a written
hand-in grouped by file (`CardView.knowledge`), with no ticks, and shows nothing when the list is empty.

The session is told to hand in three ways: by the Developer role's rule, by a line in the story's first message, and by
the tool's description. The move to Acceptance does not depend on a hand-in.

NOTES.md becomes a scaffold and setup item, beside the other knowledge files.

## Consequences

- One shape serves the write now and the reviews later. STORY-98 adds ticks and edits over `knowledge.changes`, and
  STORY-99 runs `planHandIn` against the merged-into branch to find stale changes.
- A session can't damage files outside the knowledge set, or another card's entries, whatever it sends.
- A refused hand-in changes nothing, so the agent fixes its list and hands it in again.
- Under Edit, a file the user saved while Featra was writing is not overwritten. That write is refused, and the agent
  hands in again; changes already written are then reported as already logged.
- Entries a hand-in writes carry a marker `<card>-<id>`, so the card can remove them later.
- A session that never hands in still reaches Acceptance. The rule is taught, not enforced.
