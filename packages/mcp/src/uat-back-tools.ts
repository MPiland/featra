/**
 * The UAT tools of STORY-95: the Dev Lead puts each failure the user's run sent it somewhere (`route_failure`) and says
 * where each piece of feedback went (`route_feedback`); once the fixes are accepted, the feature's Tester picks the
 * follow-up run (`mark_affected`). Their descriptions are product copy: they are what teaches the agents when to use
 * them, since Featra injects no system prompt (ADR 0006).
 */
import {
  BUG_ROUTE,
  MARK_AFFECTED_TOOL,
  parseMarkAffected,
  parseRouteFailure,
  parseRouteFeedback,
  ROADMAP,
  ROUTE_FAILURE_TOOL,
  ROUTE_FEEDBACK_TOOL,
} from "@featra/work-format";
import { ToolRefusal, type Tool } from "./tool-types.ts";

const line = (description: string) => ({ type: "string", description });
const FEATURE = line("The feature's card id, such as FEAT-9.");

export const ROUTE_FAILURE: Tool = {
  name: ROUTE_FAILURE_TOOL,
  failed: "Not sent.",
  uat: true,
  description: [
    "Put a failure from the user's acceptance test run of a feature you lead where it gets fixed.",
    "The failures reach this chat as 'UAT failures for FEAT-n', each with the user's note. Call this once for each.",
    "Give `to` as the id of the story the failure belongs to: the story is reopened, with the note as a task.",
    `When it fits no story, give \`to\` as ${BUG_ROUTE} and a short \`title\`: a bug is filed under the feature.`,
    "The user sees where each failure went. Then start the fixes as usual.",
    "It is refused for a story session, for a failure already put somewhere, and for a story still in progress.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      feature: FEATURE,
      scenario: line("The failed scenario's title, as the message gives it."),
      to: line(`The story's card id, such as STORY-12, or ${BUG_ROUTE}.`),
      title: line(`The bug's title, when \`to\` is ${BUG_ROUTE}.`),
    },
    required: ["feature", "scenario", "to"],
  },
  async run(input, host) {
    const parsed = parseRouteFailure(input);
    if (!parsed.ok) throw new ToolRefusal(parsed.error);
    return (await host.routeFailure(parsed.value)).message;
  },
};

export const ROUTE_FEEDBACK: Tool = {
  name: ROUTE_FEEDBACK_TOOL,
  failed: "Not recorded.",
  uat: true,
  description: [
    "Say where a piece of the user's feedback from an acceptance test run went.",
    "It reaches this chat as 'UAT feedback on FEAT-n (#k): ...'. It isn't a failure and doesn't hold the feature back.",
    "Make it a draft card (draft it as usual, then give `to` as draft and the card's id as `card`),",
    `or add it to the project's roadmap and give \`to\` as ${ROADMAP}. The user sees which.`,
    "It is refused for a story session, for feedback already recorded, and for a card that isn't a draft.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      feature: FEATURE,
      feedback: { type: "integer", description: "The feedback's number, k in the message." },
      to: { type: "string", enum: ["draft", ROADMAP], description: "Where it went." },
      card: line("The draft card's id, such as FEAT-12, when `to` is draft."),
    },
    required: ["feature", "feedback", "to"],
  },
  async run(input, host) {
    const parsed = parseRouteFeedback(input);
    if (!parsed.ok) throw new ToolRefusal(parsed.error);
    return (await host.routeFeedback(parsed.value)).message;
  },
};

export const MARK_AFFECTED: Tool = {
  name: MARK_AFFECTED_TOOL,
  failed: "Not marked.",
  uat: true,
  description: [
    "Pick the follow-up acceptance test run of a feature whose UAT failures were fixed.",
    "Give the titles of the passed scenarios the fixes may have changed: they run again with the failed ones.",
    "Give an empty list when the fixes affect none. The other passed scenarios keep their results.",
    "It is refused for any chat but the feature's Tester, and before the fixes are accepted.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      feature: FEATURE,
      scenarios: {
        type: "array",
        items: { type: "string" },
        description: "The affected passed scenarios' titles.",
      },
    },
    required: ["feature", "scenarios"],
  },
  async run(input, host) {
    const parsed = parseMarkAffected(input);
    if (!parsed.ok) throw new ToolRefusal(parsed.error);
    return (await host.markAffected(parsed.value)).message;
  },
};

export const UAT_BACK_TOOLS: readonly Tool[] = [ROUTE_FAILURE, ROUTE_FEEDBACK, MARK_AFFECTED];
