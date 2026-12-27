/**
 * BUG-108: starting a story while another git's new worktree is only half registered. The story's branch is made first,
 * so what fails on the half registration can run again. Real git in a temporary repository, and the real story start,
 * scanner and watches; the other git's half registration appears, by a hook, just as the story's branch is made.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runGit } from "../src/git-run.ts";
import { card } from "./card-repo.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { afterFirstFailure, halfRegister } from "./half-registered.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";
import { startStory2 } from "./story-start.ts";

const m = mergeWorld();
const { w } = m;
withoutInheritedGitConfig();

const branches = () => w.repo.git(w.repo.main, "branch", "--list", "--format=%(refname:short)", "featra/story-2*");

const slashed = (path: string) => path.replaceAll("\\", "/");

/** STORY-2 ready to start, and a worktree whose registration is half there from when STORY-2's branch is made. */
async function halfThereAtBranch() {
  await m.start({ remote: false });
  await w.repo.write(w.repo.main, card("STORY-2", "story", "FEAT-1", "Ready"));
  await w.settle();
  const half = await halfRegister(w.repo);
  await half.finish();
  const hooks = join(w.repo.root, "hooks");
  await mkdir(hooks, { recursive: true });
  const file = slashed(join(w.repo.main, ".git", "worktrees", "half", "commondir"));
  const script = `#!/bin/sh
[ "$1" = committed ] || exit 0
while read -r old new ref; do
  case "$ref" in refs/heads/featra/story-2*) : > "${file}" ;; esac
done
`;
  await writeFile(join(hooks, "reference-transaction"), script, { mode: 0o755 });
  w.repo.git(w.repo.main, "config", "core.hooksPath", slashed(hooks));
  return half;
}

describe("starting a story while another worktree is half registered (BUG-108)", () => {
  it("starts it once the registration is whole, on a branch that follows no other", async () => {
    const half = await halfThereAtBranch();
    const { run, refused } = afterFirstFailure(half.finish);
    const made = await startStory2(w, run);
    expect(refused).toHaveLength(1);
    const branch = branches();
    expect(branch).toMatch(/^featra\/story-2[^\n]*$/);
    expect(w.repo.git(made.cwd, "branch", "--show-current")).toBe(branch);
    expect(m.tip(branch)).toBe(m.tip(FEATURE_BRANCH));
    expect(w.repo.git(w.repo.main, "for-each-ref", "--format=%(upstream)", `refs/heads/${branch}`)).toBe("");
  });

  it("takes back the branch it made, when the registration stays half there until the start gives up", async () => {
    const half = await halfThereAtBranch();
    const run: typeof runGit = async (command, dir, args, options) => {
      if (args.includes("-D")) await half.finish();
      return runGit(command, dir, args, options);
    };
    await expect(startStory2(w, run)).rejects.toThrow(/failed to read .*commondir/);
    expect(branches()).toBe("");
  });

  it("leaves a branch that another program makes just before its own", async () => {
    await m.start({ remote: false });
    await w.repo.write(w.repo.main, card("STORY-2", "story", "FEAT-1", "Ready"));
    await w.settle();
    let theirs = "";
    const run: typeof runGit = async (command, dir, args, options) => {
      const making = args.find((a) => a.startsWith("featra/story-2"));
      if (theirs === "" && making && (args[0] === "branch" || args.includes("-b"))) {
        theirs = making;
        w.repo.git(w.repo.main, "branch", theirs, FEATURE_BRANCH);
      }
      return runGit(command, dir, args, options);
    };
    await expect(startStory2(w, run)).rejects.toThrow(/already exists/);
    expect(theirs).not.toBe("");
    expect(branches()).toBe(theirs);
  });
});
