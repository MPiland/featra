import { useEffect, useState } from "react";
import type { ChatBridge } from "../../chats.ts";

/** Reads a sent screenshot as a picture to show; null when it can't be. */
export type LoadImage = (path: string) => Promise<string | null>;

const loaders = new WeakMap<ChatBridge, LoadImage>();

/**
 * The bridge's screenshot reader, read once a path (STORY-76): the thread shows a sent screenshot each time the chat
 * opens, and the file under a path never changes once saved. One that can't be read is tried again next time.
 */
export function sentImages(chats: ChatBridge): LoadImage {
  const known = loaders.get(chats);
  if (known) return known;
  const read = new Map<string, Promise<string | null>>();
  const load: LoadImage = (path) => {
    const cached = read.get(path);
    if (cached) return cached;
    const next = chats.image(path).then(
      (url) => {
        if (url === null) read.delete(path);
        return url;
      },
      () => {
        read.delete(path);
        return null;
      },
    );
    read.set(path, next);
    return next;
  };
  loaders.set(chats, load);
  return load;
}

/**
 * The picture of the image Featra saved at `path`, once `load` has read it: undefined until then, and null when it
 * can't be read (the file was swept, or the host has no reader), so the caller can show the file by its name instead.
 */
export function useSavedImage(path: string, load: LoadImage | undefined): string | null | undefined {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!load) return undefined;
    let live = true;
    void load(path).then((url) => {
      if (live) setSrc(url);
    });
    return () => {
      live = false;
    };
  }, [path, load]);
  return load ? src : null;
}
