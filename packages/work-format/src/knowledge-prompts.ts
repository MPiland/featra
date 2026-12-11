/**
 * What a session is told about its hand-in (STORY-97), by the project's knowledge setting: under Edit Featra writes
 * the changes, under Propose edits they wait for review, and under Read only there is no hand-in, so nothing is said.
 * Light (no parser), so a role's prompt can be built anywhere.
 */
import { HAND_IN_TOOL } from "./knowledge-files.ts";
import type { Role } from "./roles.ts";
import type { KnowledgePermission } from "./types.ts";

/** The role a story runs as by default, and the one the hand-in rule is for. */
const DEVELOPER = "developer";
/** The role that closes bugs, and the only one that may hand in for one. */
const DEV_LEAD = "dev-lead";

/** What becomes of the changes, under each setting that has a hand-in. */
const OUTCOME: Record<Exclude<KnowledgePermission, "read-only">, string> = {
  edit: "Featra writes them into your working copy",
  propose: "Nothing is written yet: they wait for review",
};

/**
 * The Developer's hand-in rule: before the card moves to Acceptance, the session sweeps what it learned into one list
 * of knowledge changes and hands it in, rather than editing the knowledge files itself. None under Read only.
 */
export function handInRule(knowledge: KnowledgePermission): string | null {
  if (knowledge === "read-only") return null;
  return (
    `When the work is done, before you move the card to Acceptance, hand in what you learned with ${HAND_IN_TOOL}: ` +
    "new terms, decisions, answered or open questions, how-to notes and gotchas, fixes to ones that are wrong, and " +
    `removals of your own entries that no longer hold. ${OUTCOME[knowledge]}; don't edit those files yourself. ` +
    "Hand in an empty list when there is nothing to add."
  );
}

/** The hand-in line of a story's first message: the sweep comes before Acceptance. None under Read only. */
export function storyHandIn(knowledge: KnowledgePermission): string | null {
  if (knowledge === "read-only") return null;
  return (
    `Before you move this card to Acceptance, hand in what you learned with ${HAND_IN_TOOL}, as one list of changes ` +
    `to the knowledge files. ${OUTCOME[knowledge]}.`
  );
}

/** The role as a chat of a project with `knowledge` runs it: the Developer's prompt ends with the hand-in rule. */
export function roleWithHandIn(role: Role, knowledge: KnowledgePermission): Role {
  return withRule(role, role.id === DEVELOPER ? handInRule(knowledge) : null);
}

/**
 * The Dev Lead's bug hand-in rule (STORY-97 final review): a bug has no session of its own, so the Dev Lead, the only
 * chat that may hand in for one, hands in what was learned when it closes it. None under Read only.
 */
export function bugHandInRule(knowledge: KnowledgePermission): string | null {
  if (knowledge === "read-only") return null;
  return (
    `When you close a bug, hand in what was learned for it with ${HAND_IN_TOOL}, naming the bug as its card. ` +
    `${OUTCOME[knowledge]}.`
  );
}

/** The role as a project with `knowledge` runs it: the Dev Lead's prompt ends with the bug hand-in rule. */
export function leadWithHandIn(role: Role, knowledge: KnowledgePermission): Role {
  return withRule(role, role.id === DEV_LEAD ? bugHandInRule(knowledge) : null);
}

const withRule = (role: Role, rule: string | null): Role =>
  rule ? { ...role, prompt: role.prompt.trim() ? `${role.prompt.trim()} ${rule}` : rule } : role;
