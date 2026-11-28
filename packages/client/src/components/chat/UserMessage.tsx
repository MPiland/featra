import { useEffect, useState } from "react";
import type { AnnotationSummary } from "@featra/work-format/annotations";
import { SEND_COPY } from "../../annotation-send.ts";
import { AnnotationChip } from "./AnnotationChip.tsx";

/** Reads a sent screenshot as a picture to show; null when it can't be. */
export type LoadImage = (path: string) => Promise<string | null>;

/** A screenshot sent with the message, read from the app's attachments when it shows; nothing while it can't be. */
function SentShot({ n, path, load }: { n: number; path: string; load: LoadImage }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void load(path).then((url) => {
      if (live) setSrc(url);
    });
    return () => {
      live = false;
    };
  }, [path, load]);
  return src ? <img src={src} alt={SEND_COPY.shot(n)} /> : null;
}

/**
 * The user's message in the thread (STORY-76): what they typed, then the screenshots of the annotations sent with it
 * and their chip, whose card is read-only. The details the agent was given are never shown as text.
 */
export function UserMessage(props: { text: string; annotations?: readonly AnnotationSummary[]; load: LoadImage }) {
  const { text, annotations = [], load } = props;
  const shots = annotations.flatMap((a) => (a.screenshot ? [{ n: a.number, path: a.screenshot }] : []));
  if (!annotations.length) return <div className="chat-msg user">{text}</div>;
  return (
    <div className="chat-user">
      {text.trim() && <div className="chat-msg user">{text}</div>}
      {shots.length > 0 && (
        <ul className="chat-user-shots" aria-label={SEND_COPY.screenshots}>
          {shots.map((s) => (
            <li key={s.path}>
              <SentShot n={s.n} path={s.path} load={load} />
            </li>
          ))}
        </ul>
      )}
      <AnnotationChip rows={annotations} />
    </div>
  );
}
