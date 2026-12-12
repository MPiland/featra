/**
 * STORY-98 (the user's side): under Propose edits, a story or bug waiting in Acceptance lists its hand-in's waiting
 * knowledge changes, each ticked, by file; each can be unticked and reworded in place, and Accept sends that review.
 * The real App over a fake host whose card server builds the card view and reads the review with work-format's own
 * rules (writing the kept changes onto the branch is the server's to prove).
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  changeId,
  KNOWLEDGE_COPY,
  KNOWLEDGE_REVIEW_COPY,
  KNOWLEDGE_REVIEW_MESSAGES,
  nextHandIn,
  withHandIn,
  type KnowledgeChange,
} from "@featra/work-format";
import { PROJECT, renderApp, type HostOptions } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const NOTE: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
const TERM: KnowledgeChange = { kind: "term", term: "Hand-in", definition: "What a session learned." };
const REMOVE: KnowledgeChange = { kind: "remove", file: "decisions.md", entry: "Use polling" };
const waiting = (changes: KnowledgeChange[]) =>
  nextHandIn(
    null,
    "pending",
    changes.map((change) => ({ id: changeId(change), change, markers: [], removed: [] })),
    "Developer chat 1a2b3c4d",
  );

async function openCard(id: string, type: "story" | "bug", changes: KnowledgeChange[], host: HostOptions = {}) {
  const title = type === "bug" ? "Lost focus" : "Spawn five";
  const card = withHandIn(cardOf({ id, type, parent: "FEAT-2", status: "Acceptance", title }), waiting(changes));
  const app = renderApp({
    ...host,
    cards: {
      [PROJECT.dir]: [cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }), card],
    },
  });
  await screen.findByRole("region", { name: "Work list" });
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  await app.user.click(await screen.findByRole("button", { name: title }));
  const pane = await screen.findByRole("complementary", { name: `${id} card` });
  return { app, pane, list: within(pane).getByRole("region", { name: KNOWLEDGE_REVIEW_COPY.heading }) };
}

describe("the Accept view's waiting knowledge changes", () => {
  it("lists each by file, ticked, with Edit where it has wording to reword", async () => {
    const { pane, list } = await openCard("STORY-5", "story", [NOTE, TERM, REMOVE]);
    expect(
      within(list)
        .getAllByRole("heading", { level: 4 })
        .map((h) => h.textContent),
    ).toEqual(["CONTEXT.md", "decisions.md", "NOTES.md"]);
    const boxes = within(list).getAllByRole("checkbox");
    expect(boxes.map((b) => [b.getAttribute("aria-label"), (b as HTMLInputElement).checked])).toEqual([
      ["Keep Hand-in", true],
      ["Keep Use polling", true],
      ["Keep Unit suites", true],
    ]);
    expect(within(list).getByText(KNOWLEDGE_REVIEW_COPY.kept(3, 3))).toBeTruthy();
    expect(within(list).getByRole("button", { name: "Edit Hand-in" })).toBeTruthy();
    expect(within(list).queryByRole("button", { name: "Edit Use polling" })).toBeNull();
    // The written list (STORY-97) is not shown: nothing is written yet.
    expect(within(pane).queryByRole("region", { name: KNOWLEDGE_COPY.heading })).toBeNull();
  });

  it("sends the review with Accept: unticked ones dropped, reworded ones as edited", async () => {
    const { app, pane, list } = await openCard("STORY-5", "story", [NOTE, TERM]);
    await app.user.click(within(list).getByRole("checkbox", { name: "Keep Unit suites" }));
    expect(within(list).getByText(KNOWLEDGE_REVIEW_COPY.kept(1, 2))).toBeTruthy();
    await app.user.click(within(list).getByRole("button", { name: "Edit Hand-in" }));
    const form = within(list).getByRole("group", { name: "Edit Hand-in" });
    const definition = within(form).getByRole("textbox", { name: "Definition" });
    await app.user.clear(definition);
    await app.user.type(definition, "What a session learned and kept.");
    expect(within(within(list).getByRole("list", { name: "CONTEXT.md" })).getByRole("listitem").textContent).toContain(
      "Hand-in — What a session learned and kept.",
    );
    await app.user.click(within(form).getByRole("button", { name: KNOWLEDGE_REVIEW_COPY.done }));

    await app.user.click(within(pane).getByRole("button", { name: "Accept STORY-5" }));
    const review = [
      { id: changeId(NOTE), keep: false },
      { id: changeId(TERM), keep: true, fields: { definition: "What a session learned and kept." } },
    ];
    await waitFor(() => expect(app.calls).toContain(`acceptStory:${PROJECT.dir}:STORY-5:${JSON.stringify(review)}`));
  });

  it("says what is wrong with a rewording as it is typed, and Undo edits puts it back", async () => {
    const { app, list } = await openCard("STORY-5", "story", [NOTE]);
    await app.user.click(within(list).getByRole("button", { name: "Edit Unit suites" }));
    const form = within(list).getByRole("group", { name: "Edit Unit suites" });
    await app.user.clear(within(form).getByRole("textbox", { name: "Note" }));
    expect(within(form).getByRole("alert").textContent).toBe('"note" is required: give it as text.');
    await app.user.click(within(form).getByRole("button", { name: KNOWLEDGE_REVIEW_COPY.reset }));
    expect(within(form).getByRole<HTMLInputElement>("textbox", { name: "Note" }).value).toBe("Run them one at a time.");
    expect(within(form).queryByRole("alert")).toBeNull();
  });

  it("shows the server's refusal next to Accept, and the story stays waiting", async () => {
    const refusal = KNOWLEDGE_REVIEW_MESSAGES.noFit(['"Unit suites": NOTES.md changed.']);
    const { app, pane } = await openCard("STORY-5", "story", [NOTE], {
      review: { acceptStory: async () => ({ ok: false, error: refusal }) },
    });
    await app.user.click(within(pane).getByRole("button", { name: "Accept STORY-5" }));
    expect((await within(pane).findByRole("alert")).textContent).toBe(refusal);
    expect(within(pane).getByRole("button", { name: "Accept STORY-5" })).toBeTruthy();
  });

  it("moves focus into the form on Edit and back to Edit on Done and Undo edits; Edit says it is open", async () => {
    const { app, list } = await openCard("STORY-5", "story", [NOTE]);
    const edit = within(list).getByRole("button", { name: "Edit Unit suites" });
    expect(edit.getAttribute("aria-expanded")).toBe("false");
    expect(edit.hasAttribute("aria-controls")).toBe(false);
    await app.user.click(edit);
    const form = within(list).getByRole("group", { name: "Edit Unit suites" });
    expect(edit.getAttribute("aria-expanded")).toBe("true");
    expect(edit.getAttribute("aria-controls")).toBe(form.id);
    expect(document.activeElement).toBe(within(form).getAllByRole("textbox")[0]);
    const note = within(form).getByRole("textbox", { name: "Note" });
    await app.user.type(note, " Always.");
    await app.user.click(within(form).getByRole("button", { name: KNOWLEDGE_REVIEW_COPY.reset }));
    expect(document.activeElement).toBe(edit);
    await app.user.click(within(form).getByRole("button", { name: KNOWLEDGE_REVIEW_COPY.done }));
    expect(within(list).queryByRole("group", { name: "Edit Unit suites" })).toBeNull();
    expect(document.activeElement).toBe(edit);
    expect(edit.getAttribute("aria-expanded")).toBe("false");
  });

  it("is a bug's too, which takes Accept but no Send back", async () => {
    const { app, pane, list } = await openCard("BUG-3", "bug", [NOTE]);
    await app.user.click(within(list).getByRole("checkbox", { name: "Keep Unit suites" }));
    expect(within(pane).queryByRole("button", { name: "Send back BUG-3" })).toBeNull();
    await app.user.click(within(pane).getByRole("button", { name: "Accept BUG-3" }));
    const review = [{ id: changeId(NOTE), keep: false }];
    await waitFor(() => expect(app.calls).toContain(`acceptStory:${PROJECT.dir}:BUG-3:${JSON.stringify(review)}`));
  });
});
