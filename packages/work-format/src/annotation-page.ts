/**
 * Annotations sent with a chat message (STORY-76, ADR 0049), provider neutral. What the Browser pane's page gave for
 * each one is the page's own text, so it is data: read with limits wherever it crosses a boundary, shown as text and
 * never as HTML, and given to the agent fenced, under a header that says so. The user's prompt is only what they typed;
 * the annotations go apart from it, as a details block after it, and the thread shows them as a chip from their summary.
 */
import { measuredStyle } from "./annotation-sources.ts";
import { ATTACHMENT_LIMITS } from "./attachments.ts";
import { isRecord } from "./utils/guards.ts";

/**
 * An element picked: how to find it again, its tag and ARIA role, its box in the viewport, and its key computed styles,
 * all measured; and its markup trimmed, which the page wrote.
 */
export interface PageElement {
  selector: string;
  tag: string;
  role: string | null;
  box: PageRect | null;
  snippet: string;
  styles: Record<string, string>;
}

/** Where in the source the page's dev build says an element was made; best effort (React and Vite first). */
export interface PageSource {
  file: string;
  line: number | null;
  column: number | null;
}

/** The page's viewport when it was annotated: its CSS size, pixel ratio, and the device shown, if any. */
export interface PageViewport {
  width: number;
  height: number;
  dpr: number;
  device: string | null;
}

/** A rectangle in CSS px. */
export interface PageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the page gave for one annotation. */
export interface AnnotationPage {
  /** One or more elements picked, or a region drawn. */
  kind: "elements" | "region";
  url: string;
  viewport: PageViewport;
  /** The elements picked; for a region, the element that holds it. */
  elements: PageElement[];
  /** The region drawn, in the page's CSS px from the document's top left; null for elements. */
  region: PageRect | null;
  /** Console errors since the page loaded, oldest first. */
  consoleErrors: string[];
  source: PageSource | null;
}

/** An annotation sent with a message: its number (marked on its screenshot), the user's comment, its screenshot's path. */
export interface SentAnnotation {
  number: number;
  comment: string;
  screenshot: string | null;
  page: AnnotationPage;
}

/** What the thread's chip shows of a sent annotation: its number, comment, element's kind and text, and screenshot. */
export interface AnnotationSummary {
  number: number;
  comment: string;
  kind: string;
  text: string;
  screenshot: string | null;
}

/** Limits on what is kept of an annotation: the page's text may be anything. */
export const ANNOTATION_LIMITS = {
  selector: 500,
  snippet: 600,
  tag: 40,
  styles: 24,
  style: 200,
  url: 2000,
  comment: 10_000,
  errors: 20,
  error: 500,
  elements: 20,
  file: 500,
  device: 60,
  /** Annotations a pane keeps, and one message carries: each has a screenshot. */
  annotations: 50,
  /** The highest number an annotation is given. */
  number: 100_000,
  /** The element's text the chip shows, in characters. */
  text: 80,
} as const;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const finite = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A rect read defensively; null when a side isn't a finite number, or its size is negative. */
export function readRect(raw: unknown): PageRect | null {
  if (!isRecord(raw)) return null;
  const [x, y, width, height] = [raw.x, raw.y, raw.width, raw.height].map(finite);
  if (x == null || y == null || width == null || height == null || width < 0 || height < 0) return null;
  return { x, y, width, height };
}

/** A tag: a letter, then letters and digits in parts joined by single hyphens (a custom element's). */
const TAG_FORM = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/i;
/** An ARIA role: one short word. */
const ROLE_FORM = /^[a-z]{1,20}$/;

export function readElement(raw: unknown): PageElement | null {
  if (!isRecord(raw)) return null;
  const selector = text(raw.selector, ANNOTATION_LIMITS.selector);
  if (!selector) return null;
  const styles: Record<string, string> = {};
  if (isRecord(raw.styles)) {
    for (const [k, v] of Object.entries(raw.styles).slice(0, ANNOTATION_LIMITS.styles)) {
      const kept = typeof v === "string" ? measuredStyle(k, v, ANNOTATION_LIMITS.style) : null;
      if (kept !== null) styles[k] = kept;
    }
  }
  // A tag and a role are page-shaped tokens: kept whole and short, never cut to fit.
  const tag = typeof raw.tag === "string" && raw.tag.length <= ANNOTATION_LIMITS.tag ? raw.tag : "";
  return {
    selector,
    tag: TAG_FORM.test(tag) ? tag.toLowerCase() : "",
    role: typeof raw.role === "string" && ROLE_FORM.test(raw.role) ? raw.role : null,
    box: readRect(raw.box),
    snippet: text(raw.snippet, ANNOTATION_LIMITS.snippet),
    styles,
  };
}

