/**
 * What a session is told about its hand-in (STORY-97), by the project's knowledge setting: under Edit Featra writes
 * the changes, under Propose edits they wait for review, and under Read only they wait in the Inbox for the user, as
 * Read only proposes rather than writes (STORY-99).
 * Light (no parser), so a role's prompt can be built anywhere.
 */
import { HAND_IN_TOOL } from "./knowledge-files.ts";
import type { Role } from "./roles.ts";
import type { KnowledgePermission } from "./types.ts";

/** The role a story runs as by default, and the one the hand-in rule is for. */
const DEVELOPER = "developer";
/** The role that closes bugs, and the only one that may hand in for one. */
const DEV_LEAD = "dev-lead";

/** What becomes of the changes, under each setting. */
const OUTCOME: Record<KnowledgePermission, string> = {
  edit: "Featra writes them into your working copy",
  propose: "Nothing is written yet: they wait for review",
  "read-only": "Nothing is written: they wait in the Inbox for the user to review once the work is finished",
};

/**
 * When a session hands in: before it moves the card to Acceptance, or under Read only, where it can't move the card,
 * once the work is done (STORY-99 review). Story rule, a story's first message, and the Dev Lead's bug rule.
 */
const WHEN = {
  rule: (k: KnowledgePermission) =>
    k === "read-only"
      ? "When the work is done, before you end your turn,"
      : "When the work is done, before you move the card to Acceptance,",
  story: (k: KnowledgePermission) =>
    k === "read-only" ? "When the work is done," : "Before you move this card to Acceptance,",
  bug: (k: KnowledgePermission) => (k === "read-only" ? "When a bug's work is done," : "When you close a bug,"),
};

/**
 * The Developer's hand-in rule: before the card moves to Acceptance, the session sweeps what it learned into one list
 * of knowledge changes and hands it in, rather than editing the knowledge files itself.
 */
export function handInRule(knowledge: KnowledgePermission): string {
  return (
    `${WHEN.rule(knowledge)} hand in what you learned with ${HAND_IN_TOOL}: ` +
    "new terms, decisions, answered or open questions, how-to notes and gotchas, fixes to ones that are wrong, and " +
    `removals of your own entries that no longer hold. ${OUTCOME[knowledge]}; don't edit those files yourself. ` +
    "Hand in an empty list when there is nothing to add."
  );
}

/** The hand-in line of a story's first message: the sweep comes before Acceptance, or under Read only at the end. */
export function storyHandIn(knowledge: KnowledgePermission): string {
  return (
    `${WHEN.story(knowledge)} hand in what you learned with ${HAND_IN_TOOL}, as one list of changes ` +
    `to the knowledge files. ${OUTCOME[knowledge]}.`
  );
}

/** The role as a chat of a project with `knowledge` runs it: the Developer's prompt ends with the hand-in rule. */
export function roleWithHandIn(role: Role, knowledge: KnowledgePermission): Role {
  return withRule(role, role.id === DEVELOPER ? handInRule(knowledge) : null);
}

/**
 * The Dev Lead's bug hand-in rule (STORY-97 final review): a bug has no session of its own, so the Dev Lead, the only
 * chat that may hand in for one, hands in what was learned when it closes it.
 */
export function bugHandInRule(knowledge: KnowledgePermission): string {
  return (
    `${WHEN.bug(knowledge)} hand in what was learned for it with ${HAND_IN_TOOL}, naming the bug as its card. ` +
    `${OUTCOME[knowledge]}.`
  );
}

/** The role as a project with `knowledge` runs it: the Dev Lead's prompt ends with the bug hand-in rule. */
export function leadWithHandIn(role: Role, knowledge: KnowledgePermission): Role {
  return withRule(role, role.id === DEV_LEAD ? bugHandInRule(knowledge) : null);
}

const withRule = (role: Role, rule: string | null): Role =>
  rule ? { ...role, prompt: role.prompt.trim() ? `${role.prompt.trim()} ${rule}` : rule } : role;
