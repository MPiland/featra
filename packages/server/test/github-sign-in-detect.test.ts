/**
 * BUG-92: whether GitHub is usable has three answers. gh not installed and gh signed out are told from a gh that gave
 * no clear answer, which is logged once per change and asked again soon. The real detection and settings; only `gh` is
 * a stand-in, and the clock is moved by hand.
 */
import { describe, expect, it } from "vitest";
import { detectGithub, detectGithubUse } from "../src/github-detect.ts";
import { FAKE_GH_TIMEOUT_MS, type FakeGhState } from "./fake-gh.ts";
import { prWorld } from "./story-prs-world.ts";
import { comeBack, goWrong, OFFLINE } from "./sign-in-trouble.ts";

const w = prWorld();
const use = () => w.settings.githubUse(w.repo.main);
const UNKNOWN = { usable: false, unknown: true, missing: "Couldn't check GitHub. Open this page again to retry." };
const NO_GH = {
  usable: false,
  missing: "Local mode: the GitHub CLI (gh) isn't installed, so Featra opens no PRs.",
};
const SIGNED_OUT = {
  usable: false,
  missing: "Local mode: gh isn't signed in to GitHub, so Featra opens no PRs. Run gh auth login.",
};

/** The project with GitHub as `github` says from the start. */
const startWith = (github: Partial<FakeGhState>) => w.start({ gh: github });