export function readSource(raw: unknown): PageSource | null {
  if (!isRecord(raw)) return null;
  const file = text(raw.file, ANNOTATION_LIMITS.file);
  const line = finite(raw.line);
  const column = finite(raw.column);
  if (!file) return null;
  return {
    file,
    line: line && line > 0 ? Math.round(line) : null,
    column: column && column > 0 ? Math.round(column) : null,
  };
}

/** What the page gave for an annotation, read defensively: anything missing or malformed is left empty. */
export function readAnnotationPage(raw: unknown): AnnotationPage {
  const r = isRecord(raw) ? raw : {};
  const v = isRecord(r.viewport) ? r.viewport : {};
  return {
    kind: r.kind === "region" ? "region" : "elements",
    url: text(r.url, ANNOTATION_LIMITS.url),
    viewport: {
      width: finite(v.width) ?? 0,
      height: finite(v.height) ?? 0,
      dpr: finite(v.dpr) ?? 1,
      device: typeof v.device === "string" && v.device ? v.device.slice(0, ANNOTATION_LIMITS.device) : null,
    },
    elements: (Array.isArray(r.elements) ? r.elements : [])
      .slice(0, ANNOTATION_LIMITS.elements)
      .map(readElement)
      .filter((e): e is PageElement => e !== null),
    region: readRect(r.region),
    consoleErrors: (Array.isArray(r.consoleErrors) ? r.consoleErrors : [])
      .filter((e): e is string => typeof e === "string")
      .slice(-ANNOTATION_LIMITS.errors)
      .map((e) => e.slice(0, ANNOTATION_LIMITS.error)),
    source: readSource(r.source),
  };
}

const isNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= ANNOTATION_LIMITS.number;
const isPath = (v: unknown): v is string | null =>
  v === null || (typeof v === "string" && v.length > 0 && v.length <= ATTACHMENT_LIMITS.path);

/** The annotations sent with a message, or null when any is malformed: a send names each one exactly. */
export function readSentAnnotations(raw: unknown): SentAnnotation[] | null {
  if (!Array.isArray(raw) || raw.length > ANNOTATION_LIMITS.annotations) return null;
  const list: SentAnnotation[] = [];
  for (const a of raw) {
    if (!isRecord(a) || !isNumber(a.number) || typeof a.comment !== "string" || !isPath(a.screenshot)) return null;
    const comment = a.comment.slice(0, ANNOTATION_LIMITS.comment);
    list.push({ number: a.number, comment, screenshot: a.screenshot, page: readAnnotationPage(a.page) });
  }
  return list;
}

/** The summaries a chat event carries, or null when any is malformed. */
export function readSummaries(raw: unknown): AnnotationSummary[] | null {
  if (!Array.isArray(raw) || raw.length > ANNOTATION_LIMITS.annotations) return null;
  const read: AnnotationSummary[] = [];
  for (const s of raw as unknown[]) {
    if (
      !isRecord(s) ||
      !isNumber(s.number) ||
      typeof s.comment !== "string" ||
      typeof s.kind !== "string" ||
      typeof s.text !== "string" ||
      !isPath(s.screenshot)
    )
      return null;
    read.push({ number: s.number, comment: s.comment, kind: s.kind, text: s.text, screenshot: s.screenshot });
  }
  return read;
}

/** An element's kind as the chip names it, by its tag; a region is a region. */
const KINDS: Record<string, string> = {
  a: "link",
  button: "button",
  img: "image",
  svg: "image",
  picture: "image",
  input: "input",
  textarea: "text box",
  select: "select",
  p: "paragraph",
  li: "list item",
  ul: "list",
  ol: "list",
  nav: "navigation",
  label: "label",
  table: "table",
  form: "form",
};
export function elementKind(page: AnnotationPage): string {
  if (page.kind === "region") return "region";
  const tag = (page.elements[0]?.tag ?? "").toLowerCase();
  if (/^h[1-6]$/.test(tag)) return "heading";
  return KINDS[tag] ?? (tag || "element");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const entity = (_: string, name: string) => {
  if (name.startsWith("#x")) return String.fromCodePoint(Number.parseInt(name.slice(2), 16) || 0xfffd);
  if (name.startsWith("#")) return String.fromCodePoint(Number.parseInt(name.slice(1), 10) || 0xfffd);
  return ENTITIES[name] ?? `&${name};`;
};

/** The picked element's text, from its markup: tags dropped, entities read, on one line, cut to fit the chip. */
export function elementText(page: AnnotationPage): string {
  if (page.kind === "region") return "";
  const words = (page.elements[0]?.snippet ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/<[^>]*$/, " ")
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, entity)
    .replace(/\s+/g, " ")
    .trim();
  return words.length > ANNOTATION_LIMITS.text ? `${words.slice(0, ANNOTATION_LIMITS.text - 1)}…` : words;
}

export const summaryOf = (a: SentAnnotation): AnnotationSummary => ({
  number: a.number,
  comment: a.comment,
  kind: elementKind(a.page),
  text: elementText(a.page),
  screenshot: a.screenshot,
});
