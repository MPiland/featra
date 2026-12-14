/**
 * STORY-93: UAT's rules over a feature's card, run for real. Only the card data is built here (fixtures.ts calls
 * work-format's own constructors).
 */
import { describe, expect, it } from "vitest";
import {
  atUat,
  buildCardView,
  buildWorkList,
  configOverrides,
  FEATURE_END_MESSAGES,
  featureAcceptRefusal,
  featureApprovalOf,
  formatScenarios,
  MAIN,
  needsTester,
  normalizeChecksView,
  normalizeFeatureUat,
  normalizeInbox,
  stalledReason,
  STALLED_REASON_LINES,
  normalizeWorkList,
  parseCard,
  parseChecksPatch,
  parseConfig,
  parseScenarios,
  parseScenariosInput,
  SAVE_SCENARIOS_TOOL,
  SCENARIO_LIMITS,
  serializeCard,
  serializeConfig,
  testerPrompt,
  toolLabel,
  UAT_MESSAGES,
  uatOf,
  uatStatusOf,
  withFeatureAccepted,
  withScenarios,
  withUatStarted,
  type Card,
  type Scenario,
} from "../src/index.ts";
import { at, config, feature, moves, story } from "./fixtures.ts";

const ID = "FEAT-1";
const on = { ...config, uat: true };
const done = (id: string) => moves(story(id, ID), [1, "In Progress"], [2, "Done"]);
const owned = (card: Card) => ({ card, owner: MAIN, shownFrom: MAIN, path: `${card.id}.md` });
const SCENARIO: Scenario = {
  title: "Sign in",
  steps: ["Open the app", "Sign in with a password"],
  expected: "The home page shows",
  story: "STORY-1",
};
/** FEAT-1 with its one story Done, and the cards beside it. */
const finished = (card = feature(ID)) => [card, done("STORY-1")];
const withAcs = (c: Card, text: string): Card => ({ ...c, acs: [{ text, done: false, test: null }] });
/** The error a bad save input gets, or null when it is fine. */
const bad = (input: unknown) => {
  const r = parseScenariosInput(input);
  return r.ok ? null : r.error;
};

describe("the UAT switch (AC1)", () => {
  it("is off by default, and saved as uat in config.yaml", () => {
    expect(config.uat).toBe(false);
    expect(parseConfig("version: 1\nuat: true\n").uat).toBe(true);
    expect(configOverrides("version: 1\nuat: true\n")).toEqual({ version: 1, uat: true });
    expect(parseConfig(serializeConfig(on)).uat).toBe(true);
  });

  it("crosses the socket in the project settings, checked", () => {
    expect(parseChecksPatch({ uat: true })).toEqual({ uat: true });
    expect(parseChecksPatch({ uat: "yes" })).toBeNull();
    expect(normalizeChecksView({ uat: true }).uat).toBe(true);
    expect(normalizeChecksView({}).uat).toBe(false);
  });

  it("changes nothing when off: no wait at UAT, no Tester, Approve as before", () => {
    const cards = finished();
    expect(atUat(cards[0]!, cards, config)).toBe(false);
    expect(needsTester(cards[0]!, cards, config)).toBe(false);
    expect(featureAcceptRefusal(cards[0], ID, cards, config)).toBeNull();
    expect(featureApprovalOf(cards[0]!, cards, config, { mergeable: true, blocked: null })?.ready).toBe(true);
    expect(buildWorkList({ cards: cards.map(owned), stale: [], problems: [] }, config).uat).toBeUndefined();
  });
});

