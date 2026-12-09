/**
 * The annotations a UAT run's preview sends (STORY-96, ADR 0065). A Fail's go to the Dev Lead with the run's failures,
 * in one message once the run is over: until then they are kept here, in the data folder (in memory without one), by
 * project, feature, run and scenario. Feedback's go with it at once. Either way they reach the Dev Lead as a user's
 * Send does (ADR 0049): the screenshots the agent takes, and the details block. A screenshot gone by then (the
 * attachments folder is swept after a week) goes as none rather than holding the failures back; a path the window
 * names outside the attachments folder is never read.
 */
import { readSentAnnotations, type SentAnnotation } from "@featra/work-format/annotations";
import { isRecord } from "@featra/work-format/guards";
import { runOf, type Scenario } from "@featra/work-format/uat";
import { projectKey } from "./allowed-projects.ts";
import { readAttachments } from "./chat-images.ts";
import { createJsonStore } from "./json-store.ts";
import type { ImageAttachment, ImageLimits } from "./provider.ts";

export const UAT_ANNOTATIONS_FILE = "uat-annotations.json";

/** One annotation kept for the failures message: whose run and scenario it went with. */
interface Kept {
  project: string;
  feature: string;
  run: number;
  title: string;
  annotation: SentAnnotation;
}

/** What goes with a message to the Dev Lead: the annotations, and the screenshots read for them, in order. */
export interface UatShots {
  annotations: SentAnnotation[];
  images: ImageAttachment[];
}

export const NO_SHOTS: UatShots = { annotations: [], images: [] };

/** An annotation that goes without its screenshot. */
const unshot = (a: SentAnnotation): SentAnnotation => ({ ...a, screenshot: null });

const normalize = (raw: unknown): Kept[] =>
  (Array.isArray(raw) ? raw : []).flatMap((k): Kept[] => {
    if (!isRecord(k) || typeof k.project !== "string" || typeof k.feature !== "string") return [];
    if (typeof k.title !== "string" || typeof k.run !== "number" || !Number.isInteger(k.run)) return [];
    const [annotation] = readSentAnnotations([k.annotation]) ?? [];
    return annotation ? [{ project: k.project, feature: k.feature, run: k.run, title: k.title, annotation }] : [];
  });

export interface UatAnnotationsDeps {
  dataDir?: string;
  /** What chat `id`'s agent takes of images; undefined when it takes none. */
  takes: (chat: string) => ImageLimits | undefined;
}

export function createUatAnnotations({ dataDir, takes }: UatAnnotationsDeps) {
  const store = dataDir ? createJsonStore(dataDir, UAT_ANNOTATIONS_FILE, normalize) : null;
  let memory: Kept[] = [];
  // Each change reads and writes the whole list: one at a time.
  let queue: Promise<unknown> = Promise.resolve();
  const all = () => (store ? store.load() : Promise.resolve(memory));
  const change = (edit: (kept: Kept[]) => Kept[]) => {
    const next = queue.then(async () => {
      memory = edit(await all());
      if (store) await store.save(memory);
    });
    queue = next.catch(() => {});
    return next;
  };

  /** Whether `path` is a screenshot Featra saved and still has: the window is not trusted, and files are swept. */
  const readable = (path: string) =>
    readAttachments(dataDir, [path]).then(
      () => true,
      () => false,
    );

  /** `annotations` as they go to chat `lead`: each screenshot that can't be read goes as none. */
  async function shotsFor(annotations: readonly SentAnnotation[], lead: string): Promise<UatShots> {
    const read = await Promise.all(
      annotations.map(async (a) => (a.screenshot !== null && (await readable(a.screenshot)) ? a : unshot(a))),
    );
    const paths = read.flatMap((a) => (a.screenshot === null ? [] : [a.screenshot]));
    const images = await readAttachments(dataDir, paths, takes(lead)).catch(() => null);
    return images ? { annotations: read, images } : { annotations: read.map(unshot), images: [] };
  }

  return {
    /**
     * Keeps a Fail's annotations for scenario `title` of feature `id`'s run `run`, for the failures message. A later
     * run's first Fail forgets the earlier runs': their failures went to the Dev Lead already.
     */
    keep(dir: string, id: string, run: number, title: string, annotations: readonly SentAnnotation[]): Promise<void> {
      if (!annotations.length) return Promise.resolve();
      const project = projectKey(dir);
      const mine = (k: Kept) => k.project === project && k.feature === id;
      return change((kept) => [
        ...kept.filter((k) => !mine(k) || k.run >= run),
        ...annotations.map((annotation) => ({ project, feature: id, run, title, annotation })),
      ]);
    },

    /**
     * What goes to chat `lead` with feature `id`'s `failures`: the annotations kept for each, as its card numbers
     * them, in number order.
     */
    async failures(dir: string, id: string, failures: readonly Scenario[], lead: string): Promise<UatShots> {
      const project = projectKey(dir);
      const of = (k: Kept) =>
        k.project === project &&
        k.feature === id &&
        failures.some(
          (f) => f.title === k.title && runOf(f) === k.run && (f.annotations ?? []).includes(k.annotation.number),
        );
      const picked = (await all()).filter(of).map((k) => k.annotation);
      const once = picked.filter((a, i) => picked.findIndex((b) => b.number === a.number) === i);
      return shotsFor(
        once.toSorted((a, b) => a.number - b.number),
        lead,
      );
    },

    /** What goes to chat `lead` with feedback sent with `annotations`. */
    feedback: (annotations: readonly SentAnnotation[], lead: string): Promise<UatShots> =>
      annotations.length ? shotsFor(annotations, lead) : Promise.resolve(NO_SHOTS),
  };
}

export type UatAnnotations = ReturnType<typeof createUatAnnotations>;
