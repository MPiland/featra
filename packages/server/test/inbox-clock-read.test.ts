/**
 * BUG-53: a request that comes due between two reads of the clock. Node runs a timer once its loop's clock has passed
 * the wait, and that clock is read at the start of each loop turn, so a timer can run a millisecond or more before the
 * request has waited by the server's clock (`Date.now`), more often on Windows. If the clock moved on while the Inbox
 * looked, the request was neither sent nor timed, and the Inbox never showed it. Only the clock and timers are fake.
 */
import { describe, expect, it } from "vitest";
import type { Inbox, InboxRequest } from "@featra/work-format";
import { createInbox, type ChatFacts } from "../src/inbox.ts";
import { manualClock, START } from "./manual-clock.ts";

const WAIT = 3000;
const A: ChatFacts = { dir: "/a", chatName: "in a" };
const approval = (id: string): InboxRequest => ({ type: "approval", id, name: "Bash", input: {}, forChat: true });

function hub() {
  const clock = manualClock();
  const inbox = createInbox({
    now: () => clock.now().getTime(),
    timers: clock.timers,
    chat: (id) => (id === "c" ? A : null),
    same: (a, b) => a === b,
    log: () => {},
  });
  return { clock, inbox };
}

const shown = (pushes: Inbox[]) => pushes.at(-1)?.items.map((i) => i.request.id) ?? [];

describe("a request that comes due while the Inbox reads the clock", () => {
  it("reaches the watcher when its timer runs a millisecond early and the clock moves on as it looks", () => {
    const { clock, inbox } = hub();
    const pushes: Inbox[] = [];
    inbox.watch(null, WAIT, (next) => pushes.push(next));
    inbox.opened("c", approval("t1"));
    expect(clock.runNext(1)).toBe(true);
    // Whatever the clock did, the request is either sent now or timed to be.
    while (shown(pushes).length === 0 && clock.runNext()) {
      // Each timer the Inbox set runs at its moment.
    }
    expect(shown(pushes)).toEqual(["t1"]);
  });

  it("reaches a watcher that starts just as the request comes due", () => {
    const { clock, inbox } = hub();
    inbox.opened("c", approval("t1"));
    clock.set(START + WAIT - 1);
    const pushes: Inbox[] = [];
    let first: Inbox | undefined;
    clock.whileStepping(() => {
      first = inbox.watch(null, WAIT, (next) => pushes.push(next)).inbox;
    });
    while (clock.runNext()) {
      // Each timer the Inbox set runs at its moment.
    }
    expect([...(first?.items ?? []), ...pushes.flatMap((p) => p.items)].map((i) => i.request.id)).toContain("t1");
  });
});
