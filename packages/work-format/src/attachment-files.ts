/**
 * Files the user attaches to a message (STORY-84, ADR 0058): what kind each one is, read from its first bytes rather
 * than its name; what its provider takes (`AttachmentRules`, which each adapter declares); and the short reason one is
 * refused before Send. Pure and light, so the window, the desktop and the server check a file the same way.
 */
import { normalizeImageFit, type ImageFit } from "./image-fit.ts";
import { isRecord } from "./utils/guards.ts";

/** What an attached file is: an image the agent can see, a PDF or text it can read, or anything else. */
export type AttachmentKind = "image" | "pdf" | "text" | "other";
export const ATTACHMENT_KINDS: readonly AttachmentKind[] = ["image", "pdf", "text", "other"];

/** The image types a message carries as images: those the Messages API takes (and every agent Featra runs). */
export type ImageMime = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

/** How many bytes of a file's start `sniffKind` needs: enough to tell text from binary. */
export const SNIFF_BYTES = 8192;

/**
 * Featra's own bound on one attached file, whatever its provider: the desktop copies nothing larger into the app's
 * data folder, and the window sends no more of a larger one than its start. Set to the most any provider Featra runs
 * takes; a provider's rules may take less, never more, and each adapter declares its own sizes in its `AttachmentRules`.
 */
export const FEATRA_FILE_MAX_BYTES = 32 * 1024 * 1024;

/** Whether the desktop saves a file for the composer: one of a kind some provider reads, within Featra's bound. */
export const savable = (kind: AttachmentKind, bytes: number) => kind !== "other" && bytes <= FEATRA_FILE_MAX_BYTES;

const starts = (head: Uint8Array, bytes: readonly number[], at = 0) =>
  head.length >= at + bytes.length && bytes.every((b, i) => head[at + i] === b);
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

/** A file's kind and, for an image, its type, from its first bytes (`SNIFF_BYTES` of them, or all of a shorter file). */
export function sniffKind(head: Uint8Array): { kind: AttachmentKind; mime?: ImageMime } {
  if (starts(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: "image", mime: "image/png" };
  if (starts(head, [0xff, 0xd8, 0xff])) return { kind: "image", mime: "image/jpeg" };
  if (starts(head, ascii("GIF87a")) || starts(head, ascii("GIF89a"))) return { kind: "image", mime: "image/gif" };
  if (starts(head, ascii("RIFF")) && starts(head, ascii("WEBP"), 8)) return { kind: "image", mime: "image/webp" };
  if (starts(head, ascii("%PDF-"))) return { kind: "pdf" };
  return head.includes(0) ? { kind: "other" } : { kind: "text" };
}

const u16be = (b: Uint8Array, at: number) => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
const u16le = (b: Uint8Array, at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
const u24le = (b: Uint8Array, at: number) => u16le(b, at) | ((b[at + 2] ?? 0) << 16);
const u32be = (b: Uint8Array, at: number) => u16be(b, at) * 0x10000 + u16be(b, at + 2);

/** A JPEG's size, from its first start-of-frame marker; null when there is none in `b`. */
function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  let at = 2;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1] ?? 0;
    // SOF0 to SOF15, apart from DHT (C4), JPG (C8) and DAC (CC), carry the frame's size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { height: u16be(b, at + 5), width: u16be(b, at + 7) };
    at += 2 + u16be(b, at + 2);
  }
  return null;
}