describe("whether GitHub is usable (BUG-92)", () => {
  it("is signed out only when gh says so, in either wording it has", async () => {
    await startWith({ signedIn: false });
    expect(await use()).toEqual(SIGNED_OUT);
    await w.gh.change((s) => void (s.authFails = "You are not logged into any accounts on github.com"));
    w.clock.advance(61_000);
    expect(await use()).toEqual(SIGNED_OUT);
    expect(w.detection.logs).toEqual([]);
  });

  it("can't tell when gh auth status fails for another reason, and logs it without what gh printed", async () => {
    await startWith({ authFails: OFFLINE });
    expect(await use()).toEqual(UNKNOWN);
    expect(w.detection.logs).toEqual(["gh auth status exited 1"]);
  });

  it("asks gh nothing once Featra is closing, and can't tell then (BUG-137)", async () => {
    await startWith({ visibility: "PUBLIC" });
    const before = (await w.gh.calls()).length;
    const ghTimeoutMs = FAKE_GH_TIMEOUT_MS;
    const deps = { ghCommand: w.gh.command, ghTimeoutMs, ended: () => true };
    expect(await detectGithubUse(w.repo.main, { ...deps, ghTimeoutMs })).toEqual(UNKNOWN);
    expect(await detectGithub(w.repo.main, { ...deps, ghTimeoutMs })).toMatchObject({
      remote: true,
      public: null,
    });
    expect((await w.gh.calls()).slice(before)).toEqual([]);
  });

  it("goes by the account gh uses, not by another stored one that GitHub refuses", async () => {
    await startWith({ staleAccount: true, visibility: "PRIVATE" });
    expect(await use()).toEqual({ usable: true, missing: null });
    expect(w.detection.logs).toEqual([]);
  });

  it("asks an older gh, which has no --active, without it, and logs nothing of that", async () => {
    await startWith({ noActiveFlag: true, visibility: "PRIVATE" });
    expect(await use()).toEqual({ usable: true, missing: null });
    await w.gh.change((s) => void (s.signedIn = false));
    w.clock.advance(61_000);
    expect(await use()).toEqual(SIGNED_OUT);
    expect(w.detection.logs).toEqual([]);
    // Signed in to an Enterprise host only, it can't tell: a merge then says to sign in if that goes on.
    await w.gh.change((s) => void (s.authFails = 'Hostname "github.com" not found among authenticated GitHub hosts'));
    w.clock.advance(61_000);
    expect(await use()).toEqual(UNKNOWN);
    expect(w.detection.logs).toEqual(["gh auth status exited 1"]);
  });

  it("asks again without --active only when gh rejects that flag, not for another failure", async () => {
    await startWith({ authFails: OFFLINE });
    expect(await use()).toEqual(UNKNOWN);
    const asked = (await w.callsOf("auth status")).map((args) => args.includes("--active"));
    expect(new Set(asked)).toEqual(new Set([true]));
  });

  it("sees a sign-in within seconds of saying there was none", async () => {
    await startWith({ signedIn: false });
    expect(await use()).toEqual(SIGNED_OUT);
    await comeBack(w.gh, w.detection);
    w.clock.advance(5_000);
    expect(await use()).toEqual({ usable: true, missing: null });
  });

  it("sees a GitHub remote within seconds of finding none", async () => {
    await w.start({ remote: false });
    expect(await w.settings.github(w.repo.main)).toMatchObject({ remote: false });
    w.repo.git(w.repo.main, "remote", "add", "origin", w.remote);
    w.clock.advance(5_000);
    expect(await w.settings.github(w.repo.main)).toMatchObject({ remote: true });
  });

  it("can't tell when gh doesn't answer in time, and logs it", async () => {
    await startWith({ visibility: "PRIVATE" });
    await goWrong("hanging", w.gh, w.detection);
    w.clock.advance(61_000);
    expect(await use()).toEqual(UNKNOWN);
    // On a busy PC `gh --version` itself may be the call that runs out of time.
    expect(w.detection.logs).toEqual([expect.stringMatching(/^gh (auth status|--version) timed out after 500 ms$/)]);
  });

  it("can't tell when a gh that is there gives no version, by hanging or failing", async () => {
    await startWith({ versionFails: "The system cannot execute the specified program." });
    expect(await use()).toEqual(UNKNOWN);
    expect(w.detection.logs).toEqual(["gh --version exited 1"]);
    await w.gh.change((s) => {
      delete s.versionFails;
      s.versionDelayMs = 3000;
    });
    w.detection.ghTimeoutMs = 500;
    w.clock.advance(61_000);
    expect(await use()).toEqual(UNKNOWN);
    expect(w.detection.logs.at(-1)).toBe("gh --version timed out after 500 ms");
  });

  it("isn't installed when no such program is there, by name or by path, and logs nothing", async () => {
    await w.start({ noGh: true });
    expect(await use()).toEqual(NO_GH);
    w.detection.ghCommand = `${w.gh.command}-gone`;
    w.clock.advance(61_000);
    expect(await use()).toEqual(NO_GH);
    expect(w.detection.logs).toEqual([]);
  });

  it("can't tell when git can't say what the remotes are", async () => {
    await w.start();
    const found = await detectGithubUse(w.repo.main, {
      ghCommand: w.gh.command,
      ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
      gitCommand: "git-that-is-not-installed",
    });
    expect(found).toEqual(UNKNOWN);
  });

  it("needs no gh to say a project has no GitHub remote", async () => {
    await w.start({ remote: false, noGh: true });
    expect((await use()).missing).toBe("Local mode: no GitHub remote, so Featra opens no PRs.");
    expect(await w.gh.calls()).toEqual([]);
  });

  it("asks again soon after it couldn't tell, says so once, and that it answered again", async () => {
    await startWith({ authFails: OFFLINE });
    for (let i = 0; i < 3; i++) {
      expect(await use()).toEqual(UNKNOWN);
      w.clock.advance(15_000);
    }
    expect(w.detection.logs).toEqual(["gh auth status exited 1"]);
    await comeBack(w.gh, w.detection);
    expect(await use()).toEqual({ usable: true, missing: null });
    expect(w.detection.logs).toEqual(["gh auth status exited 1", "gh auth status answered again"]);
    // A clear answer is kept for a minute, as before.
    await goWrong("erroring", w.gh, w.detection);
    w.clock.advance(15_000);
    expect(await use()).toEqual({ usable: true, missing: null });
  });
});
