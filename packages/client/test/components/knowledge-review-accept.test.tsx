/**
 * STORY-98 review fixes, the user's side: where Accept goes while knowledge changes wait for review, a bug accepted on
 * its feature's branch with no checkout, and Send back on an accepted story whose checks then failed. The real App over
 * a fake host whose card server builds the Work list and card view with work-format's own rules.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  acceptedWithKnowledge,
  changeId,
  DEFAULT_CONFIG,
  nextHandIn,
  recordEvidence,
  setStatus,
  withHandIn,
  type Card,
  type KnowledgeChange,
} from "@featra/work-format";
import { PROJECT, renderApp, type HostOptions } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const NOTE: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
const AT = "2026-11-12T10:00:00Z";
const waiting = (card: Card) =>
  withHandIn(
    card,
    nextHandIn(null, "pending", [{ id: changeId(NOTE), change: NOTE, markers: [], removed: [] }], "Developer chat 1"),
  );
const FEATURE = cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" });

async function workList(card: Card, host: HostOptions = {}) {
  const app = renderApp({ ...host, cards: { [PROJECT.dir]: [FEATURE, card] } });
  await screen.findByRole("region", { name: "Work list" });
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  return app;
}
const rowOf = (title: string) => screen.getByRole("row", { name: new RegExp(title) });

describe("Accept while knowledge changes wait for review", () => {
  it("on the Work row opens the card pane, to review them, and accepts nothing", async () => {
    const story = waiting(
      cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "Acceptance", title: "Spawn five" }),
    );
    const app = await workList(story);
    await app.user.click(await within(rowOf("Spawn five")).findByRole("button", { name: "Accept STORY-5" }));
    const pane = await screen.findByRole("complementary", { name: "STORY-5 card" });
    expect(within(pane).getByRole("checkbox", { name: "Keep Unit suites" })).toBeTruthy();
    expect(app.calls.some((c) => c.startsWith("acceptStory:"))).toBe(false);
  });

  it("at the end of its chat opens the card pane, to review them, and accepts nothing", async () => {
    const app = await workList(
      cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "New", title: "Spawn five" }),
    );
    await app.user.click(await screen.findByRole("button", { name: "Start STORY-5" }));
    await within(rowOf("Spawn five")).findByRole("button", { name: "Open the session of STORY-5" });
    app.chats.emit("story-chat-1", { type: "user", text: "Do STORY-5." }, { type: "started", model: "opus" });
    app.chats.emit(
      "story-chat-1",
      { type: "text", block: "m1:0", delta: "Done." },
      { type: "turn-end", outcome: "done" },
    );
    const card = app.cardsIn(PROJECT.dir).find((c) => c.id === "STORY-5") as Card;
    app.pushCard(PROJECT.dir, waiting(setStatus(card, "Acceptance", "session:story-chat-1", AT)));
    await app.user.click(within(rowOf("Spawn five")).getByRole("button", { name: "Open the session of STORY-5" }));
    const session = await screen.findByRole("region", { name: "Developer" });
    await app.user.click(await within(session).findByRole("button", { name: "Accept STORY-5" }));
    const pane = await screen.findByRole("complementary", { name: "STORY-5 card" });
    expect(within(pane).getByRole("checkbox", { name: "Keep Unit suites" })).toBeTruthy();
    expect(app.calls.some((c) => c.startsWith("acceptStory:"))).toBe(false);
  });

  it("on the Work row accepts at once when none wait", async () => {
    const story = cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "Acceptance", title: "Spawn five" });
    const app = await workList(story);
    await app.user.click(await within(rowOf("Spawn five")).findByRole("button", { name: "Accept STORY-5" }));
    await waitFor(() => expect(app.calls).toContain(`acceptStory:${PROJECT.dir}:STORY-5`));
  });
});

describe("a bug on its feature's branch, which no checkout has", () => {
  it("offers Accept, with its review, in its read-only card and on its row", async () => {
    const bug = waiting(
      cardOf({ id: "BUG-3", type: "bug", parent: "FEAT-2", status: "Acceptance", title: "Lost focus" }),
    );
    const app = await workList(bug, { away: ["BUG-3"] });
    await app.user.click(await within(rowOf("Lost focus")).findByRole("button", { name: "Accept BUG-3" }));
    const pane = await screen.findByRole("complementary", { name: "BUG-3 card" });
    expect(within(pane).getByText("Switch the project to feature/FEAT-2 to edit it.")).toBeTruthy();
    await app.user.click(within(pane).getByRole("button", { name: "Accept BUG-3" }));
    const review = [{ id: changeId(NOTE), keep: true }];
    await waitFor(() => expect(app.calls).toContain(`acceptStory:${PROJECT.dir}:BUG-3:${JSON.stringify(review)}`));
  });
});

const verified = (story: Card) => recordEvidence(story, "verified", "system", AT);
const accepted = (story: Card, lost: boolean) =>
  acceptedWithKnowledge(story, DEFAULT_CONFIG, null, lost ? "moved" : "no", AT);
const story = () =>
  cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "Acceptance", title: "Spawn five" });

describe("an accepted story whose Verified was lost", () => {
  it("can be sent back from its card, which clears the Accept", async () => {
    const app = await workList(accepted(verified(story()), true));
    await app.user.click(within(rowOf("Spawn five")).getByRole("button", { name: "Spawn five" }));
    const pane = await screen.findByRole("complementary", { name: "STORY-5 card" });
    expect(within(pane).queryByRole("button", { name: "Accept STORY-5" })).toBeNull();
    await app.user.click(within(pane).getByRole("button", { name: "Send back STORY-5" }));
    await app.user.type(within(pane).getByRole("textbox", { name: "Reason" }), "Its checks fail.");
    await app.user.click(within(pane).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(app.calls).toContain(`sendBackStory:${PROJECT.dir}:STORY-5:Its checks fail.:false`));
    const saved = app.cardsIn(PROJECT.dir).find((c) => c.id === "STORY-5") as Card;
    expect(saved.status).toBe("In Progress");
  });

  it("is not offered Send back while still Verified", async () => {
    const app = await workList(accepted(verified(setStatus(story(), "Acceptance", "user", AT)), false));
    await app.user.click(within(rowOf("Spawn five")).getByRole("button", { name: "Spawn five" }));
    const pane = await screen.findByRole("complementary", { name: "STORY-5 card" });
    expect(within(pane).queryByRole("button", { name: "Send back STORY-5" })).toBeNull();
  });
});
