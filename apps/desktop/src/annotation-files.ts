/**
 * Annotation screenshots saved for Send (STORY-76, ADR 0049): each Send's screenshots go into a folder of their own in
 * the data folder's attachments, as `annotation-N.png`, numbered as the draft numbers them, with that number's marker
 * drawn in. The message sends them by
 * path; the server reads only files in that folder. Folders older than a week are swept when the next Send saves.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Annotation, TakenAnnotations } from "@featra/client/annotate";
import { ANNOTATION_LIMITS } from "@featra/work-format/annotations";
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

/** Draws annotation `n`'s marker into its screenshot, at the page's pixel ratio: `screenshot-marker.ts` in the app. */
export type MarkShot = (png: Buffer, n: number, dpr: number) => Buffer;
const unmarked: MarkShot = (png) => png;

/** A screenshot saved: its path, and the PNG as saved, with its marker drawn in. */
interface Saved {
  file: string;
  png: Buffer;
}

/**
 * Saves each annotation's screenshot, its marker drawn in, into a new folder under `dataDir`'s attachments, in order,
 * named and numbered on from `first` (the draft's number for the first of them): what was saved, or null for an
 * annotation without one or one that couldn't be saved.
 */
async function save(
  dataDir: string,
  annotations: readonly Annotation[],
  now: number,
  log: (message: string) => void,
  first: number,
  mark: MarkShot,
): Promise<(Saved | null)[]> {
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
    annotations.map(async (a, i): Promise<Saved | null> => {
      if (!a.screenshot?.startsWith(PNG)) return null;
      const file = join(folder, screenshotName(first + i));
      try {
        const png = mark(Buffer.from(a.screenshot.slice(PNG.length), "base64"), first + i, a.viewport.dpr);
        await writeFile(file, png);
        return { file, png };
      } catch (err) {
        log(`Can't save an annotation screenshot: ${String(err)}`);
        return null;
      }
    }),
  );
}

/** The paths `save` saved to, in order; null where it saved none. */
export async function saveScreenshots(
  dataDir: string,
  annotations: readonly Annotation[],
  now: number,
  log: (message: string) => void,
  first = 1,
  mark: MarkShot = unmarked,
): Promise<(string | null)[]> {
  return (await save(dataDir, annotations, now, log, first, mark)).map((s) => s?.file ?? null);
}

/**
 * Takes a pane's annotations for Send: the list, cleared as it is read (`Annotations.take`) so nothing added meanwhile
 * is lost, with each screenshot saved, its marker drawn in, for the message to send by path, named on from `first`.
 * Each screenshot in the list given back is the marked one, as saved. A pane that is gone gives nothing. Given `ids`,
 * only those are taken, and the rest stay in the pane (STORY-96).
 */
export async function takeAnnotations(
  annotations: Pick<Annotations, "take"> | null,
  dataDir: string,
  now: number,
  log: (message: string) => void,
  first = 1,
  mark: MarkShot = unmarked,
  ids?: readonly string[],
): Promise<TakenAnnotations> {
  const taken = annotations?.take(ids) ?? [];
  if (!taken.length) return { list: [], files: [] };
  const saved = await save(dataDir, taken, now, log, first, mark);
  const list = taken.map((a, i) => {
    const s = saved[i];
    return s ? Object.assign({}, a, { screenshot: `${PNG}${s.png.toString("base64")}` }) : a;
  });
  return { list, files: saved.map((s) => s?.file ?? null) };
}

/**
 * The annotations a take names (STORY-96): undefined, when the window names none, takes all of them (Send); anything
 * else it sends that isn't a list takes none, never all.
 */
export function takenIds(v: unknown): string[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) return [];
  return v.filter((id): id is string => typeof id === "string").slice(0, ANNOTATION_LIMITS.annotations);
}
