/**
 * STORY-58 (the user's side): Abandon in a story's card pane. The real App over a fake host whose card server applies
 * work-format's abandon rules to the cards; the session, the PR and git are proved by the server's tests.
 */
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ABANDON_COPY, ABANDON_MESSAGES, abandonedStory, CANCELLED, type AbandonWarning } from "@featra/work-format";
import { PROJECT, findWorkList, renderApp, findCard } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";
import { variantOf } from "./action-groups.ts";
import { EVIDENCE_COPY } from "../../src/card-evidence.ts";
import { CARD_COPY, type CardBridge } from "../../src/card-pane.ts";

afterEach(cleanup);

type Host = Parameters<typeof renderApp>[0];
type App = ReturnType<typeof renderApp>;
type AbandonStory = CardBridge["abandonStory"];

const cards = (status = "In Progress") => ({
  [PROJECT.dir]: [
    cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }),
    cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status, title: "Spawn five", acs: [0, 1] }),
  ],
});

const FOLDER_LEFT =
  "The story's folder /wt/story-5 is in use, so it's still there. Close what's using it, then delete it.";

const RISKY: AbandonWarning = {
  files: ["notes.txt"],
  nested: [".claude/side (1 file)"],
  unpushed: ["abc1234 Add a"],
  pr: "https://github.com/o/r/pull/12",
  prLeft: null,
  branch: "featra/story-5-x",
  remotes: ["origin"],
  token: "t1",
};

const story = (app: App) => app.cardsIn(PROJECT.dir).find((c) => c.id === "STORY-5");
// STORY-79 AC4 moved Abandon into the card's More menu, as a danger item; focus comes back to More.
const moreButton = (pane: HTMLElement) => within(pane).queryByRole("button", { name: EVIDENCE_COPY.moreOf("STORY-5") });
async function abandonItem(app: App, pane: HTMLElement) {
  await app.user.click(moreButton(pane)!);
  return within(pane).findByRole("menuitem", { name: EVIDENCE_COPY.abandon });
}

async function openPane(host: Host = {}, status?: string) {
  const app = renderApp({ cards: cards(status), ...host });
  await findWorkList();
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  await app.user.click(screen.getByRole("button", { name: "Spawn five" }));
  return { app, pane: await findCard("STORY-5 card") };
}

async function ask(host: Host = {}) {
  const opened = await openPane(host);
  await opened.app.user.click(await abandonItem(opened.app, opened.pane));
  const dialog = await screen.findByRole("alertdialog", { name: ABANDON_COPY.abandon });
  return { ...opened, dialog };
}

/** Abandon kept as Cancelled, answered only once the card has gone from the pane and, when `back`, come back. */
async function goneMeanwhile(answer: Awaited<ReturnType<AbandonStory>>, back: boolean) {
  const card = cards()[PROJECT.dir]!.find((c) => c.id === "STORY-5")!;
  let settle: ((a: typeof answer) => void) | undefined;
  const abandonStory: AbandonStory = () => new Promise((done) => (settle = done));
  const { app, dialog, pane } = await ask({ review: { abandonStory } });
  await app.user.click(within(dialog).getByRole("button", { name: ABANDON_COPY.keep }));
  app.pushGone(PROJECT.dir, "STORY-5");
  expect(within(pane).getByText(CARD_COPY.gone)).toBeTruthy();
  if (back) app.pushCard(PROJECT.dir, abandonedStory(card, "user", "2026-11-12T11:00:00Z"));
  await act(async () => settle?.(answer));
  return pane;
}

describe("STORY-78 AC2: Abandon and Discard card are danger", () => {
  it("Abandon and Discard card are danger, behind the same question as before", async () => {
    const { app, pane } = await openPane();
    const item = await abandonItem(app, pane);
    expect(variantOf(item)).toBe("danger");
    await app.user.click(item);
    const dialog = await screen.findByRole("alertdialog", { name: ABANDON_COPY.abandon });
    expect(variantOf(within(dialog).getByRole("button", { name: ABANDON_COPY.discard }))).toBe("danger");
    expect(variantOf(within(dialog).getByRole("button", { name: ABANDON_COPY.cancel }))).toBe("secondary");
  });
});

