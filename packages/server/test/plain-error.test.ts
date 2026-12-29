import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { ApiError } from "../src/api-error.ts";
import { writeAtomic } from "../src/atomic-write.ts";
import { failedRun, GIT_BUSY, runGit } from "../src/git-run.ts";
import { failureOf, PLAIN, plainError } from "../src/plain-error.ts";
import { tempFolder } from "./temp-folder.ts";

/** BUG-103: what the user reads of a system or git error, and what only the log gets. */
const FILE = join("/repo", "cards", "STORY-1-a.md");
/** A file error as Node throws it: its code, the call, and the paths it was for. */
const failure = (code: string, paths: { path?: string; dest?: string } = { path: FILE }, syscall = "open") =>
  Object.assign(new Error(`${code}: as the system says it`), { code, syscall, ...paths });
const said = (code: string, platform: NodeJS.Platform = "linux") => plainError(failure(code), platform).message;

describe("a file that can't be used (BUG-103)", () => {
  it("names the file and says what to do, and keeps the system's words for the log", () => {
    expect(plainError(failure("EBUSY"), "linux")).toEqual({
      message: `${FILE} can't be opened or changed. Another program may have it open, or it may be read-only. Check both, then try again.`,
      detail: "EBUSY: as the system says it",
    });
    expect(said("EACCES")).toBe(PLAIN.denied(FILE));
    expect(said("EROFS")).toBe(PLAIN.denied(FILE));
    expect(said("EEXIST")).toBe(PLAIN.exists(FILE));
    expect(said("ENOSPC")).toBe(PLAIN.full(FILE));
    expect(said("ENOENT")).toBe(`${FILE} isn't there any more.`);
  });

  it("takes EPERM for a held or read-only file on Windows, and for a missing permission elsewhere", () => {
    expect(said("EPERM", "win32")).toBe(PLAIN.held(FILE));
    expect(said("EPERM", "linux")).toBe(PLAIN.denied(FILE));
  });

  it("names the file a rename was to replace, and a temporary file's folder, never the temporary file", () => {
    const temp = join(dirname(FILE), ".0123456789ab.featra-tmp");
    expect(plainError(failure("EBUSY", { path: temp, dest: FILE }, "rename")).message).toBe(PLAIN.held(FILE));
    expect(plainError(failure("EACCES", { path: temp }), "linux").message).toBe(PLAIN.denied(dirname(FILE)));
  });

  it("says a full disk plainly when the write that failed names no file, as Node's don't", () => {
    const full = Object.assign(new Error("ENOSPC: no space left on device, write"), {
      errno: -28,
      code: "ENOSPC",
      syscall: "write",
    });
    expect(plainError(full)).toEqual({
      message: "There's no space left on the disk. Free some space, then try again.",
      detail: "ENOSPC: no space left on device, write",
    });
  });

  it("says a folder is gone without naming Featra's temporary file", async () => {
    const folder = await tempFolder();
    try {
      const gone = join(folder.dir, "cards");
      const err = await writeAtomic(join(gone, "STORY-1-a.md"), "text").catch((e: unknown) => e);
      expect(plainError(err).message).toBe(`${gone} isn't there any more.`);
    } finally {
      await folder.dispose();
    }
  });

  it("never says to delete anything", () => {
    const all = Object.values(PLAIN).map((words) => (typeof words === "string" ? words : words(FILE, "STORY-1")));
    expect(all.join("\n")).not.toMatch(/delete|remove/i);
  });

  it("keeps the system's words for an error it doesn't know, after a plain sentence", () => {
    expect(said("EIO")).toBe(`Featra couldn't use ${FILE}. The system said: EIO: as the system says it`);
  });

  it("says a plain sentence first for one without a file too, and leaves what Featra worded as it is", () => {
    expect(plainError(failure("EACCES", { path: "git" }, "spawn git"))).toEqual({
      message: "Something went wrong. The system said: EACCES: as the system says it",
      detail: "EACCES: as the system says it",
    });
    expect(plainError(new TypeError("x is undefined")).message).toBe(
      "Something went wrong. The system said: x is undefined",
    );
    expect(plainError(new Error("disk full"))).toEqual({ message: "disk full" });
  });
});

describe("a git that failed (BUG-103)", () => {
  it("names what is in the way of a new worktree, as the real git refuses it", async () => {
    const repo = await tempFolder({ git: true });
    try {
      const git = (...args: string[]) => runGit("git", repo.dir, args);
      const inTheWay = join(repo.dir, "a.txt");
      await writeFile(inTheWay, "a");
      await git("add", "a.txt");
      await git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "first");
      const args = ["worktree", "add", "-b", "topic", inTheWay];
      const run = await git(...args);
      expect(run.code).not.toBe(0);
      const { message, detail } = plainError(failedRun(args, run));
      expect(message).toMatch(/a\.txt already exists\. Move or rename it, then try again\.$/);
      expect(message).not.toMatch(/fatal|Preparing/);
      expect(detail).toContain(run.stderr.trim());
      expect(await readFile(inTheWay, "utf8")).toBe("a");
    } finally {
      await repo.dispose();
    }
  });

  it("keeps all of git's words when it doesn't know them, after a plain sentence", () => {
    const stderr = "hint: something new\nfatal: the frob isn't baz\n";
    const { message } = plainError(failedRun(["frob"], { code: 128, stdout: "", stderr }));
    expect(message).toBe(`Git couldn't do its part. It said: ${stderr.trim()}`);
    const silent = plainError(failedRun(["frob"], { code: 3, stdout: "", stderr: "" }));
    expect(silent.message).toBe(PLAIN.git("exit code 3"));
  });

  it("still says that git is busy, with git's words for the log", () => {
    const stderr = "fatal: Unable to create '/repo/.git/index.lock': File exists.";
    const busy = plainError(failedRun(["add"], { code: 128, stdout: "", stderr }));
    expect(busy).toEqual({ message: GIT_BUSY, detail: `git add failed: ${stderr}` });
  });
});

describe("a story action that failed (BUG-103)", () => {
  const params = { dir: "/repo", id: "STORY-1" };
  it.each([
    ["story.stop", "Stop"],
    ["story.resume", "Resume"],
    ["story.hold", "Hold"],
    ["story.accept", "Accept"],
    ["story.markDone", "Mark done anyway"],
    ["story.sendBack", "Send back"],
    ["story.merge", "Merge"],
    ["story.abandonCheck", "Abandon"],
    ["story.abandon", "Abandon"],
  ] as const)("%s says which action and story it was", (method, action) => {
    expect(failureOf(method, params, failure("EBUSY"))).toBe(
      `Couldn't finish ${action} for STORY-1. ${PLAIN.held(FILE)}`,
    );
  });

  it("leaves Featra's own refusals, and other requests, without it", () => {
    expect(failureOf("story.merge", params, new ApiError("STORY-1 has no PR."))).toBe("STORY-1 has no PR.");
    expect(failureOf("card.watch", params, failure("EBUSY"))).toBe(PLAIN.held(FILE));
  });
});
