/**
 * The fake GitHub's copy, a bare repository on disk (BUG-62). GitHub never does its housekeeping in a pusher's time,
 * but git's receive-pack does: after each push it runs `git maintenance run --auto`, and the push waits for it where
 * the maintenance can't detach, as on Windows. That wait is a likely contributor to a merge's last push (deleting the
 * story's branch) keeping the Merge button on "Merging" after the branch was gone. Here the housekeeping is made due
 * and kept in the pusher's time on every platform, as it is on Windows; the fake's copy must not run it.
 */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { fakeGh, type FakeGh } from "./fake-gh.ts";
import { cleanGitEnv, tempFolder } from "./temp-folder.ts";

const env = cleanGitEnv();
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const looseObjects = (remote: string) => git(remote, "count-objects").split(" ")[0];

let folder: Awaited<ReturnType<typeof tempFolder>> | undefined;
let gh: FakeGh | undefined;
afterEach(async () => {
  await gh?.dispose();
  await folder?.dispose();
});

it("never makes a push wait on the remote's housekeeping", async () => {
  folder = await tempFolder();
  const remote = join(folder.dir, "github.com", "acme", "app.git");
  const work = join(folder.dir, "work");
  await mkdir(remote, { recursive: true });
  git(remote, "init", "-q", "--bare");
  gh = await fakeGh({ remote });
  git(folder.dir, "init", "-q", "work");
  git(work, "-c", "user.name=a", "-c", "user.email=a@example.invalid", "commit", "-q", "--allow-empty", "-m", "a");
  git(work, "remote", "add", "origin", remote);
  git(work, "push", "-q", "origin", "HEAD:refs/heads/story");
  // Housekeeping due and run in the foreground, as on Windows. Git doesn't count every loose object: it counts those
  // in objects/17/ and estimates the rest (more than gc.auto / 256 there makes gc due). So these fixed blob contents,
  // enough of which hash into 17/, are what make gc due and this test fail without the fix; change them and check it
  // still fails first, or it can pass without testing anything.
  git(remote, "config", "gc.auto", "256");
  git(remote, "config", "maintenance.autoDetach", "false");
  const blobs = join(folder.dir, "blobs");
  await mkdir(blobs);
  const paths = Array.from({ length: 1000 }, (_, n) => join(blobs, `b${n}`));
  for (const [n, p] of paths.entries()) await writeFile(p, `blob ${n}`);
  execFileSync("git", ["hash-object", "-w", "--stdin-paths"], { cwd: remote, env, input: paths.join("\n") });
  const before = looseObjects(remote);

  const tip = git(work, "rev-parse", "HEAD");
  git(work, "push", "-q", `--force-with-lease=refs/heads/story:${tip}`, "origin", "--delete", "story");

  expect(git(remote, "branch", "--list", "story")).toBe("");
  expect(looseObjects(remote)).toBe(before);
});
