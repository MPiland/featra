/** BUG-152: the card of a story that merges with a pass of another commit than the merged one. */
import { describe, expect, it } from "vitest";
import {
  evidenceState,
  mergedStory,
  mergedWithoutPass,
  parseCard,
  recordAcceptance,
  serializeCard,
  setStatus,
  withCheckEvidence,
  withoutPass,
  type Card,
} from "../src/index.ts";
import { at, config, story } from "./fixtures.ts";

const checked = (card: Card, passed: boolean, head: string, when = at(1)) =>
  withCheckEvidence(card, config, { passed, acs: [], head }, "system", when);
const waiting = () => setStatus(story("STORY-1", "FEAT-1"), "Acceptance", "developer", at(0));
const done = () => checked(recordAcceptance(waiting(), true, "user", at(0)), true, "a1");
const merged = (card: Card, when = at(5)) => mergedStory(card, "feature/1", "system", when);
const lost = (card: Card) => merged(withoutPass(card, config, "system", at(5)));

describe("withoutPass", () => {
  it("takes a Done story back to Acceptance, still accepted, and a pass of what was merged makes it Done", () => {
    expect(done().status).toBe("Done");
    const card = parseCard(serializeCard(lost(done())));
    expect(card.status).toBe("Acceptance");
    expect(evidenceState(card)).toMatchObject({ verified: false, accepted: true });
    expect(checked(card, true, "b2", at(6)).status).toBe("Done");
  });

  it("leaves a story in the stage it is in when that needs no Verified", () => {
    const card = withoutPass(checked(waiting(), true, "a1"), config, "system", at(5));
    expect(card.status).toBe("Acceptance");
    expect(evidenceState(card)).toMatchObject({ verified: false, accepted: false });
  });

  it("leaves research Done, which has no checks", () => {
    expect(withoutPass({ ...done(), role: "researcher" }, config, "system", at(5)).status).toBe("Done");
  });
});

describe("mergedWithoutPass", () => {
  it.each<[string, Card, boolean]>([
    ["lost its Verified as it was merged", lost(done()), true],
    ["kept it", merged(done()), false],
    ["never had it", merged(waiting()), false],
    ["lost it before it was merged", merged(withoutPass(done(), config, "system", at(4))), false],
    ["had its merged work fail since", checked(lost(done()), false, "b2", at(6)), false],
    ["had it pass since", checked(lost(done()), true, "b2", at(6)), false],
  ])("for a story that %s", (_, card, expected) => {
    expect(mergedWithoutPass(card)).toBe(expected);
  });
});
