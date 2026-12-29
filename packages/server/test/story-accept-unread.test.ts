/**
 * BUG-128: accepting a story CI verified, after a restart while GitHub can't be read. CI's pass names its commit on the
 * card, so work CI hasn't seen never keeps Verified; a card from before that names none, and waits until GitHub can be
 * read. The real PRs, poller, acceptance, scanner and card lane on a real repository and bare remote; `gh`, the clock
 * and the chats are stood in for.
 */
import { describe, expect, it } from "vitest";
import { ciVerdict, evidenceState } from "@featra/work-format";
import { GAP_COPY } from "@featra/work-format/evidence-ladder";
import { cardViewIn } from "../src/card-actions.ts";
import { createStoryAcceptance } from "../src/story-acceptance.ts";
import { checkRun } from "./fake-gh.ts";
import { prWorld, STORY_BRANCH } from "./story-prs-world.ts";

const w = prWorld();
const tip = () => w.repo.git(w.tree, "rev-parse", "HEAD").trim();
const PASS = [checkRun("SUCCESS")];
const nextPoll = async () => {
  w.clock.advance(120_000);
  await w.settle();
  await w.settle();
};
const accept = async () => {
  const acceptance = createStoryAcceptance({
    scan: w.watches.scan,
    now: w.clock.now,
    chats: { storySession: () => null, open: async () => {}, send: () => {} },
    pushAgain: (dir, id) => w.prs.pushAgain(dir, id),
    prHead: (dir, id, url) => w.prs.headOf(dir, id, url),
  });
  await acceptance.accept(w.repo.main, "STORY-1");
  await w.settle();
  await w.settle();
};
/** STORY-1 in Acceptance, its PR open and the checks of its commit passed. */
async function passed() {
  await w.start({ yaml: "checksWhere: ci\n" });
  await w.move("In Review");
  await w.gh.change((s) => void (s.prs[0]!.checksAt = { [tip()]: PASS }));
  await nextPoll();
  await w.moveOn("Acceptance");
  expect(evidenceState(await w.read()).verified).toBe(true);
}
/** GitHub can't be read any more, and Featra starts again. */
async function restartUnread() {
  await w.gh.change((s) => void (s.viewFails = "error connecting to api.github.com"));
  await w.restart();
  expect(w.prs.prState(w.repo.main, "STORY-1")?.status).toBeUndefined();
}
const verifiedGap = async () => {
  const state = w.prs.prState(w.repo.main, "STORY-1");
  const view = cardViewIn(await w.watches.scan(w.repo.main), "STORY-1", undefined, state);
  return view?.gaps.find((g) => g.step === "verified")?.text;
};

describe("CI's pass", () => {
  it("names its commit on the card once, which makes no commit and sends nothing", async () => {
    await passed();
    const [at, card] = [tip(), await w.read()];
    const evidence = card.history.flatMap((e) => (e.field === "evidence" ? [e.to] : []));
    expect(evidence).toEqual([`checked:${at}`, `ci:${at}`, "verified"]);
    const views = (await w.callsOf("pr view")).length;
    await nextPoll();
    await nextPoll();
    expect(await w.read()).toEqual(card);
    expect(tip()).toBe(at);
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(at);
    // One read each time: the head is looked at again only before a pass is recorded.
    expect((await w.callsOf("pr view")).length).toBe(views + 2);
  });

  it("isn't recorded when the PR's head moved while its checks were read", async () => {
    await w.start({ yaml: "checksWhere: ci\n" });
    await w.move("In Review");
    const before = tip();
    // Someone else's commit on GitHub, whose checks passed; the story's own never did.
    const theirs = w.repo.git(w.tree, "commit-tree", `${before}^{tree}`, "-p", before, "-m", "Theirs").trim();
    w.repo.git(w.tree, "push", "-q", w.remote, `${theirs}:refs/heads/theirs`);
    await w.gh.change((s) => {
      Object.assign(s.prs[0]!, { checksAt: { [theirs]: PASS }, required: ["ci"] });
      s.atChecks = { branch: STORY_BRANCH, to: theirs };
    });
    await nextPoll();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(theirs);
    expect(evidenceState(await w.read())).toMatchObject({ verified: false, checkedHead: null });
  });
});

describe("accepted after a restart while GitHub can't be read", () => {
  it("isn't Done with a commit CI hasn't seen: Verified goes, and comes back once CI passed it", async () => {
    await passed();
    w.repo.commit(w.tree, "After CI's pass");
    await restartUnread();
    await accept();
    expect(evidenceState(await w.read())).toMatchObject({ accepted: true, verified: false });
    expect((await w.read()).status).toBe("Acceptance");
    expect(await verifiedGap()).toBe(GAP_COPY.prUnread);
    await w.gh.change((s) => {
      delete s.viewFails;
      s.prs[0]!.checksAt![tip()] = PASS;
    });
    // The first read sends the commit, the next one finds its checks.
    await nextPoll();
    await nextPoll();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(tip());
    expect(evidenceState(await w.read())).toMatchObject({ accepted: true, verified: true, checkedHead: tip() });
    expect((await w.read()).status).toBe("Done");
  });

  it("is Done at once when CI passed the commit it is at", async () => {
    await passed();
    await restartUnread();
    await accept();
    expect(evidenceState(await w.read())).toMatchObject({ accepted: true, verified: true });
    expect((await w.read()).status).toBe("Done");
  });

  it("waits when its card doesn't say which commit CI passed, and is Done by itself once that is read", async () => {
    await passed();
    const card = await w.read();
    // As an older Featra left it.
    const history = card.history.filter((e) => !/^(checked|ci):/.test(e.to ?? ""));
    await w.repo.write(w.tree, { ...card, history });
    await restartUnread();
    await accept();
    expect(evidenceState(await w.read())).toMatchObject({ accepted: true, verified: false });
    expect((await w.read()).status).toBe("Acceptance");
    expect(await verifiedGap()).toBe(GAP_COPY.prUnread);
    await nextPoll();
    expect((await w.read()).status).toBe("Acceptance");
    await w.gh.change((s) => void delete s.viewFails);
    await nextPoll();
    expect(evidenceState(await w.read())).toMatchObject({ accepted: true, verified: true, checkedHead: tip() });
    expect(ciVerdict(await w.read())).toBe(true);
    expect((await w.read()).status).toBe("Done");
  });
});
