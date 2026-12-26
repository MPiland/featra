/**
 * Putting a file back as HEAD has it, so that no reader finds it missing on the way (BUG-95). `git restore` deletes the
 * file and then writes it. Here git writes HEAD's version in a temporary folder of the checkout, through its own
 * filters and with its mode, and a rename puts that in the file's place.
 */
import { rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { tempFor } from "./atomic-write.ts";
import { retryBusy } from "./busy-retry.ts";
import { BUSY_RETRY } from "./git-run.ts";

export interface RestoreSteps {
  /** Throws when the file isn't as the caller read it any more: asked first, and again just before the file changes. */
  look?: () => Promise<void>;
  /** Done once nothing but the file itself is left to change; when it throws, the file stays. */
  first?: () => Promise<void>;
}

const nothing = async () => undefined;

/**
 * Puts `path` back as HEAD has it in the checkout at `root`, a staged version too, or removes it when HEAD has none.
 * `write` runs a git that must work. The index goes first, so a git that is refused leaves the file as it was.
 */
export async function restoreFile(
  write: (root: string, args: string[]) => Promise<void>,
  root: string,
  path: string,
  inHead: boolean,
  { look = nothing, first = nothing }: RestoreSteps = {},
): Promise<void> {
  const parts = path.split("/");
  const file = join(root, ...parts);
  await look();
  if (!inHead) {
    await write(root, ["rm", "--cached", "--force", "--ignore-unmatch", "--quiet", "--", path]);
    await look();
    await first();
    await look();
    await rm(file, { force: true });
    return;
  }
  await write(root, ["restore", "--source=HEAD", "--staged", "--", path]);
  // At the top of the checkout: beside the file, git's copy of the whole path would come near Windows' path limit.
  const temp = tempFor(join(root, "file"));
  try {
    await write(root, ["checkout-index", `--prefix=${basename(temp)}/`, "--", path]);
    await look();
    await first();
    await retryBusy(async () => {
      await look();
      await rename(join(temp, ...parts), file);
    });
  } finally {
    // The file is as it should be by now; a leftover git doesn't track isn't worth failing for.
    await rm(temp, { recursive: true, force: true, ...BUSY_RETRY }).catch(() => undefined);
  }
}
