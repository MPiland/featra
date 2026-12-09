/**
 * STORY-96 AC3: which annotations in a UAT run's preview go with a Fail or feedback (uat-annotations.ts, ADR 0065).
 * Pure: each belongs to the scenario open when it was made, and goes only with that one's Fail or feedback.
 */
import { describe, expect, it } from "vitest";
import type { Annotation } from "../src/annotations.ts";
import {
  attachFor,
  failHighest,
  heldCount,
  holdKey,
  ownerNow,
  scenarioKey,
  sentOf,
  tracked,
  type Owners,
} from "../src/uat-annotations.ts";

const SIGN_IN = scenarioKey({ title: "Sign in" });
const SIGN_OUT = scenarioKey({ title: "Sign out" });
const NONE = { highest: 0, held: [] };

/** The owners once the pane's list went through each of `lists`, with the scenario open at each. */
const through = (...steps: [string[], string | null][]): Owners =>
  steps.reduce<Owners>((owners, [ids, open]) => tracked(owners, ids, open), new Map());

const annotation = (id: string): Annotation => ({
  id,
  comment: `Comment ${id}`,
  kind: "region",
  elements: [],
  region: { x: 0, y: 0, width: 10, height: 10 },
  url: "http://localhost:5173/",
  viewport: { width: 800, height: 600, dpr: 1, device: null },
  screenshot: null,
  consoleErrors: [],
  source: null,
});

describe("a scenario's key", () => {
  it("is its run and title, so the same title in a follow-up run is another scenario", () => {
    expect(scenarioKey({ title: "Sign in", run: 1 })).toBe(SIGN_IN);
    expect(scenarioKey({ title: "Sign in", run: 2 })).not.toBe(SIGN_IN);
  });
});

describe("which scenario an annotation belongs to", () => {
  it("is the one open when it was made", () => {
    const owners = through([["a"], SIGN_IN]);
    expect(attachFor(owners, ["a"], "fail", SIGN_IN, NONE)).toEqual({ ids: ["a"], first: 1 });
  });

  it("stays the one it was made in when the user switches scenario", () => {
    const owners = through([["a"], SIGN_IN], [["a", "b"], SIGN_OUT]);
    expect(attachFor(owners, ["a", "b"], "fail", SIGN_OUT, NONE).ids).toEqual(["b"]);
    expect(attachFor(owners, ["a", "b"], "fail", SIGN_IN, NONE).ids).toEqual(["a"]);
  });

  it("is forgotten when the annotation is removed, and goes with no call", () => {
    const owners = through([["a", "b"], SIGN_IN], [["b"], SIGN_IN]);
    expect([...owners.keys()]).toEqual(["b"]);
    expect(attachFor(owners, ["b"], "fail", SIGN_IN, NONE).ids).toEqual(["b"]);
  });

  it("is none when no scenario was open: a Fail takes none of those", () => {
    const owners = through([["a"], null]);
    expect(attachFor(owners, ["a"], "fail", null, NONE).ids).toEqual([]);
    expect(attachFor(owners, ["a"], "fail", SIGN_IN, NONE).ids).toEqual([]);
  });

  it("is never taken for one the run didn't see appear", () => {
    expect(attachFor(new Map(), ["a"], "fail", SIGN_IN, NONE).ids).toEqual([]);
  });

  it("keeps the pane's order", () => {
    const owners = through([["b", "a"], SIGN_IN]);
    expect(attachFor(owners, ["b", "a"], "feedback", SIGN_IN, NONE).ids).toEqual(["b", "a"]);
  });
});

describe("feedback against a failure", () => {
  const owners = through([["a"], SIGN_IN]);
  const held = sentOf({ list: [annotation("x")], files: ["/data/x.png"] }, 4);

  it("numbers a Fail's past the run's highest, as its failures go in one message", () => {
    expect(attachFor(owners, ["a"], "fail", SIGN_IN, { highest: 3, held: [] }).first).toBe(4);
  });

  it("numbers feedback's from 1, as each is a message of its own", () => {
    expect(attachFor(owners, ["a"], "feedback", SIGN_IN, { highest: 3, held: [] }).first).toBe(1);
  });

  it("numbers on past what was held from a call that didn't go", () => {
    expect(attachFor(owners, ["a"], "fail", SIGN_IN, { highest: 3, held }).first).toBe(5);
    expect(attachFor(owners, ["a"], "feedback", SIGN_IN, { highest: 0, held }).first).toBe(5);
  });

  it("takes feedback's left while no scenario was open", () => {
    const none = through([["a"], null]);
    expect(attachFor(none, ["a"], "feedback", null, NONE).ids).toEqual(["a"]);
  });
});

describe("what is taken goes as sent", () => {
  it("numbered on from the first, each with its saved screenshot's path", () => {
    const sent = sentOf({ list: [annotation("a"), annotation("b")], files: ["/data/1.png", null] }, 3);
    expect(sent.map((a) => [a.number, a.comment, a.screenshot])).toEqual([
      [3, "Comment a", "/data/1.png"],
      [4, "Comment b", null],
    ]);
    expect(sent[0]?.page.url).toBe("http://localhost:5173/");
  });
});

describe("a pick captured as the user moves on", () => {
  it("belongs to the scenario open when its capture started", () => {
    const started = ownerNow(null, true, SIGN_IN);
    const appeared = ownerNow(started.capture, false, SIGN_OUT);
    expect(appeared.owner).toBe(SIGN_IN);
    expect(appeared.capture).toBeNull();
  });

  it("belongs to the one open now when nothing is being captured", () => {
    expect(ownerNow(null, false, SIGN_OUT)).toEqual({ owner: SIGN_OUT, capture: null });
  });
});

/** Annotation `h<n>`, numbered `n`, as a call that didn't go holds it. */
const heldAt = (n: number) => sentOf({ list: [annotation(`h${n}`)], files: [null] }, n);

describe("what a call couldn't send", () => {
  it("is held for a Fail with its scenario, and for feedback with feedback whichever is open", () => {
    expect(holdKey("fail", SIGN_IN)).not.toBe(holdKey("fail", SIGN_OUT));
    expect(holdKey("feedback", SIGN_IN)).toBe(holdKey("feedback", SIGN_OUT));
    const holds = new Map([[holdKey("feedback", SIGN_IN), heldAt(1)]]);
    expect(heldCount(holds, "feedback", SIGN_OUT)).toBe(1);
    expect(heldCount(holds, "fail", SIGN_OUT)).toBe(0);
  });

  it("numbers another scenario's Fail past any Fail's held, so no two failures share a number", () => {
    const holds = new Map([
      [holdKey("fail", SIGN_IN), heldAt(2)],
      [holdKey("feedback", SIGN_IN), heldAt(7)],
    ]);
    expect(failHighest(0, holds, 0)).toBe(2);
    expect(failHighest(3, holds, 0)).toBe(3);
  });

  it("numbers past what a Fail sent that the card doesn't show yet", () => {
    expect(failHighest(0, new Map(), 4)).toBe(4);
  });
});
