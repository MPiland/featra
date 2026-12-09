/**
 * Annotations (STORY-75, ADR 0048): what the user points at in the Browser pane's page, and what they want changed. The
 * main process owns each pane's list (one owner, read and cleared there, as STORY-76's Send will); the window shows it.
 * Everything an annotation captured from the page is the page's own text, so it is data: the window shows it as text,
 * never as HTML, and nothing reads it as instructions. Part of the host contract (bridge.ts).
 */
import {
  ANNOTATION_LIMITS,
  readAnnotationPage,
  type AnnotationPage,
  type PageElement,
  type PageSource,
  type PageViewport,
} from "@featra/work-format/annotations";
import { isRecord } from "@featra/work-format/guards";

export { ANNOTATION_LIMITS, readElement, readSource } from "@featra/work-format/annotations";
/** An element picked: how to find it again, its markup trimmed, and its key computed styles. */
export type PickedElement = PageElement;
/** Where in the source the page's dev build says an element was made; best effort (React and Vite first). */
export type SourceHint = PageSource;
/** The page's viewport when it was annotated: its CSS size, pixel ratio, and the device shown, if any. */
export type Viewport = PageViewport;
/** The Annotate words: short and sentence case. */
export const ANNOTATE_COPY = {
  annotate: "Annotate",
  annotateHint: "Point at the page: click an element, Shift-click to add more, or drag a region. Esc to stop.",
  list: "Annotations",
  count: (n: number) => (n === 1 ? "1 annotation" : `${n} annotations`),
  marker: (n: number) => `Annotation ${n}`,
  comment: "Comment",
  commentHint: "What should change?",
  noComment: "No comment yet",
  done: "Done",
  delete: "Delete",
  details: "Details",
  screenshot: (n: number) => `Screenshot of annotation ${n}`,
  region: "Region",
  elements: (n: number) => (n === 1 ? "Element" : `${n} elements`),
  selector: "Selector",
  snippet: "HTML",
  styles: "Styles",
  viewport: "Viewport",
  url: "Address",
  source: "Source",
  consoleErrors: "Console errors",
  noErrors: "None",
  /** Closing the pane with unsent annotations asks first. */
  closeAsk: (n: number) => `Close the browser? ${n === 1 ? "Your annotation" : `Your ${n} annotations`} will be lost.`,
  closeAnyway: "Close and discard",
  keep: "Cancel",
} as const;

/** An annotation in a pane: its id, the user's comment, its screenshot, and what the page gave for it. */
export interface Annotation extends AnnotationPage {
  id: string;
  comment: string;
  /** A PNG data URL of the elements or region as shown; null when none of it was in view. */
  screenshot: string | null;
}

/**
 * A pane's annotations as the main process last said: whether Annotate is on, the list, the one being edited, and
 * whether a pick is still being captured (it will be in the list in a moment, so it counts as unsent).
 */
export interface AnnotationsState {
  annotating: boolean;
  list: Annotation[];
  editing: string | null;
  capturing: boolean;
}

export const NO_ANNOTATIONS: AnnotationsState = { annotating: false, list: [], editing: null, capturing: false };

function readAnnotation(raw: unknown): Annotation | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id) return null;
  const shot =
    typeof raw.screenshot === "string" && raw.screenshot.startsWith("data:image/png;base64,") ? raw.screenshot : null;
  const comment = typeof raw.comment === "string" ? raw.comment.slice(0, ANNOTATION_LIMITS.comment) : "";
  return { id: raw.id.slice(0, 100), comment, ...readAnnotationPage(raw), screenshot: shot };
}

/** A pane's annotations from the host, read defensively. */
export function normalizeAnnotations(raw: unknown): AnnotationsState {
  const r = isRecord(raw) ? raw : {};
  const list = (Array.isArray(r.list) ? r.list : [])
    .slice(0, ANNOTATION_LIMITS.annotations)
    .map(readAnnotation)
    .filter((a): a is Annotation => a !== null);
  const editing = typeof r.editing === "string" && list.some((a) => a.id === r.editing) ? r.editing : null;
  return { annotating: r.annotating === true, list, editing, capturing: r.capturing === true };
}

/**
 * A pane's annotations taken for Send (STORY-76): the list, cleared in the main process as it was read, and where each
 * one's screenshot was saved (null for none), in the same order.
 */
export interface TakenAnnotations {
  list: Annotation[];
  files: (string | null)[];
}

/** What the host gave back for a Send, read defensively: each file a path or null, one per annotation. */
export function normalizeTaken(raw: unknown): TakenAnnotations {
  const r = isRecord(raw) ? raw : {};
  const list = normalizeAnnotations({ list: r.list }).list;
  const files = Array.isArray(r.files) ? r.files : [];
  return {
    list,
    files: list.map((_, i) => {
      const f: unknown = files[i];
      return typeof f === "string" && f && f.length <= 1000 ? f : null;
    }),
  };
}

/** The annotation half of the Browser pane's host contract (STORY-75). Each call names the pane by its key. */
export interface AnnotateBridge {
  /**
   * Takes the pane's annotations for Send (STORY-76): the list is cleared as it is read, and each screenshot saved,
   * named on from `first`, the number the draft gives the first of them. Given `ids`, only those are taken and the rest
   * stay (STORY-96: a UAT run takes the ones made while a scenario was open).
   */
  takeAnnotations: (key: string, first: number, ids?: readonly string[]) => Promise<TakenAnnotations>;
  /** Turns Annotate on or off in the pane's page. */
  annotate: (key: string, on: boolean) => void;
  /** Opens annotation `id` to edit, or none. */
  editAnnotation: (key: string, id: string | null) => void;
  comment: (key: string, id: string, text: string) => void;
  removeAnnotation: (key: string, id: string) => void;
  /** Calls back with a pane's annotations as they change; returns the unsubscribe. */
  onAnnotations: (listener: (key: string, state: AnnotationsState) => void) => () => void;
}

export const ANNOTATE_IPC = {
  browserAnnotate: "browser:annotate",
  browserAnnotationEdit: "browser:annotation-edit",
  browserAnnotationComment: "browser:annotation-comment",
  browserAnnotationRemove: "browser:annotation-remove",
  browserAnnotations: "browser:annotations",
  browserAnnotationsTake: "browser:annotations-take",
} as const;

/** A browser tab has no page to annotate. */
export const noAnnotate = (): AnnotateBridge => ({
  takeAnnotations: async () => ({ list: [], files: [] }),
  annotate() {},
  editAnnotation() {},
  comment() {},
  removeAnnotation() {},
  onAnnotations: () => () => {},
});
