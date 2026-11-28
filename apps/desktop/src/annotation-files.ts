/**
 * Annotation screenshots saved for Send (STORY-76, ADR 0049): each Send's screenshots go into a folder of their own in
 * the data folder's attachments, as `annotation-N.png`, numbered as the draft numbers them. The message sends them by
 * path; the server reads only files in that folder. Folders older than a week are swept when the next Send saves.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Annotation, TakenAnnotations } from "@featra/client/annotate";
import { ATTACHMENTS_DIR, screenshotName } from "@featra/work-format/attachments";
import type { Annotations } from "./annotations.ts";

export { screenshotName };

const PNG = "data:image/png;base64,";
/** How long a Send's screenshots are kept: long enough for the draft to be sent and the agent to open them. */
export const ATTACHMENTS_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** Removes the Send folders in `base` last changed before `now - ATTACHMENTS_KEEP_MS`; a folder it can't read stays. */
export async function sweepAttachments(base: string, now: number): Promise<void> {
  const names = await readdir(base).catch(() => []);
  await Promise.all(
    names.map(async (name) => {
      const folder = join(base, name);
      const info = await stat(folder).catch(() => null);
      if (info?.isDirectory() && now - info.mtimeMs > ATTACHMENTS_KEEP_MS)
        await rm(folder, { recursive: true, force: true }).catch(() => {});
    }),
  );
}

/**
 * Saves each annotation's screenshot into a new folder under `dataDir`'s attachments, in order, named on from `first`
 * (the draft's number for the first of them): its path, or null for an annotation without one or one that couldn't be
 * saved.
 */
export async function saveScreenshots(
  dataDir: string,
  annotations: readonly Annotation[],
  now: number,
  log: (message: string) => void,
  first = 1,
): Promise<(string | null)[]> {
  const base = join(dataDir, ATTACHMENTS_DIR);
  await sweepAttachments(base, now);
  if (!annotations.some((a) => a.screenshot)) return annotations.map(() => null);
  const folder = join(base, randomUUID());
  try {
    await mkdir(folder, { recursive: true });
  } catch (err) {
    log(`Can't save annotation screenshots: ${String(err)}`);
    return annotations.map(() => null);
  }
  return Promise.all(
    annotations.map(async (a, i): Promise<string | null> => {
      if (!a.screenshot?.startsWith(PNG)) return null;
      const file = join(folder, screenshotName(first + i));
      try {
        await writeFile(file, Buffer.from(a.screenshot.slice(PNG.length), "base64"));
        return file;
      } catch (err) {
        log(`Can't save an annotation screenshot: ${String(err)}`);
        return null;
      }
    }),
  );
}

/**
 * Takes a pane's annotations for Send: the list, cleared as it is read (`Annotations.take`) so nothing added meanwhile
 * is lost, with each screenshot saved for the message to send by path, named on from `first`. A pane that is gone gives
 * nothing.
 */
export async function takeAnnotations(
  annotations: Pick<Annotations, "take"> | null,
  dataDir: string,
  now: number,
  log: (message: string) => void,
  first = 1,
): Promise<TakenAnnotations> {
  const list = annotations?.take() ?? [];
  return { list, files: list.length ? await saveScreenshots(dataDir, list, now, log, first) : [] };
}
