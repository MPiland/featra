/** A commit made in one git process, for tests that need many: no checkout, index or worktree is touched. */
import { execFileSync } from "node:child_process";
import { cleanGitEnv } from "./temp-folder.ts";

/** The files a commit changes; null deletes one. */
export type Files = Record<string, string | null>;

export interface FastCommit {
  /** The branch that gets the commit, made on its tip; without it, the commit is on no branch. */
  branch?: string;
  /** Its parents, in place of the branch's tip; it has the files of the first. */
  parents?: readonly string[];
  files: Files;
  message?: string;
}

const data = (text: string) => `data ${Buffer.byteLength(text)}\n${text}\n`;

/** Makes the commit in the repository at `cwd`; its id. */
export function fastCommit(cwd: string, { branch, parents, files, message = "work" }: FastCommit): string {
  const ref = branch ? `refs/heads/${branch}` : "refs/tests/made";
  const [first, ...rest] = parents ?? [`${ref}^0`];
  const input = [
    `commit ${ref}\nmark :1\ncommitter Test <test@example.invalid> now\n${data(message)}from ${first}\n`,
    ...rest.map((parent) => `merge ${parent}\n`),
    ...Object.entries(files).map(([path, text]) =>
      text === null ? `D ${path}\n` : `M 100644 inline ${path}\n${data(text)}`,
    ),
    "\nget-mark :1\n",
  ].join("");
  const args = ["fast-import", "--quiet", "--date-format=now", ...(branch ? [] : ["--force"])];
  return execFileSync("git", args, { cwd, env: cleanGitEnv(), input, encoding: "utf8" }).trim();
}