describe("a feature waits at UAT once its last story is accepted (AC2, AC5)", () => {
  it("waits, and needs a Tester, once every story is Done or Cancelled", () => {
    const cards = [...finished(), moves(story("STORY-2", ID), [1, "Cancelled"])];
    expect(atUat(cards[0]!, cards, on)).toBe(true);
    expect(needsTester(cards[0]!, cards, on)).toBe(true);
  });

  it("doesn't wait while a story is open, nor for a feature not in progress or accepted already", () => {
    const open = [feature(ID), done("STORY-1"), story("STORY-2", ID, { status: "In Progress" })];
    expect(atUat(open[0]!, open, on)).toBe(false);
    const planned = finished(feature(ID, "planned"));
    expect(atUat(planned[0]!, planned, on)).toBe(false);
    const accepted = finished(withFeatureAccepted(feature(ID), "user", at(5)));
    expect(atUat(accepted[0]!, accepted, on)).toBe(false);
    const s = done("STORY-1");
    expect(atUat(s, [s], on)).toBe(false);
  });

  it("needs one Tester only: none once one started", () => {
    const cards = finished(withUatStarted(feature(ID), at(5)));
    expect(atUat(cards[0]!, cards, on)).toBe(true);
    expect(needsTester(cards[0]!, cards, on)).toBe(false);
  });

  it("holds the merge to main: Accept and Approve say it waits for UAT", () => {
    const cards = finished();
    expect(featureAcceptRefusal(cards[0], ID, cards, on)).toBe(FEATURE_END_MESSAGES.uat);
    expect(FEATURE_END_MESSAGES.uat).toBe("Waiting for UAT.");
    expect(featureApprovalOf(cards[0]!, cards, on, { mergeable: true, blocked: null })).toEqual({
      step: "approve",
      ready: false,
      reason: FEATURE_END_MESSAGES.uat,
      base: "main",
    });
  });

  it("says first that stories are unfinished, before the wait for UAT", () => {
    const cards = [feature(ID), story("STORY-1", ID)];
    expect(featureApprovalOf(cards[0]!, cards, on, undefined)?.reason).toBe(FEATURE_END_MESSAGES.unfinished(ID, 1));
  });

  it("lets an accepted feature go on to Merge to main", () => {
    const cards = finished(withFeatureAccepted(feature(ID), "user", at(5)));
    expect(featureApprovalOf(cards[0]!, cards, on, { mergeable: true, blocked: null })?.ready).toBe(true);
  });
});

describe("the Tester's prompt (AC2)", () => {
  it("gives the feature's and its stories' descriptions and criteria, not the code, and how to save", () => {
    const f = { ...feature(ID), title: "Ship it", description: "People sign in." };
    const s = { ...done("STORY-1"), title: "Sign in", description: "With a password." };
    const other = { ...done("STORY-9"), parent: "FEAT-9", title: "Elsewhere" };
    const prompt = testerPrompt(withAcs(f, "The home page shows"), [withAcs(s, "A wrong password says so"), other]);
    for (const words of [
      "FEAT-1, Ship it",
      "People sign in.",
      "- The home page shows",
      "## STORY-1: Sign in",
      "With a password.",
      "- A wrong password says so",
      "not from the code",
      SAVE_SCENARIOS_TOOL,
    ])
      expect(prompt).toContain(words);
    expect(prompt).not.toContain("Elsewhere");
  });
});

describe("saving scenarios (AC2)", () => {
  it("takes a feature and its scenarios, each one line, ids upper-cased", () => {
    const raw = { ...SCENARIO, title: " Sign\nin ", story: "story-1" };
    expect(parseScenariosInput({ feature: "feat-1", scenarios: [raw] })).toEqual({
      ok: true,
      value: { feature: ID, scenarios: [SCENARIO] },
    });
  });

  it("says what to fix", () => {
    expect(bad({ feature: "STORY-1", scenarios: [SCENARIO] })).toBe(UAT_MESSAGES.badFeature);
    expect(bad(null)).toBe(UAT_MESSAGES.badFeature);
    expect(bad({ feature: ID, scenarios: [] })).toBe(UAT_MESSAGES.none);
    const many = Array.from({ length: SCENARIO_LIMITS.scenarios + 1 }, () => SCENARIO);
    expect(bad({ feature: ID, scenarios: many })).toBe(UAT_MESSAGES.tooMany);
    for (const broken of [
      { ...SCENARIO, title: "" },
      { ...SCENARIO, expected: undefined },
      { ...SCENARIO, story: "nope" },
      { ...SCENARIO, steps: [] },
      { ...SCENARIO, steps: "Open the app" },
      { ...SCENARIO, steps: Array.from({ length: SCENARIO_LIMITS.steps + 1 }, () => "Step") },
      { ...SCENARIO, title: "x".repeat(SCENARIO_LIMITS.text + 1) },
    ])
      expect(bad({ feature: ID, scenarios: [SCENARIO, broken] })).toBe(UAT_MESSAGES.bad(2));
  });

  it("writes them to the card as plain Markdown that reads back the same", () => {
    const two = [SCENARIO, { ...SCENARIO, title: "Sign out", steps: ["Sign out"], story: "STORY-2" }];
    const text = formatScenarios(two);
    expect(text).toContain("### Sign in\nStory: STORY-1\n\n1. Open the app\n2. Sign in with a password");
    expect(parseScenarios(text)).toEqual(two);
    expect(parseScenarios("### Half\nStory: STORY-1\n")).toEqual([]);
  });

  it("puts them on the card, replacing any before, with ready in its history by the Tester", () => {
    const started = withUatStarted(feature(ID), at(5));
    expect(uatStatusOf(feature(ID))).toBeNull();
    expect(started.history.at(-1)).toMatchObject({ field: "uat", from: null, to: "writing", by: "system" });
    expect(uatStatusOf(started)).toBe("writing");
    const once = withScenarios(started, [SCENARIO], "session:chat-1", at(6));
    const twice = withScenarios(once, [{ ...SCENARIO, title: "Again" }], "session:chat-1", at(7));
    expect(twice.history.at(-1)).toMatchObject({ field: "uat", from: "ready", to: "ready", by: "session:chat-1" });
    expect(twice.extraSections.filter((s) => s.heading === "Scenarios")).toHaveLength(1);
    // A restart reads the card from its file: the scenarios and the status survive it.
    const read = parseCard(serializeCard(twice));
    const cards = finished(read);
    expect(uatOf(read, cards, on)).toEqual({ status: "ready", scenarios: [{ ...SCENARIO, title: "Again" }] });
  });
});