describe("the warning (AC1)", () => {
  it("names what would be lost and asks to confirm, focus on Cancel", async () => {
    const { app, dialog } = await ask({ review: { abandonCheck: async () => ({ ok: true, warning: RISKY }) } });
    expect(app.calls).toContain(`abandonCheck:${PROJECT.dir}:STORY-5`);
    expect(within(dialog).getByText(ABANDON_COPY.ask("STORY-5"))).toBeTruthy();
    expect(within(dialog).getByText(ABANDON_COPY.loses)).toBeTruthy();
    const risks = within(dialog)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(risks).toEqual([
      "1 file with changes not committed: notes.txt",
      "Work in its folder that may not be saved anywhere else: .claude/side (1 file)",
      "1 commit only on this branch: abc1234 Add a",
      "PR #12 closes",
    ]);
    expect(within(dialog).getByText(ABANDON_COPY.removes("featra/story-5-x", ["origin"]))).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: ABANDON_COPY.cancel }));
  });

  it("links a PR that Featra can't close, and says it may stay open (BUG-97)", async () => {
    const url = "https://github.com/o/r/pull/12";
    const warning = { ...RISKY, files: [], nested: [], unpushed: [], pr: null, prLeft: url };
    const { app, dialog } = await ask({ review: { abandonCheck: async () => ({ ok: true, warning }) } });
    const [line, ...others] = within(dialog).getAllByRole("listitem");
    expect(others).toEqual([]);
    expect(line?.textContent).toBe("PR #12 may stay open on GitHub, as Featra can't close it now.");
    await app.user.click(within(line!).getByRole("link", { name: "#12" }));
    expect(app.calls).toContain(`openExternal:${url}`);
  });

  it("is a plain question when nothing would be lost; Escape closes it, focus back on More", async () => {
    const { app, pane, dialog } = await ask();
    expect(within(dialog).queryByText(ABANDON_COPY.loses)).toBeNull();
    await app.user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(moreButton(pane)));
    expect(app.calls.some((c) => c.startsWith("abandonStory"))).toBe(false);
  });

  it("isn't offered on a done story", async () => {
    const { app, pane } = await openPane({}, "Done");
    const more = moreButton(pane);
    if (more) await app.user.click(more);
    expect(within(pane).queryByRole("menuitem", { name: EVIDENCE_COPY.abandon })).toBeNull();
  });
});

