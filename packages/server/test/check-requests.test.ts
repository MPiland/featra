/**
 * A card's check runs, one at a time (check-requests.ts): a Run checks that arrives while another run of the card is in
 * flight waits behind it, and still hears why its own run was refused. Seen on CI as bug-checks-done-later.test.ts's
 * flake: the evidence commit started a read, and Run checks on the Done bug then answered as if it ran. The queueing
 * is the real module; each run is a stand-in that refuses only an asked run, as a Done bug's does, and the scan is a
 * stub.
 */
import { describe, expect, it } from "vitest";
import { createCheckRequests } from "../src/check-requests.ts";
import { gate } from "./gate.ts";

const DIR = "project";
const ID = "BUG-1";
const DONE = "That bug is done, so its checks don't run again.";

/** Requests whose every run waits for the test to let it go, and is refused when asked. */
function held() {
  const requests = createCheckRequests(
    async () => null,
    () => {},
    "Checks",
  );
  const gates: (() => void)[] = [];
  const runs: boolean[] = [];
  requests.runs(async (_dir, _id, { asked }) => {
    runs.push(asked);
    await new Promise<void>((go) => gates.push(go));
    return asked ? DONE : null;
  });
  /** Lets the run waiting go, once it started. */
  const release = async () => {
    while (gates.length === 0) await new Promise((r) => setTimeout(r, 1));
    gates.shift()?.();
  };
  return { requests, runs, release };
}

describe("a Run checks that arrives while a run of the card is in flight", () => {
  it("hears why its own run was refused, not the run it waited behind", async () => {
    const { requests, runs, release } = held();
    const background = requests.request(DIR, ID);
    const asked = requests.request(DIR, ID, true);
    await release();
    await release();
    expect(await asked).toBe(DONE);
    expect(await background).toBeNull();
    expect(runs).toEqual([false, true]);
  });

  it("keeps its refusal when a run that wasn't asked for queued behind it", async () => {
    const { requests, runs, release } = held();
    const asked = requests.request(DIR, ID, true);
    const background = requests.request(DIR, ID);
    await release();
    await release();
    expect(await asked).toBe(DONE);
    expect(await background).toBeNull();
    expect(runs).toEqual([true, false]);
  });
});

describe("a burst of requests while a run of the card is in flight (BUG-78 review)", () => {
  it("runs the card's checks once more between them, not once each", async () => {
    const requests = createCheckRequests(
      async () => null,
      () => {},
      "Checks",
    );
    const started = gate();
    const hold = gate();
    let calls = 0;
    requests.runs(async () => {
      calls += 1;
      if (calls === 1) {
        started.open();
        await hold.passed;
      }
      return null;
    });
    const first = requests.request(DIR, ID);
    await started.passed;
    const burst = [requests.request(DIR, ID), requests.request(DIR, ID), requests.request(DIR, ID)];
    hold.open();
    await Promise.all([first, ...burst]);
    expect(calls).toBe(2);
  });
});
