/**
 * BUG-138: a feature's work that later work on main moved, indented or wrote anew is still there, so nothing says that
 * main took it out; its removal still does, also beside such work. Main got the feature by hand. The real scanner, look,
 * judge and record over real git.
 */
import { describe, expect, it } from "vitest";
import type { Files } from "./fast-commit.ts";
import { NO_WORK, revertsRepo, WORK } from "./reverts-repo.ts";

const r = revertsRepo();
const UNSURE = { seems: true, unsure: true };
const onMain = (files: Files) => r.commit({ branch: "main", files, message: "Next" });
const app = (...own: string[]): Files => ({ "app.ts": ["function run() {", ...own, "}", ""].join("\n") });
const log = (...added: string[]): Files => ({ "log.md": [...added, "old", ""].join("\n") });

describe.each(["rebased", "fast-forwarded"])("a feature that was %s by hand", (how) => {
  function begun(before: Files, work: Files) {
    onMain(before);
    r.started(work);
    r.broughtToMain(how);
  }

  it.each<[string, Files]>([
    ["indented", app("  if (ready) {", "    signIn();", "    openHome();", "  }")],
    ["wrote anew", app("  await enter(user);", "  show(home);")],
  ])("is kept once later work %s all the lines it added", async (_, later) => {
    begun(app(), app("  signIn();", "  openHome();"));
    onMain(later);
    expect(await r.of()).toBeNull();
    onMain({ "own.txt": "own\n" });
    r.restart();
    expect(await r.of()).toBeNull();
  });

  it("is kept when its files were moved to another folder", async () => {
    begun(log(), WORK);
    onMain({ ...NO_WORK, "lib/feature.txt": WORK["feature.txt"]!, "lib/more.txt": WORK["more.txt"]! });
    expect(await r.of()).toBeNull();
  });

  it("is kept when all it had is a line of the changelog that a release reworded", async () => {
    begun(log(), log("feature"));
    onMain(log("0.2.0", "The feature"));
    expect(await r.of()).toBeNull();
  });

  it("seems reverted when its lines are gone and nothing took their place, also after later work", async () => {
    begun(app(), app("  signIn();", "  openHome();"));
    onMain(app());
    expect(await r.of()).toMatchObject(UNSURE);
    onMain(app("  other();"));
    expect(await r.of()).toMatchObject(UNSURE);
  });

  it("seems reverted when what it had changed is as before", async () => {
    begun(app("  old();", "  start();"), app("  signIn();", "  openHome();"));
    onMain({ ...app("  old();", "  start();"), "own.txt": "own\n" });
    onMain({ ...app("  old();", "  start();", "  other();") });
    expect(await r.of()).toMatchObject(UNSURE);
  });

  it("seems reverted when the commit that took it out added other work", async () => {
    begun(log(), { ...WORK, ...log("feature") });
    onMain({ ...NO_WORK, ...log("later"), "own.txt": "own\n" });
    expect(await r.of()).toMatchObject(UNSURE);
  });
});
