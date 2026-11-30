/**
 * STORY-76: the annotations and images the chat-images tests send (chat-images.test.ts, chat-images-attach.test.ts).
 */
import type { SentAnnotation } from "@featra/work-format/annotations";
import type { ImageAttachment } from "../src/provider.ts";

/** An image as read from the attachments folder, ten pixels a side unless `over` says otherwise. */
export const image = (name: string, over: Partial<ImageAttachment> = {}): ImageAttachment => ({
  name,
  path: `/data/attachments/s/${name}`,
  mime: "image/png",
  bytes: 10,
  width: 10,
  height: 10,
  data: "AAAA",
  ...over,
});

/** Annotation `number` made on `url`, with the page's text a heading and a console error. */
export const sentOn = (number: number, url: string, screenshot: string | null): SentAnnotation => ({
  number,
  comment: `Fix ${number}`,
  screenshot,
  page: {
    kind: "elements",
    url,
    viewport: { width: 800, height: 600, dpr: 1, device: null },
    elements: [{ selector: "#buy", tag: "h2", role: null, box: null, snippet: "<h2>Plans</h2>", styles: {} }],
    region: null,
    consoleErrors: ["Boom"],
    source: null,
  },
});
/** Annotation `n` made on the user's own dev server. */
export const local = (n: number, shot: string | null = `/data/attachments/s/${n}.png`) =>
  sentOn(n, "http://localhost:5173/?q=1", shot);
/** The JSON of each fenced block in `text`, in order. */
export const fences = (text: string) =>
  [...text.matchAll(/^(`{3,})json\n([\s\S]*?)\n\1$/gm)].map(
    (m) => JSON.parse(m[2] ?? "") as { annotations: { number: number; screenshot: unknown }[] },
  );
