/**
 * The `hand_in_knowledge` tool (STORY-97, ADR 0067): at hand-in, a story's or bug's session submits what it learned as
 * one list of changes to the knowledge files, and Featra writes it or keeps it for review. Its description is product
 * copy: Featra injects no system prompt (ADR 0006).
 */
import {
  changeName,
  ENTRY_FILES,
  HAND_IN_LIMITS,
  HAND_IN_TOOL,
  KNOWLEDGE_KINDS,
  parseHandIn,
  type KnowledgeChange,
} from "@featra/work-format";
import { ToolRefusal, type Tool } from "./tool-types.ts";

const text = (description: string) => ({ type: "string", description });

/** The changes left out as already logged, by name, as the result says them. */
export const alreadyLogged = (changes: readonly KnowledgeChange[]) =>
  `Already logged, so left out: ${changes.map((c) => `"${changeName(c)}"`).join(", ")}.`;

export const HAND_IN_KNOWLEDGE: Tool = {
  name: HAND_IN_TOOL,
  failed: "Not handed in.",
  readOnly: true,
  description: [
    "Hand in what the story or bug taught you about the project, before you move the card to Acceptance:",
    "one list of changes to the knowledge files, which Featra applies. Don't edit those files yourself.",
    "Kinds: `term` (CONTEXT.md), `note` (NOTES.md: a how-to or gotcha), `decision` (decisions.md), `question` (open-questions.md),",
    "`answer` (moves an open question to decisions.md), `adr` (a new ADR in docs/adr/). `fix: true` corrects a term or note;",
    "`supersedes` replaces a decision; `remove` takes out an entry this card logged. Name an entry by its marker's id or its title.",
    `Only ${ENTRY_FILES.join(", ")} and new ADRs change. Facts already logged are left out, and named.`,
    "A story session's card is its own; a Dev Lead names a story or bug of its feature. A card in a worktree of its own is",
    "written there; one with none gets a commit on its branch, refused while that branch is checked out.",
    `At most ${HAND_IN_LIMITS.changes} changes; an empty list when there is nothing. A refused hand-in changes nothing.`,
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      card: text("The story's or bug's id, such as STORY-10. A story session leaves it out."),
      changes: {
        type: "array",
        description: "The knowledge changes, applied in order. Empty when there is nothing to add.",
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: [...KNOWLEDGE_KINDS], description: "What the change does." },
            term: text("term: the term, as CONTEXT.md names it."),
            definition: text("term: what it means in this project."),
            topic: text("note: what the note is about, in a few words."),
            note: text("note: the how-to or gotcha, in one or two sentences."),
            fix: { type: "boolean", description: "term or note: true corrects the existing one in place." },
            decision: text("decision or adr: what was decided."),
            why: text("decision or answer: why."),
            rejected: { type: "array", items: { type: "string" }, description: "decision: alternatives rejected." },
            supersedes: text("decision: the decision it replaces, by its marker's id or its title."),
            question: text("question or answer: the question, as open-questions.md has it for an answer."),
            context: text("question or adr: what it depends on, or the ADR's context."),
            answer: text("answer: the answer, which becomes a decision."),
            title: text("adr: the ADR's title."),
            consequences: text("adr: what follows from it."),
            file: { type: "string", enum: [...ENTRY_FILES], description: "remove: the file the entry is in." },
            entry: text("remove: the entry, by its marker's id or its title."),
          },
          required: ["kind"],
        },
      },
    },
    required: ["changes"],
  },
  async run(input, host) {
    const parsed = parseHandIn(input);
    if (!parsed.ok) throw new ToolRefusal(parsed.error);
    const result = await host.handIn(parsed.value);
    const already = result.already.length ? ` ${alreadyLogged(result.already)}` : "";
    if (result.state === "inbox")
      return `Kept ${result.kept} change(s) on ${result.card} for the user to review in the Inbox once the work is finished; nothing written.${already}`;
    if (result.state === "pending")
      return `Kept ${result.kept} change(s) on ${result.card} for the user to review; nothing written yet.${already}`;
    if (result.files.length === 0) return `Nothing to write for ${result.card}.${already}`;
    return (
      `Wrote ${result.kept} change(s) for ${result.card} to ${result.files.join(", ")}.${already} ` +
      "Not committed: commit them and the card with your work."
    );
  },
};
