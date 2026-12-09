/**
 * What the user annotates in a UAT run's preview reaches the Dev Lead (STORY-96): a real repository with FEAT-1 at UAT,
 * the real scanner, card lane, UAT service and annotation store, in a real data folder (uat-world.ts). Only the chat
 * manager is faked: it records what each chat is sent, and what went with it.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { acceptedFeature, failuresMessage, scenariosOf, UAT_MESSAGES, type Scenario } from "@featra/work-format";
import type { SentAnnotation } from "@featra/work-format/annotations";
import { attachmentsDir } from "../src/chat-images.ts";
import { CLAUDE_IMAGES } from "../src/claude-input.ts";
import { createUatAnnotations, UAT_ANNOTATIONS_FILE } from "../src/uat-annotations.ts";
import { local } from "./chat-images-fixture.ts";
import { pngFile } from "./png-file.ts";
import { LEAD, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";

const ONE: Scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };
const TWO: Scenario = { title: "Sign out", steps: ["Sign out"], expected: "Sign-in shows", story: "STORY-1" };

let w: UatWorld;
let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "featra-uat-shots-"));
  w = await uatWorld();
  w.dataDir = dataDir;
  await w.start();
  w.others = LEAD_CHATS;
  await w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [ONE, TWO] }, "chat-1");
  await w.settle();
});

afterEach(async () => {
  await w.dispose();
  await rm(dataDir, { recursive: true, force: true });
});

/** Annotation `n` with a screenshot saved where take `take` saves them. */
async function shot(n: number, take = "take-1"): Promise<SentAnnotation> {
  const folder = join(attachmentsDir(dataDir), take);
  await mkdir(folder, { recursive: true });
  const path = join(folder, `annotation-${n}.png`);
  await writeFile(path, pngFile(40, 30, `shot ${n} of ${take}`));
  return local(n, path);
}
const result = (scenario: number, r: "passed" | "failed", annotations?: SentAnnotation[], stop?: boolean) =>
  w.uat.result({
    dir: w.repo.main,
    id: "FEAT-1",
    scenario,
    title: scenariosOf(w.onBranch())[scenario]!.title,
    result: r,
    note: r === "failed" ? "It broke" : undefined,
    ...(annotations ? { annotations } : {}),
    ...(stop ? { stop } : {}),
  });
const toLead = () => w.attached.filter((m) => m.id === LEAD);

describe("AC3: a Fail's annotations go to the Dev Lead with the failures", () => {
  it("numbers them on the scenario, and sends them with their screenshots once the run is over", async () => {
    const one = await shot(1);
    await result(0, "failed", [one]);
    expect(scenariosOf(w.onBranch())[0]).toMatchObject({ result: "failed", annotations: [1] });
    expect(toLead()).toEqual([]);

    await result(1, "passed");
    await w.settle();
    expect(w.sent.filter((m) => m.id === LEAD).map((m) => m.text)).toEqual([failuresMessage(w.onBranch(), false)]);
    const [sent] = toLead();
    expect(sent?.annotations).toEqual([one]);
    expect(sent?.images.map((i) => [i.path, i.width, i.height])).toEqual([[one.screenshot, 40, 30]]);
  });

  it("sends each failure's own, in number order, when the user stops the run at the second", async () => {
    const [one, two, three] = [await shot(1), await shot(2), await shot(3)];
    await result(0, "failed", [one]);
    await result(1, "failed", [two, three], true);
    await w.settle();
    expect(scenariosOf(w.onBranch()).map((s) => s.annotations)).toEqual([[1], [2, 3]]);
    expect(toLead().map((m) => m.annotations.map((a) => a.number))).toEqual([[1, 2, 3]]);
  });

  it("keeps them in the data folder, so a restart before the run ends still sends them", async () => {
    const one = await shot(1);
    await result(0, "failed", [one]);
    await w.restart();
    await result(1, "passed");
    await w.settle();
    expect(toLead().map((m) => m.annotations)).toEqual([[one]]);
  });

  it("drops a scenario's when it is passed after all", async () => {
    await result(0, "failed", [await shot(1)]);
    await result(0, "passed");
    await result(1, "failed", undefined, true);
    await w.settle();
    expect(scenariosOf(w.onBranch())[0]?.annotations).toBeUndefined();
    expect(toLead()).toEqual([]);
  });

  it("sends the new ones of a scenario failed, passed and failed again, not the first Fail's", async () => {
    await result(0, "failed", [await shot(1)]);
    await result(0, "passed");
    const again = await shot(1, "take-2");
    await result(0, "failed", [again], true);
    await w.settle();
    expect(scenariosOf(w.onBranch())[0]?.annotations).toEqual([1]);
    expect(toLead().map((m) => m.annotations)).toEqual([[again]]);
  });

  it("refuses a Fail whose numbers another failure of the run has, and saves nothing", async () => {
    await result(0, "failed", [await shot(1)]);
    const before = scenariosOf(w.onBranch());
    await expect(result(1, "failed", [await shot(1, "take-2")])).rejects.toThrow(UAT_MESSAGES.annotationsTaken);
    expect(scenariosOf(w.onBranch())).toEqual(before);
  });

  it("takes a scenario's own numbers again, as a Fail sent twice does", async () => {
    const one = await shot(1);
    await result(0, "failed", [one]);
    await result(0, "failed", [one], true);
    await w.settle();
    expect(scenariosOf(w.onBranch())[0]?.annotations).toEqual([1]);
    expect(toLead().map((m) => m.annotations)).toEqual([[one]]);
  });

  it("forgets the feature's once it is accepted", async () => {
    const store = createUatAnnotations({ dataDir, takes: () => CLAUDE_IMAGES });
    await store.keep(w.repo.main, "FEAT-1", 1, "An earlier scenario", [local(1, null)]);
    await store.keep(w.repo.main, "FEAT-2", 1, "Sign in", [local(1, null)]);
    await result(0, "passed");
    await result(1, "passed");
    expect(acceptedFeature(w.onBranch())).toBe(true);
    const kept = JSON.parse(await readFile(join(dataDir, UAT_ANNOTATIONS_FILE), "utf8")) as { feature: string }[];
    expect(kept.map((k) => k.feature)).toEqual(["FEAT-2"]);
  });

  it("sends one whose screenshot is gone as none, rather than holding the failures back", async () => {
    const one = await shot(1);
    await rm(one.screenshot!);
    await result(0, "failed", [one], true);
    await w.settle();
    expect(toLead().map((m) => [m.annotations, m.images])).toEqual([[[{ ...one, screenshot: null }], []]]);
  });

  it("never reads a screenshot outside the attachments folder", async () => {
    const outside = join(dataDir, "secret.png");
    await writeFile(outside, pngFile(10, 10));
    await result(0, "failed", [local(1, outside)], true);
    await w.settle();
    expect(toLead().map((m) => [m.annotations, m.images])).toEqual([[[local(1, null)], []]]);
  });
});