describe("the feature card and the UAT view (AC3)", () => {
  it("show where the feature stands, writing then ready, only while it waits at UAT", () => {
    const writing = finished(withUatStarted(feature(ID), at(5)));
    expect(uatOf(writing[0]!, writing, on)).toEqual({ status: "writing", scenarios: [] });
    expect(uatOf(writing[0]!, writing, config)).toBeUndefined();
    expect(uatOf(feature(ID), finished(), on)).toBeUndefined();
    const view = buildCardView(owned(writing[0]!), true, { config: on, cards: writing });
    expect(view.uat).toEqual({ status: "writing", scenarios: [] });
  });

  it("list the feature with its UAT in the Work list, which says UAT is on", () => {
    const cards = finished(withScenarios(withUatStarted(feature(ID), at(5)), [SCENARIO], "session:c", at(6)));
    const raw = buildWorkList({ cards: cards.map(owned), stale: [], problems: [] }, on);
    const list = normalizeWorkList(JSON.parse(JSON.stringify(raw)));
    expect(list.uat).toBe(true);
    const row = list.epics.flatMap((e) => e.features).find((f) => f.id === ID);
    expect(row?.uat).toEqual({ status: "ready", scenarios: [SCENARIO] });
  });

  it("read a feature's UAT from the socket, dropping what is malformed", () => {
    expect(normalizeFeatureUat({ status: "ready", scenarios: [SCENARIO, { title: "x" }] })).toEqual({
      status: "ready",
      scenarios: [SCENARIO],
    });
    expect(normalizeFeatureUat({ status: "done" })).toBeUndefined();
  });
});

describe("the Inbox says when a feature is ready to test (AC4)", () => {
  it("carries ready features across the socket, dropping what is malformed", () => {
    const item = { project: "/p", feature: ID, title: "Ship it", since: at(6) };
    expect(normalizeInbox({ items: [], ready: [item, { feature: ID }] })).toEqual({ items: [], ready: [item] });
    expect(normalizeInbox({ items: [] })).toEqual({ items: [] });
  });

  it("carries features whose Tester couldn't start, with git's reason, dropping what has none (BUG-66)", () => {
    const item = { project: "/p", feature: ID, title: "Ship it", why: "Not now", since: at(6) };
    const bare = { ...item, why: "" };
    expect(normalizeInbox({ items: [], stalled: [item, bare] })).toEqual({ items: [], stalled: [item] });
    expect(normalizeInbox({ items: [], stalled: [bare] })).toEqual({ items: [] });
  });

  it("keeps git's reason line for line, without blank lines, and only its last lines (BUG-66)", () => {
    expect(stalledReason("  Not now  \r\n")).toBe("  Not now");
    expect(stalledReason("a\n\n  \nb\r\nc")).toBe("a\nb\nc");
    const lines = Array.from({ length: STALLED_REASON_LINES + 2 }, (_, i) => `line ${i + 1}`);
    expect(stalledReason(lines.join("\n"))).toBe(["…", ...lines.slice(2)].join("\n"));
    expect(stalledReason(lines.slice(0, STALLED_REASON_LINES).join("\n")).split("\n")).toHaveLength(6);
    expect(stalledReason("\n \n")).toBe("");
  });

  it("labels the Tester's save for the transcript", () => {
    expect(toolLabel(SAVE_SCENARIOS_TOOL, { feature: ID }).done).toContain("Saved the scenarios for");
  });
});
