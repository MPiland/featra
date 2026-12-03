/**
 * The host's side of attaching files (STORY-84), as a fake: the system picker answers with files the test queued, and a
 * pasted or dropped file is "saved" in memory under the app's attachments, by the real request the window makes
 * (`attachRequests`) and work-format's real kind and save rules. What the desktop really writes is proved in
 * apps/desktop; what the server sends the agent, in packages/server.
 */
import {
  savable,
  sniffKind,
  SNIFF_BYTES,
  type AttachedFile,
  type AttachmentKind,
  type AttachmentRules,
} from "@featra/work-format/attachment-files";
import type { SentAttachment } from "@featra/work-format/attachment-block";
import { attachRequests, type AttachmentsBridge } from "../src/attachments-bridge.ts";

export interface AttachHost {
  /** What the chat's provider takes, as its adapter declares it. */
  rules: AttachmentRules;
  /** What the next system pickers answer with, in order; an empty queue is a cancelled picker. */
  picks?: AttachedFile[][];
  /** The host can't save: each call is refused with this. */
  error?: string;
}

/** Where the fake host saves attachments. */
export const ATTACH_DIR = "/data/attachments";

const dataUrl = (mime: string, bytes: Uint8Array) =>
  `data:${mime};base64,${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))}`;

export function fakeAttach(calls: string[], host: AttachHost) {
  const picks = [...(host.picks ?? [])];
  /** The pictures of the images saved, by path, for `chat.image`; and every saved file, by path. */
  const images = new Map<string, string>();
  const saved = new Map<string, SentAttachment>();
  let n = 0;
  const keep = (name: string, kind: AttachmentKind, bytes: number, data?: Uint8Array): AttachedFile => {
    if (!data || !savable(kind, bytes)) return { name, kind, bytes, path: null };
    n += 1;
    const path = `${ATTACH_DIR}/${String(n)}/${name}`;
    saved.set(path, { name, path, kind });
    const { mime } = sniffKind(data.subarray(0, SNIFF_BYTES));
    if (mime) images.set(path, dataUrl(mime, data));
    return { name, kind, bytes, path };
  };
  const bridge: AttachmentsBridge = {
    pick: async (fit) => {
      calls.push("attach.pick");
      if (fit) calls.push(`attach.fit:${JSON.stringify(fit)}`);
      if (host.error) throw new Error(host.error);
      const files = picks.shift() ?? [];
      for (const f of files) if (f.path) saved.set(f.path, { name: f.name, path: f.path, kind: f.kind });
      return files;
    },
    add: async (files, fit) => {
      calls.push(`attach.add:${files.map((f) => f.name).join(",")}`);
      if (fit) calls.push(`attach.fit:${JSON.stringify(fit)}`);
      if (host.error) throw new Error(host.error);
      // A pasted file has no path on disk; the fake reads every one by its bytes.
      const requests = await attachRequests(files, () => "");
      return requests.map((r) => {
        if ("data" in r) return keep(r.name, sniffKind(r.data.subarray(0, SNIFF_BYTES)).kind, r.data.length, r.data);
        if ("head" in r) return keep(r.name, sniffKind(r.head).kind, r.bytes);
        return keep(r.name, "other", 0);
      });
    },
  };
  return { bridge, images, saved };
}
