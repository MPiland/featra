/**
 * STORY-94 review: the local API's UAT methods without the UAT module say which thing isn't available, a Pass or Fail
 * or the Tester's scenarios. The real feature API; there is no module behind it to fake.
 */
import { describe, expect, it } from "vitest";
import { UAT_MESSAGES } from "@featra/work-format";
import { createFeatureApi } from "../src/api-feature.ts";

const api = createFeatureApi({ card: () => ["/p", "FEAT-1"] });
const params = { dir: "/p", id: "FEAT-1", scenario: 0, title: "Sign in", result: "passed" };

describe("the UAT methods without the UAT module", () => {
  it("say a UAT result can't be saved here", async () => {
    await expect(api("feature.uatResult", params)).rejects.toThrow(UAT_MESSAGES.noResult);
  });

  it("say scenarios can't be written here", async () => {
    await expect(api("feature.writeScenarios", params)).rejects.toThrow(UAT_MESSAGES.noSave);
  });

  it("say the failures and feedback can't be sent here (STORY-95)", async () => {
    await expect(api("feature.uatSend", params)).rejects.toThrow(UAT_MESSAGES.noResult);
    await expect(api("feature.uatFeedback", { ...params, text: "Hi" })).rejects.toThrow(UAT_MESSAGES.noResult);
  });
});
