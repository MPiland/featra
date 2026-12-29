/**
 * Where checks run and what a run proves (STORY-56): pure rules. A project's checks run in CI or on this computer.
 * On this computer Featra runs the project's check command in a story's worktree, which makes the story Verified or
 * not, and each acceptance criterion's linked test, which makes that criterion Proven or not (ADR 0004). The evidence
 * is written to the card's history by `system`, only when it changes, so a re-run adds nothing while nothing differs.
 */
import { settleDone } from "./acceptance.ts";
import { ciEvent, ciVerdict, reopenedBug, reopensBug, settledByLaterCi } from "./bug-verdict.ts";
import { COMMAND_MAX } from "./config.ts";
import {
  checkedEvent,
  evidenceState,
  provenCommits,
  provenEvent,
  UNVERIFIED,
  unprovenEvent,
  VERIFIED,
} from "./evidence.ts";
import { recordEvidence } from "./history.ts";
import { isRun } from "./card-view-types.ts";
import { provenRuns, ranEvent } from "./proof-run.ts";
import type { ChecksWhere, GithubDetection } from "./checks-types.ts";
import { GITHUB_COPY } from "./prs-types.ts";
import { isRecord } from "./utils/guards.ts";
import type { Card, ProjectConfig } from "./types.ts";

export { bugChecksApply, checksApply, inReview, reviewStage } from "./review-stages.ts";

export const CHECKS_COPY = {
  ci: "Public on GitHub with workflows, so CI runs the checks.",
  noGithub: "Not on GitHub, so checks run on this computer.",
  noWorkflows: "No GitHub workflows, so checks run on this computer.",
  notPublic: "Private on GitHub, where CI minutes are limited, so checks run on this computer.",
  unknown: "Couldn't tell if it's public on GitHub. Choose where checks run.",
  /** On a card whose checks wait for GitHub's answer (BUG-97). */
  whereUnknown: "Couldn't tell if the checks run on CI. Trying again. Or choose in Project settings.",
  notFeatra: "This folder isn't a Featra project.",
  noCommand: "No check command yet. Set one in Project settings.",
} as const;

/** Where checks run when the user hasn't chosen: CI only for a public GitHub repo with workflows, and why. */
export function defaultChecksWhere(found: GithubDetection): { where: ChecksWhere; reason: string } {
  if (!found.remote) return { where: "local", reason: CHECKS_COPY.noGithub };
  if (!found.workflows) return { where: "local", reason: CHECKS_COPY.noWorkflows };
  if (found.public === null) return { where: "local", reason: CHECKS_COPY.unknown };
  if (!found.public) return { where: "local", reason: CHECKS_COPY.notPublic };
  return { where: "ci", reason: CHECKS_COPY.ci };
}

/** Whether `found` settles the default: visibility counts only for a GitHub repo with workflows (BUG-92). */
export const whereKnown = (found: GithubDetection) =>
  !found.unknown && !(found.remote && found.workflows && found.public === null);

/** The default as Project settings show it, and why: neither place while it isn't known, so either can be chosen. */
export function shownChecksWhere(found: GithubDetection | null): { where: ChecksWhere | null; reason: string } {
  if (!found || found.unknown) return { where: null, reason: GITHUB_COPY.unchecked };
  const { where, reason } = defaultChecksWhere(found);
  return { where: whereKnown(found) ? where : null, reason };
}

/**
 * Where the project's checks run: its own choice, else the default for what Featra found; null while that isn't known,
 * which is neither place (BUG-97).
 */
export function checksWhere(config: ProjectConfig, found: GithubDetection): ChecksWhere | null {
  return config.checksWhere ?? (whereKnown(found) ? defaultChecksWhere(found).where : null);
}

/** What a finished run found: whether the check command passed, and each linked criterion's result. */
export interface CheckOutcome {
  /** Null when the check command wasn't run, so Verified stays as it was. */
  passed: boolean | null;
  /**
   * AC number (1-based) and whether every test linked to it passed; `run` is the run that proved it, a CI run's URL or
   * `local` (STORY-69), recorded with the proof.
   */
  acs: readonly { ac: number; passed: boolean; run?: string }[];
  /** The commit the verdict is for (STORY-12): recorded as `checked:<commit>` when the check command ran on it, and
   * with each criterion it proves (`proven:<n>@<commit>`, STORY-59). */
  head?: string;
  /**
   * Whose verdict it is: CI's, or this computer's, which CI's replaces for a bug (STORY-100). A story's pass from CI
   * says so too, as it is no local run for a merge on this computer (BUG-128). `ci-later`, with no verdict (`passed`
   * null): CI reported on a later commit than `head` only, so this computer's verdict for it stands.
   */
  source?: "ci" | "local" | "ci-later";
}

