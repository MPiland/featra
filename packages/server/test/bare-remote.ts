/**
 * A bare repository on disk standing in for GitHub (or any remote) in the tests. GitHub never does its housekeeping
 * in a pusher's time. Git's receive-pack does, after each push (`git maintenance run --auto`), and the push waits for
 * it where it can't detach, as on Windows; so it is turned off here (`receive.autogc false`). That wait is a likely
 * contributor to Merge staying on "Merging" in a Windows e2e run (BUG-62).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { cleanGitEnv } from "./temp-folder.ts";

/** Turns off receive-pack's housekeeping in the repository at `remote`, which already exists. */
export function noHousekeeping(remote: string) {
  execFileSync("git", ["--git-dir", remote, "config", "receive.autogc", "false"], { env: cleanGitEnv() });
}

/** Makes `path` a new bare repository without receive-pack's housekeeping, given back "/"-separated, as a URL is. */
export function bareRemote(path: string): string {
  const remote = path.replace(/\\/g, "/");
  mkdirSync(remote, { recursive: true });
  execFileSync("git", ["init", "-q", "--bare", remote], { env: cleanGitEnv() });
  noHousekeeping(remote);
  return remote;
}
