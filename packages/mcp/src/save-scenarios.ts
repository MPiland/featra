/**
 * The `save_scenarios` tool (STORY-93): the Tester saves the user acceptance test scenarios it wrote for a finished
 * feature, and the feature is then ready to test in the UAT view. Its description is product copy: it is what teaches
 * the Tester how to use it, since Featra injects no system prompt (ADR 0006).
 */
import { parseScenariosInput, SAVE_SCENARIOS_TOOL, SCENARIO_LIMITS } from "@featra/work-format";
import { ToolRefusal, type Tool } from "./tool-types.ts";

const line = (description: string) => ({ type: "string", description });

export const SAVE_SCENARIOS: Tool = {
  name: SAVE_SCENARIOS_TOOL,
  failed: "Not saved.",
  uat: true,
  description: [
    "Save the user acceptance test scenarios you wrote for a finished feature, so the user can run them in the UAT view.",
    "Write them from the feature's and its stories' descriptions and acceptance criteria, not from the code.",
    "Send every scenario each time: a save replaces the ones before.",
    `At most ${SCENARIO_LIMITS.scenarios} scenarios, each with 1 to ${SCENARIO_LIMITS.steps} steps.`,
    "It is refused for any chat but the feature's Tester, and for a feature that isn't waiting at UAT.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      feature: line("The feature's card id, such as FEAT-9."),
      scenarios: {
        type: "array",
        description: "The scenarios, in the order the user runs them.",
        items: {
          type: "object",
          properties: {
            title: line("What the scenario checks, in a few words."),
            steps: {
              type: "array",
              items: { type: "string" },
              description: "What the user does in the product, one step each, in order.",
            },
            expected: line("What the user should see when the steps are done."),
            story: line("The card id of the story it comes from, such as STORY-12."),
          },
          required: ["title", "steps", "expected", "story"],
        },
      },
    },
    required: ["feature", "scenarios"],
  },
  async run(input, host) {
    const parsed = parseScenariosInput(input);
    if (!parsed.ok) throw new ToolRefusal(parsed.error);
    return (await host.saveScenarios(parsed.value)).message;
  },
};
