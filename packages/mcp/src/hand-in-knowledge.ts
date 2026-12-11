/**
 * The `hand_in_knowledge` tool (STORY-97, ADR 0067): at hand-in, a story's or bug's session submits what it learned as
 * one list of changes to the knowledge files, and Featra writes it or keeps it for review. Its description is product
 * copy: Featra injects no system prompt (ADR 0006).
 */
import { ENTRY_FILES, HAND_IN_LIMITS, HAND_IN_TOOL, KNOWLEDGE_KINDS, parseHandIn } from "@featra/work-format";
import { ToolRefusal, type Tool } from "./tool-types.ts";

const text = (description: string) => ({ type: "string", description });

export const HAND_IN_KNOWLEDGE: Tool = {
  name: HAND_IN_TOOL,
  failed: "Not handed in.",
  description: [
    "Hand in what your story or bug taught you about the project, when the work is done and before you move the card to Acceptance.",
    "Give one list of changes to the knowledge files and Featra applies it: don't edit those files yourself.",
    "Kinds: `term` (a CONTEXT.md term and its definition), `note` (a NOTES.md how-to note or gotcha: a build quirk, a test trap, a command),",
    "`decision` (a decisions.md decision, why, and what was rejected), `question` (an open-questions.md question still open),",
    "`answer` (an open question answered: it leaves open-questions.md and its answer goes into decisions.md), `adr` (a new ADR in docs/adr/, numbered for you).",
    "Correct a term or note that is wrong with `fix: true`, in place. Replace a decision with a new one that names it in `supersedes`: the old one is marked superseded.",
    "Take out an entry you logged earlier on this card with `remove`, naming its `file` and the `entry`. Another card's entry, or one written by hand, can't be removed.",
    "Name an existing entry by its marker's id (<!-- featra:ID -->) or by its first line, as the file has it.",
    `Only ${ENTRY_FILES.join(", ")} and new ADRs can be changed: never CLAUDE.md, AGENTS.md or any other file.`,
    "A fact already logged is left out, and the result says which. In a story session the card is yours (`card` is optional); a Dev Lead names a story or bug of its feature.",
    "When the project lets agents edit knowledge, the changes are written into your working copy at once, NOTES.md created if missing: commit them, and the card, with your work.",
    "Otherwise they are kept on the card for the user to review, and nothing is written yet. Handing in again adds written changes to the earlier ones, and replaces a list waiting for review.",
    `Hand in an empty list when there is nothing to add. At most ${HAND_IN_LIMITS.changes} changes. A refused hand-in changes nothing: fix the list and hand it in again.`,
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
            supersedes: text("decision: the decision it replaces, by its marker's id or its first line."),
            question: text("question or answer: the question, as open-questions.md has it for an answer."),
            context: text("question or adr: what it depends on, or the ADR's context."),
            answer: text("answer: the answer, which becomes a decision."),
            title: text("adr: the ADR's title."),
            consequences: text("adr: what follows from it."),
            file: { type: "string", enum: [...ENTRY_FILES], description: "remove: the file the entry is in." },
            entry: text("remove: the entry, by its marker's id or its first line."),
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
    const already = result.already.length ? ` ${result.already.length} already logged, so left out.` : "";
    if (result.state === "pending")
      return `Kept ${result.kept} change(s) on ${result.card} for the user to review; nothing written yet.${already}`;
    if (result.files.length === 0) return `Nothing to write for ${result.card}.${already}`;
    return (
      `Wrote ${result.kept} change(s) for ${result.card} to ${result.files.join(", ")}.${already} ` +
      "Not committed: commit them and the card with your work."
    );
  },
};