/**
 * The card with the run's evidence in its history, by `by`: Verified or not when the check command ran, and each
 * linked criterion Proven or not. Only changes are recorded. A story the user already accepted then moves to Done
 * when Verified arrives (`settleDone`). The same card, unchanged, when the run changes nothing.
 */
export function withCheckEvidence(card: Card, config: ProjectConfig, outcome: CheckOutcome, by: string, at: string) {
  if (outcome.source === "ci-later") return settledByLaterCi(card, outcome.head, by, at);
  const before = evidenceState(card);
  let next = card;
  // The commit first, so the verdict stays the run's last word on the card.
  // A verdict whose commit isn't known clears the one before: Verified is then for no known commit.
  // A verdict from this computer after CI's for the same commit says the commit again: the verdict is its now.
  const fromCi = ciVerdict(card);
  const moved = (outcome.head || null) !== before.checkedHead || (outcome.source === "local" && fromCi);
  if (outcome.passed !== null && moved) next = recordEvidence(next, checkedEvent(outcome.head ?? ""), by, at);
  if (outcome.passed !== null && outcome.source === "ci" && outcome.head && (moved || !fromCi)) {
    next = recordEvidence(next, ciEvent(outcome.head), by, at);
  }
  if (outcome.passed === true && !before.verified) next = recordEvidence(next, VERIFIED, by, at);
  if (outcome.passed === false && before.verified) next = recordEvidence(next, UNVERIFIED, by, at);
  const commits = provenCommits(card);
  const runs = provenRuns(card);
  for (const { ac, passed, run } of outcome.acs) {
    if (ac < 1 || ac > card.acs.length) continue;
    const proven = before.provenAcs.includes(ac);
    // Proof for a new commit is recorded with it, so what was proven at an older commit isn't taken for this one.
    const fresh = !!outcome.head && commits.get(ac) !== outcome.head;
    const reproved = passed && (!proven || fresh);
    if (reproved) next = recordEvidence(next, provenEvent(ac, outcome.head), by, at);
    // The run is kept whenever it isn't the one already kept: a CI run after a local one, or a re-run, at one commit.
    const kept = reproved ? undefined : runs.get(ac);
    if (passed && isRun(run, card.pr) && run !== kept) next = recordEvidence(next, ranEvent(ac, run), by, at);
    if (!passed && proven) next = recordEvidence(next, unprovenEvent(ac), by, at);
  }
  // A bug Done on this computer's verdict that CI then fails is reopened (PR #140 re-review, the user's decision).
  if (reopensBug(card, config, outcome)) return reopenedBug(next, config, by, at);
  return next === card ? card : settleDone(next, config, by, at);
}

/** What the Dev Lead may propose: a check command, a linked-test command, or both. */
export interface ProposeInput {
  command?: string;
  testCommand?: string;
}

export const PROPOSE_MESSAGES = {
  none: "Give a check command, a linked test command, or both.",
  bad: (what: string) => `${what} must be one line of text, at most ${COMMAND_MAX} characters.`,
  proposed: "Proposed in Project settings. The user confirms it there; nothing runs until they do.",
} as const;

/** `v` trimmed when it is one line of text of a sensible length, else null. */
const oneLine = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" && !/[\r\n\0]/.test(v) && v.trim().length <= COMMAND_MAX ? v.trim() : null;

/** A `propose_check_command` call's input, or what to fix. */
export function parseProposeInput(input: unknown): { ok: true; value: ProposeInput } | { ok: false; error: string } {
  const raw = isRecord(input) ? input : {};
  const value: ProposeInput = {};
  if (raw.command !== undefined) {
    const command = oneLine(raw.command);
    if (command === null) return { ok: false, error: PROPOSE_MESSAGES.bad("The check command") };
    value.command = command;
  }
  if (raw.testCommand !== undefined) {
    const testCommand = oneLine(raw.testCommand);
    if (testCommand === null) return { ok: false, error: PROPOSE_MESSAGES.bad("The linked test command") };
    value.testCommand = testCommand;
  }
  return value.command === undefined && value.testCommand === undefined
    ? { ok: false, error: PROPOSE_MESSAGES.none }
    : { ok: true, value };
}