describe("AC3: feedback's annotations go with it", () => {
  it("sends them to the Dev Lead at once, with their screenshots", async () => {
    const one = await shot(1);
    await w.uat.feedback(w.repo.main, "FEAT-1", "The button is hard to find", [one]);
    const [sent] = toLead();
    expect(sent?.annotations).toEqual([one]);
    expect(sent?.images.map((i) => i.path)).toEqual([one.screenshot]);
  });

  it("sends none with feedback given without", async () => {
    await w.uat.feedback(w.repo.main, "FEAT-1", "The button is hard to find");
    expect(w.sent.filter((m) => m.id === LEAD)).toHaveLength(1);
    expect(toLead()).toEqual([]);
  });
});

/** Scenario `title` of run `run`, failed with the annotations numbered `annotations`. */
const failed = (title: string, run: number, annotations: number[]): Scenario => ({
  ...ONE,
  title,
  run,
  result: "failed",
  annotations,
});

describe("the kept annotations", () => {
  it("forgets an earlier run's once a later run keeps its own", async () => {
    const store = createUatAnnotations({ dataDir, takes: () => CLAUDE_IMAGES });
    await store.keep(w.repo.main, "FEAT-1", 1, "Sign in", [local(1, null)]);
    await store.keep(w.repo.main, "FEAT-1", 2, "Sign in", [local(2, null)]);
    const earlier = await store.failures(w.repo.main, "FEAT-1", [failed("Sign in", 1, [1])], LEAD);
    const later = await store.failures(w.repo.main, "FEAT-1", [failed("Sign in", 2, [2])], LEAD);
    expect([earlier.annotations, later.annotations]).toEqual([[], [local(2, null)]]);
  });

  it("are another feature's or project's apart", async () => {
    const store = createUatAnnotations({ dataDir, takes: () => CLAUDE_IMAGES });
    await store.keep(w.repo.main, "FEAT-2", 1, "Sign in", [local(1, null)]);
    await store.keep(join(w.repo.main, "other"), "FEAT-1", 1, "Sign in", [local(1, null)]);
    expect((await store.failures(w.repo.main, "FEAT-1", [failed("Sign in", 1, [1])], LEAD)).annotations).toEqual([]);
  });

  it("are each scenario's own, even where two of a run share a number", async () => {
    const store = createUatAnnotations({ dataDir, takes: () => CLAUDE_IMAGES });
    await store.keep(w.repo.main, "FEAT-1", 1, "Sign in", [local(1, null)]);
    await store.keep(w.repo.main, "FEAT-1", 1, "Sign out", [{ ...local(1, null), comment: "Other" }]);
    const both = [failed("Sign in", 1, [1]), failed("Sign out", 1, [1])];
    const sent = await store.failures(w.repo.main, "FEAT-1", both, LEAD);
    expect(sent.annotations.map((a) => a.comment)).toEqual([local(1, null).comment, "Other"]);
  });

  it("read anything unreadable in the file as none", async () => {
    await writeFile(join(dataDir, UAT_ANNOTATIONS_FILE), JSON.stringify([{ project: 1 }, "x", { annotation: {} }]));
    const store = createUatAnnotations({ dataDir, takes: () => CLAUDE_IMAGES });
    expect((await store.failures(w.repo.main, "FEAT-1", [failed("Sign in", 1, [1])], LEAD)).annotations).toEqual([]);
  });
});
