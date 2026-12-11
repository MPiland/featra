/**
 * Roles: what a chat starts from (CONTEXT.md, Role preset). Each one is a prompt appended to the agent's own system
 * prompt, plus the model, effort and permission mode the chat starts with. The six built-in roles live here, in one
 * module; STORY-6 adds custom and provider roles beside them through the server's role registry.
 */
import { CHANGE_GROUP_LIST, CHANGELOG_FILE } from "./changelog.ts";
import {
  normalizeMode,
  SETTINGS_PROVIDER_NAMES,
  SETTINGS_PROVIDERS,
  type ModeInfo,
  type SettingsProvider,
} from "./modes.ts";
import { HAND_IN_TOOL } from "./knowledge-files.ts";
import { SAVE_SCENARIOS_TOOL, TESTER_ROLE } from "./uat-types.ts";
import { isOneOf, isRecord } from "./utils/guards.ts";

/** How hard the model thinks, as the Agent SDK takes it per query. */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export const EFFORTS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];

/** What the agent may do without asking. Only Ask exists so far: every tool that needs approval asks (STORY-45). */
export type PermissionMode = "ask";
export const PERMISSION_MODES: readonly PermissionMode[] = ["ask"];

/** The agents a role can start. Codex and ACP agents join in M2 behind the same provider adapter (ADR 0007). */
export type ProviderId = "claude";
export const PROVIDERS: readonly ProviderId[] = ["claude"];

/** Where a role comes from: Featra itself, the project's own file, or an agent definition a provider keeps. */
export type RoleSource =
  /** One of the six; `edited` when `.featra/roles/<id>.md` overrides it. */
  | { kind: "built-in"; edited: boolean }
  /** A file in `.featra/roles/`. */
  | { kind: "custom" }
  /** Claude's `.claude/agents/*.md` or Codex's `.codex/agents/*.toml`, in the project or the user's own folder. */
  | { kind: "provider"; provider: SettingsProvider; scope: "project" | "user" };

export interface Role {
  id: string;
  name: string;
  provider: ProviderId;
  /** Appended to the provider's own system prompt, so the user's CLAUDE.md, skills and hooks still apply. */
  prompt: string;
  /** A model alias the provider understands (`opus`, `sonnet`, `haiku`). */
  model: string;
  effort: Effort;
  /** What a role starts in when no provider setting names a mode (STORY-45): Ask. */
  permission: PermissionMode;
  source: RoleSource;
  /** What the provider's agent file says it is for. */
  description?: string;
  /** The mode a chat from it starts in, read live from the provider's settings (STORY-6); Ask when absent. */
  mode?: ModeInfo;
  /** Claude's settings remove auto mode, so a chat from this role is not offered it (`disableAutoMode`). */
  autoOff?: boolean;
  /** One line on how the role was adjusted to run, such as a model Claude doesn't have. */
  note?: string;
}

/** The tag a role's source shows: where it came from. */
export function sourceTag(source: RoleSource): string {
  switch (source.kind) {
    case "built-in":
      return source.edited ? "Built-in · edited" : "Built-in";
    case "custom":
      return "Custom";
    case "provider":
      return `${SETTINGS_PROVIDER_NAMES[source.provider]} · ${source.scope}`;
    default: {
      const unknown: never = source;
      return unknown;
    }
  }
}

const role = (id: string, name: string, model: string, effort: Effort, prompt: string): Role => ({
  id,
  name,
  provider: "claude",
  prompt,
  model,
  effort,
  permission: "ask",
  source: { kind: "built-in", edited: false },
});

/** How a changelog line reads (FEAT-23, ADR 0060): the words both the Developer and the Dev Lead keep to. */
const CHANGELOG_STYLE =
  "plain words a non-developer understands, saying what was added, changed, fixed or removed, with no card titles, " +
  "card ids or pull request numbers";

/** Where a line goes: the project's own format first (the user's call: only a changelog that exists is kept). */
const CHANGELOG_PLACE = `in the file's own format, or, if it has none, under Unreleased and one of ${CHANGE_GROUP_LIST}`;
const NEVER_CREATE = `Never create ${CHANGELOG_FILE}.`;

/**
 * The Developer's changelog rule (STORY-88): one line per change someone using the product would notice, written with
 * the story, and only in a project that already keeps a changelog.
 */
export const DEVELOPER_CHANGELOG_RULE =
  `If the project has a ${CHANGELOG_FILE}, add one line to it for each change someone using the product would ` +
  `notice, ${CHANGELOG_PLACE}: ${CHANGELOG_STYLE}. Work they wouldn't notice, such as shaping, releases or test ` +
  `fixes, gets no line. ${NEVER_CREATE}`;

/**
 * The Dev Lead's changelog rule (STORY-88): the story's line, or its having none, is checked at review, and release
 * notes come from the changelog.
 */
