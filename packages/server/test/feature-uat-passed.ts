/** FEAT-1 accepted at UAT (STORY-94): its one scenario was written and passed, committed on its branch. */
import { serializeCard, toIso, withScenarios, withUatResult, withUatStarted, type Card } from "@featra/work-format";
import { cardPath } from "./card-repo.ts";
import { FEATURE_BRANCH, type FeatureWorld } from "./feature-end-world.ts";

export async function passUat(w: FeatureWorld): Promise<void> {
  const at = toIso(w.clock.now());
  const scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };
  const ready = withScenarios(withUatStarted(w.onFeature(), at), [scenario], "session:chat-1", at);
  const passed = withUatResult(ready, 0, scenario.title, "passed", at) as Card;
  await w.commitOn(FEATURE_BRANCH, cardPath("FEAT-1"), serializeCard(passed));
}
