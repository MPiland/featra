/**
 * Whether a branch took out again what an earlier commit on it brought (BUG-124, ADR 0037). For the commit that brings a
 * reverted feature back, the branch then has the base's history without its files, and a merge deletes them there.
 */
import { CARDS_DIR } from "@featra/work-format";
import type { FeatureLook } from "./feature-look.ts";
import type { MergeGit } from "./merge-git.ts";

/** The commits that a commit with this message says it reverts, as git writes it. */
export const revertedIn = (message: string): string[] =>
  [...message.matchAll(/This reverts commit ([0-9a-f]{40,64})/g)].map(([, was = ""]) => was);

/** Whether the branch at `tip` took out what its commit `made` brought: by a revert of it, or file by file. */
export async function undone(
  git: Pick<MergeGit, "must">,
  { top, tip }: Pick<FeatureLook, "top" | "tip">,
  made: string,
): Promise<boolean> {
  const log = (await git.must(top, ["log", "--format=%H %P%n%B%x00", `${made}..${tip}`])).stdout;
  const reverted = new Set<string>();
  // The newest first: a revert that was itself reverted takes nothing out.
  for (const commit of log.split("\0").map((c) => c.trim())) {
    const [ids = "", ...body] = commit.split("\n");
    const [id = "", ...parents] = ids.trim().split(" ");
    if (!reverted.has(id)) for (const was of revertedIn(body.join("\n"))) reverted.add(was);
    // The merge that took it into the branch was.
    else if (parents.length > 1 && parents.includes(made)) return true;
  }
  if (reverted.has(made)) return true;
  const changed = async (to: string) =>
    (await git.must(top, ["diff-tree", "-r", "--name-only", "--no-renames", "-z", `${made}^1`, to])).stdout
      .split("\0")
      .filter((f) => f !== "" && !f.startsWith(`${CARDS_DIR}/`));
  const [brought, left] = [await changed(made), new Set(await changed(tip))];
  return brought.length > 0 && !brought.some((f) => left.has(f));
}