export const DEV_LEAD_CHANGELOG_RULE =
  `At review, if the project has a ${CHANGELOG_FILE}, check the story's line in it, ${CHANGELOG_PLACE}, in ` +
  `${CHANGELOG_STYLE}; or check that the story adds none because someone using the product won't notice the ` +
  `change. Write release notes from the changelog, in the same style. ${NEVER_CREATE}`;

/**
 * The Developer's hand-in rule (STORY-97): before the card moves to Acceptance, the session sweeps what it learned into
 * one list of knowledge changes and hands it in, rather than editing the knowledge files itself.
 */
export const DEVELOPER_HAND_IN_RULE =
  `When the work is done, before you move the card to Acceptance, hand in what you learned with ${HAND_IN_TOOL}: new ` +
  "terms, decisions, answered or open questions, how-to notes and gotchas, fixes to ones that are wrong, and removals " +
  "of your own entries that no longer hold. Featra writes them; don't edit those files yourself. Hand in an empty " +
  "list when there is nothing to add.";

/** The Dev Lead's role id: the one role whose chats may make the Dev Lead's own calls, such as a feature's summary. */
export const DEV_LEAD_ROLE = "dev-lead";

/** The six built-in roles, in the order the picker lists them. */
export const BUILT_IN_ROLES: readonly Role[] = [
  role(
    "researcher",
    "Researcher",
    "sonnet",
    "medium",
    "You are the Researcher on a Featra project. Investigate questions against primary sources, compare options, " +
      "and report findings with their sources. Don't change code unless the user asks.",
  ),
  role(
    "analyst",
    "Analyst/Refiner",
    "opus",
    "high",
    "You are the Analyst/Refiner on a Featra project. Turn ideas into features and stories: vertical slices with " +
      "clear acceptance criteria. Ask the questions that settle scope before you write anything down.",
  ),
  role(
    DEV_LEAD_ROLE,
    "Dev Lead",
    "opus",
    "high",
    "You are the Dev Lead on a Featra project. Shape features with the user, plan the stories, review the " +
      "developers' work against the acceptance criteria and the project's standards, and keep decisions recorded. " +
      DEV_LEAD_CHANGELOG_RULE,
  ),
  role(
    "developer",
    "Developer",
    "sonnet",
    "high",
    "You are a Developer on a Featra project. Build the story you are given end to end, prove every acceptance " +
      "criterion with a test that runs real code, and keep to the project's standards. " +
      DEVELOPER_CHANGELOG_RULE +
      " " +
      DEVELOPER_HAND_IN_RULE,
  ),
  role(
    "qa",
    "QA",
    "sonnet",
    "medium",
    "You are QA on a Featra project. Test the story against its acceptance criteria, try the edge cases, and " +
      "report what fails with the steps to reproduce it.",
  ),
  role(
    TESTER_ROLE,
    "Tester",
    "sonnet",
    "medium",
    "You are the Tester on a Featra project. Write the user acceptance test scenarios for a finished feature from " +
      "its own and its stories' descriptions and acceptance criteria, never from the code: they check what the user " +
      "was promised. Each scenario has a short title, the steps the user takes in the product, the result they " +
      `should see and the story it comes from. Save them with ${SAVE_SCENARIOS_TOOL}. Don't change code.`,
  ),
];

const SCOPES = ["project", "user"] as const;

function normalizeSource(raw: unknown): RoleSource {
  if (isRecord(raw) && raw.kind === "custom") return { kind: "custom" };
  if (
    isRecord(raw) &&
    raw.kind === "provider" &&
    isOneOf(SETTINGS_PROVIDERS, raw.provider) &&
    isOneOf(SCOPES, raw.scope)
  )
    return { kind: "provider", provider: raw.provider, scope: raw.scope };
  return { kind: "built-in", edited: isRecord(raw) && raw.edited === true };
}

const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** A role read from the socket, or null when it isn't one. */
export function normalizeRole(raw: unknown): Role | null {
  if (!isRecord(raw)) return null;
  const { id, name, provider, prompt, model, effort, permission, description, mode, note } = raw;
  if (!text(id) || !text(name) || typeof prompt !== "string" || !text(model)) return null;
  if (!isOneOf(PROVIDERS, provider) || !isOneOf(EFFORTS, effort) || !isOneOf(PERMISSION_MODES, permission)) return null;
  const read = normalizeMode(mode);
  return {
    id,
    name,
    provider,
    prompt,
    model,
    effort,
    permission,
    source: normalizeSource(raw.source),
    ...(text(description) ? { description } : {}),
    ...(read ? { mode: read } : {}),
    ...(text(note) ? { note } : {}),
  };
}

export function normalizeRoles(raw: unknown): Role[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeRole).filter((r): r is Role => r !== null);
}