/** A WebP's size, from its VP8, VP8L or VP8X chunk. */
function webpSize(b: Uint8Array): { width: number; height: number } | null {
  const chunk = String.fromCharCode(...b.subarray(12, 16));
  if (chunk === "VP8 " && b.length >= 30) return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  if (chunk === "VP8L" && b.length >= 25) {
    const bits = u16le(b, 21) | (u16le(b, 23) << 16);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X" && b.length >= 30) return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  return null;
}

/** An image's size in pixels, read from its header; null when `bytes` don't hold it. */
export function imageSize(bytes: Uint8Array, mime: ImageMime): { width: number; height: number } | null {
  const size = (() => {
    switch (mime) {
      case "image/png":
        return bytes.length >= 24 ? { width: u32be(bytes, 16), height: u32be(bytes, 20) } : null;
      case "image/gif":
        return bytes.length >= 10 ? { width: u16le(bytes, 6), height: u16le(bytes, 8) } : null;
      case "image/jpeg":
        return jpegSize(bytes);
      case "image/webp":
        return webpSize(bytes);
      default:
        return null;
    }
  })();
  return size && size.width > 0 && size.height > 0 ? size : null;
}

/**
 * What a chat's provider takes as attachments (STORY-84), as its adapter declares it: the name it is refused under,
 * and for each kind it can read, the most bytes one file of that kind may have. A kind it doesn't list is refused.
 */
export interface AttachmentRules {
  agent: string;
  kinds: Partial<Record<Exclude<AttachmentKind, "other">, number>>;
  /** The most an image may be to go as an image; a larger one goes as a copy scaled down to fit. None: as it is. */
  image?: ImageFit;
}

/** Rules read from the socket, or null. */
export function normalizeAttachmentRules(raw: unknown): AttachmentRules | null {
  if (!isRecord(raw) || typeof raw.agent !== "string" || !raw.agent || !isRecord(raw.kinds)) return null;
  const kinds: AttachmentRules["kinds"] = {};
  for (const kind of ["image", "pdf", "text"] as const) {
    const max = raw.kinds[kind];
    if (typeof max === "number" && Number.isFinite(max) && max > 0) kinds[kind] = max;
  }
  const image = normalizeImageFit(raw.image);
  return image ? { agent: raw.agent, kinds, image } : { agent: raw.agent, kinds };
}

/** A size as the refusal says it: "32 MB", "512 KB". */
export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${String(Math.round((n / (1024 * 1024)) * 10) / 10)} MB`;
  if (n >= 1024) return `${String(Math.round(n / 1024))} KB`;
  return `${String(n)} bytes`;
}

export const ATTACHMENT_COPY = {
  attach: "Attach files",
  remove: (name: string) => `Remove ${name}`,
  attachments: "Attachments",
  images: "Images",
  open: (name: string) => `Open ${name}`,
  kind: (name: string, agent: string) => `${name}: ${agent} can't read this kind of file.`,
  size: (name: string, max: number, agent: string) => `${name} is over ${formatBytes(max)}, the most ${agent} takes.`,
  count: (max: number) => `A message takes up to ${String(max)} files.`,
  failed: (name: string) => `${name} couldn't be attached.`,
  outside: "An attached file isn't one Featra saved.",
  gone: (name: string) => `${name} is no longer available. Remove it and attach it again.`,
  unsupported: "This chat's agent takes no attachments.",
} as const;

/** Why `rules` refuse a file before Send, in a short line; null when its provider takes it. */
export function attachmentRefusal(
  file: { name: string; kind: AttachmentKind; bytes: number },
  rules: AttachmentRules,
): string | null {
  const max = file.kind === "other" ? undefined : rules.kinds[file.kind];
  if (max === undefined) return ATTACHMENT_COPY.kind(file.name, rules.agent);
  const most = Math.min(max, FEATRA_FILE_MAX_BYTES);
  return file.bytes > most ? ATTACHMENT_COPY.size(file.name, most, rules.agent) : null;
}

/**
 * A file the desktop saved for the composer (STORY-84): its name, kind and size, and where it is saved. `path` is null
 * when it wasn't saved: larger than any provider takes, of a kind none reads, or (`failed`) unreadable.
 */
export interface AttachedFile {
  name: string;
  kind: AttachmentKind;
  bytes: number;
  path: string | null;
  failed?: true;
}

/** The names Windows keeps for devices, whatever their extension or case: "CON", "aux.txt", "com1.log". */
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\s*)$/i;

/**
 * A file's name as Featra saves it: its last part, without control or format characters (a right-to-left override
 * can disguise "exe.txt" as "txt.exe") or those a file system refuses, and a device name Windows keeps prefixed with
 * "_"; "file" when none is left.
 */
export function safeFileName(name: string): string {
  const last = name.split(/[\\/]/).pop() ?? "";
  const kept = Array.from(last)
    .filter((c) => c.charCodeAt(0) >= 32 && c !== "\u007f" && !/\p{Cf}/u.test(c) && !'<>:"|?*'.includes(c))
    .join("");
  const clean = Array.from(kept.replace(/^[.\s]+|[.\s]+$/g, ""))
    .slice(0, 200)
    .join("");
  if (!clean) return "file";
  return RESERVED.test(clean.split(".")[0] ?? "") ? `_${clean}` : clean;
}

/** Saved files read from the desktop; each that isn't one is left out. */
export function readAttachedFiles(raw: unknown): AttachedFile[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).flatMap((f): AttachedFile[] => {
    if (!isRecord(f) || typeof f.name !== "string" || !f.name || typeof f.bytes !== "number") return [];
    const kind = ATTACHMENT_KINDS.find((k) => k === f.kind);
    const path = typeof f.path === "string" && f.path ? f.path : null;
    if (!kind) return [];
    return [{ name: f.name, kind, bytes: f.bytes, path, ...(f.failed === true ? { failed: true as const } : {}) }];
  });
}
