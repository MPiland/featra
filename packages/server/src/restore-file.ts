/**
 * Putting a file back as HEAD has it, so that no reader finds it missing on the way (BUG-95). `git restore` deletes the
 * file and then writes it. Here git writes HEAD's version in a temporary folder of the checkout, through its own
 * filters and with its mode, and a rename puts that in the file's place.
 *
 * The index goes first, so a git that is refused leaves the file as it was. A different version the user had staged is
 * dropped by then, also when a later step fails: the file itself, with its edit, is what stays.
 */
import { chmod, rename, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { TEMP_FILES, tempFor, type AtomicIo } from "./atomic-write.ts";
import { isBusy, retryBusy } from "./busy-retry.ts";
import type { Must } from "./card-commit.ts";
import { putEntries, treeEntries } from "./checkout-index.ts";
import { BUSY_RETRY, failedRun, runPatiently } from "./git-run.ts";
import { excludeInGit } from "./info-exclude.ts";

export interface RestoreSteps {
  /** Throws when the file isn't as the caller read it any more: asked first, and again just before the file changes. */
  look?: () => Promise<void>;
  /** Done once nothing but the file itself is left to change; when it throws, the file stays. */
  first?: () => Promise<void>;
}

const nothing = async () => undefined;

/**
 * Lets `file` be written when it is read-only, for which Windows refuses to replace it: answers with how to make it
 * read-only again, or null when it wasn't.
 */
async function madeWritable(file: string): Promise<(() => Promise<void>) | null> {
  try {
    const { mode } = await stat(file);
    if (mode & 0o200) return null;
    await chmod(file, mode | 0o200);
    return () => chmod(file, mode).catch(() => undefined);
  } catch {
    return null;
  }
}

/**
 * Puts `path` back as HEAD has it in the checkout at `root`, a staged version too, or removes it when HEAD has none.
 * `disk` is what puts it in place, for tests.
 */
export async function restoreFile(
  git: Must,
  root: string,
  path: string,
  inHead: boolean,
  { look = nothing, first = nothing }: RestoreSteps = {},
  { rename: move = rename, pause }: AtomicIo = {},
): Promise<void> {
  /** A git that writes the index: it waits while another git holds the index's lock (BUG-34). */
  const write = async (args: string[]) => {
    const r = await runPatiently(git, root, args);
    if (r.code !== 0) throw failedRun(args, r);
  };
  const parts = path.split("/");
  const file = join(root, ...parts);
  await look();
  if (!inHead) {
    await write(["rm", "--cached", "--force", "--ignore-unmatch", "--quiet", "--", path]);
    await look();
    await first();
    await look();
    await rm(file, { force: true });
    return;
  }
  await write(["restore", "--source=HEAD", "--staged", "--", path]);
  // An entry kept from before has its file's size, and git takes a file of another size for a changed one unread, as
  // when only the line endings differ. One put there anew has none, so git reads the file.
  await putEntries(git, root, [...(await treeEntries(git, root, "HEAD", [path])).values()].flat());
  // What a crash leaves would be listed as the user's, and committed. If this can't be written, the file still goes back.
  await excludeInGit(git, root, TEMP_FILES).catch(() => undefined);
  // At the top of the checkout: beside the file, git's copy of the whole path would come near Windows' path limit.
  const temp = tempFor(join(root, "file"));
  const back = join(temp, ...parts);
  try {
    await write(["checkout-index", `--prefix=${basename(temp)}/`, "--", path]);
    await look();
    await first();
    await retryBusy(async () => {
      await look();
      await move(back, file).catch(async (err: unknown) => {
        const undo = isBusy(err) ? await madeWritable(file) : null;
        if (!undo) throw err;
        await move(back, file).catch(async (again: unknown) => {
          await undo();
          throw again;
        });
      });
    }, pause);
  } finally {
    // The file is as it should be by now; a leftover git doesn't track isn't worth failing for.
    await rm(temp, { recursive: true, force: true, ...BUSY_RETRY }).catch(() => undefined);
  }
}