describe("the choice (AC2)", () => {
  it("keeps the card as Cancelled with the warning's token, and says what stayed", async () => {
    const { app, dialog } = await ask({ review: { abandonCheck: async () => ({ ok: true, warning: RISKY }) } });
    await app.user.click(within(dialog).getByRole("button", { name: ABANDON_COPY.keep }));
    await waitFor(() => expect(app.calls).toContain(`abandonStory:${PROJECT.dir}:STORY-5:true:t1`));
    await waitFor(() => expect(story(app)?.status).toBe(CANCELLED));
    expect(story(app)?.history.at(-1)).toMatchObject({ to: CANCELLED, by: "user" });
  });

  it("discards the card and closes its pane", async () => {
    const { app, dialog } = await ask();
    await app.user.click(within(dialog).getByRole("button", { name: ABANDON_COPY.discard }));
    await waitFor(() => expect(story(app)).toBeUndefined());
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "STORY-5 card" })).toBeNull());
  });

  it("keeps the pane open to say what a discarded card left, until it is closed (BUG-90)", async () => {
    const note = FOLDER_LEFT;
    const { app, dialog } = await ask({ review: { abandonRemains: [note] } });
    await app.user.click(within(dialog).getByRole("button", { name: ABANDON_COPY.discard }));
    await waitFor(() => expect(story(app)).toBeUndefined());
    const pane = await findCard("STORY-5 card");
    expect((await within(pane).findByRole("status")).textContent).toBe(note);
    expect(within(pane).getByText(CARD_COPY.gone)).toBeTruthy();
    expect(document.activeElement).toBe(pane);
    await app.user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "STORY-5 card" })).toBeNull());
  });

  it("announces what a discarded card left, in a region that was there before it (BUG-90)", async () => {
    const { app, dialog, pane } = await ask({ review: { abandonRemains: [FOLDER_LEFT] } });
    const regions = [...pane.querySelectorAll('[aria-live="polite"]')];
    await app.user.click(within(dialog).getByRole("button", { name: ABANDON_COPY.discard }));
    expect(regions).toContain(await within(pane).findByText(FOLDER_LEFT));
  });

  it("leaves focus where the user put it while the card was discarded (BUG-90)", async () => {
    let answer: ((remains: string[]) => void) | undefined;
    const abandonRemains = new Promise<string[]>((done) => (answer = done));
    const { app, dialog, pane } = await ask({ review: { abandonRemains } });
    await app.user.click(within(dialog).getByRole("button", { name: ABANDON_COPY.discard }));
    // The card goes first, and the question with it; the folder is tried for a while longer.
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const elsewhere = screen.getByRole("button", { name: "Delegation" });
    elsewhere.focus();
    answer?.([FOLDER_LEFT]);
    await within(pane).findByText(FOLDER_LEFT);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("puts focus on the pane when the answer comes before the card goes (BUG-90)", async () => {
    const abandonStory = async () => ({ ok: true as const, remains: [FOLDER_LEFT] });
    const { app, dialog, pane } = await ask({ review: { abandonStory } });
    await app.user.click(within(dialog).getByRole("button", { name: ABANDON_COPY.discard }));
    await within(pane).findByText(FOLDER_LEFT);
    expect(document.activeElement).toBe(pane);
  });

  it("shows what couldn't be removed after keeping it", async () => {
    const note = "The remote branch featra/story-5-x has commits that aren't here, so it's still there.";
    const { dialog, pane, app } = await ask({ review: { abandonStory: async () => ({ ok: true, remains: [note] }) } });
    await app.user.click(within(dialog).getByRole("button", { name: ABANDON_COPY.keep }));
    expect((await within(pane).findByRole("status")).textContent).toBe(note);
  });

  it("shows what stayed when the card went from the pane for a moment meanwhile (BUG-112)", async () => {
    const pane = await goneMeanwhile({ ok: true, remains: [FOLDER_LEFT] }, true);
    expect(within(pane).getByRole("status").textContent).toBe(FOLDER_LEFT);
  });

  it("shows a refusal when the card went from the pane for a moment meanwhile (BUG-112)", async () => {
    const why = ABANDON_MESSAGES.changed("STORY-5");
    const pane = await goneMeanwhile({ ok: false, error: why }, true);
    expect(within(pane).getByRole("alert").textContent).toBe(why);
  });

  it("offers nothing on a card that is gone for good (BUG-112)", async () => {
    const pane = await goneMeanwhile({ ok: true, remains: [] }, false);
    expect(within(pane).getByText(CARD_COPY.gone)).toBeTruthy();
    expect(moreButton(pane)).toBeNull();
    expect(within(pane).queryByRole("alertdialog")).toBeNull();
  });

  it("says why it was refused, and puts focus back on More", async () => {
    const why = ABANDON_MESSAGES.changed("STORY-5");
    const { app, pane, dialog } = await ask({ review: { abandonStory: async () => ({ ok: false, error: why }) } });
    await app.user.click(within(dialog).getByRole("button", { name: ABANDON_COPY.discard }));
    expect((await within(pane).findByRole("alert")).textContent).toBe(why);
    await waitFor(() => expect(document.activeElement).toBe(moreButton(pane)));
    expect(story(app)?.status).toBe("In Progress");
  });
});
