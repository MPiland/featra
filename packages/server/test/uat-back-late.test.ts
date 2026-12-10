/**
 * A failure goes back when git's events come late (STORY-95, found on macOS in CI): the run's end commits `sent` onto
 * the feature's branch, which nobody has checked out, so only a ref moves; the Dev Lead's `route_failure` comes at once,
 * before any watcher has heard it. The read after Featra's own commit reads git again (ADR 0066), so the route sees
 * the failures sent.
 * The world of uat-back.test.ts (uat-world.ts), with a file watcher that never fires.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCard, scenariosOf, UAT_BACK_MESSAGES, uatStatusOf, type Scenario } from "@featra/work-format";
import { cardPath } from "./card-repo.ts";
import { BRANCH, LEAD, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";
import { silentWatch } from "./watch-spy.ts";

const ONE: Scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };
const TWO: Scenario = { title: "Sign out", steps: ["Sign out"], expected: "Sign-in shows", story: "STORY-1" };

let w: UatWorld;

beforeEach(async () => {
  w = await uatWorld({ watchFolder: silentWatch });
  await w.start();
  w.others = LEAD_CHATS;
  await w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [ONE, TWO] }, "chat-1");
  await w.settle();
});

afterEach(async () => {
  await w.dispose();
});

const result = (scenario: number, r: "passed" | "failed", note?: string) =>
  w.uat.result({
    dir: w.repo.main,
    id: "FEAT-1",
    scenario,
    title: scenariosOf(w.onBranch())[scenario]!.title,
    result: r,
    ...(note ? { note } : {}),
  });

describe("a UAT failure routed right after the run's end, with no git event heard", () => {
  it("reopens the story and records where the failure went", async () => {
    await result(0, "failed", "The home page never shows");
    await result(1, "passed");
    expect(uatStatusOf(w.onBranch())).toBe("sent");
    const answer = await w.uat.routeFailure(
      w.repo.main,
      { feature: "FEAT-1", scenario: "Sign in", to: "story", story: "STORY-1" },
      LEAD,
    );
    expect(answer.message).toContain(UAT_BACK_MESSAGES.reopened("STORY-1"));
    expect(scenariosOf(w.onBranch())[0]?.sentTo).toBe("STORY-1");
    const story = parseCard(w.repo.git(w.repo.main, "show", `${BRANCH}:${cardPath("STORY-1")}`) + "\n");
    expect(story.status).not.toBe("Done");
  });
});
