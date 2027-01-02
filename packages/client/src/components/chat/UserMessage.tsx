import { useState } from "react";
import type { AnnotationSummary } from "@featra/work-format/annotations";
import { ATTACHMENT_COPY } from "@featra/work-format/attachment-files";
import type { SentAttachment } from "@featra/work-format/attachment-block";
import type { LineComment } from "@featra/work-format/line-comments";
import { SEND_COPY } from "../../annotation-send.ts";
import { commentRow } from "../../line-comment-draft.ts";
import { ShownParts } from "../MoreDetails.tsx";
import { FileIcon } from "../icons.tsx";
import { ImageViewer } from "../ImageViewer.tsx";
import { AnnotationChip, COMMENT_WORDS } from "./AnnotationChip.tsx";
import { SavedThumb } from "./ComposerFiles.tsx";
import { useSavedImage, type LoadImage } from "./sent-images.ts";
import { Thumb } from "./Thumb.tsx";

export type { LoadImage };

/** A file sent with the message, by its name. */
function FileChip({ name }: { name: string }) {
  return (
    <span className="file-chip" title={name}>
      <FileIcon />
      <span className="file-chip-name">{name}</span>
    </span>
  );
}

/**
 * An image sent with the message: its thumbnail opens it larger, over the app (STORY-84). One that can't be read any
 * more (swept after a week) shows as a file, by its name.
 */
function SentImage({ file, load }: { file: SentAttachment; load: LoadImage }) {
  const src = useSavedImage(file.path, load);
  const [open, setOpen] = useState(false);
  if (src === null) return <FileChip name={file.name} />;
  if (!src) return null;
  return (
    <>
      <button
        type="button"
        className="sent-image"
        data-control="thumb"
        aria-label={ATTACHMENT_COPY.open(file.name)}
        onClick={() => setOpen(true)}
      >
        <Thumb src={src} alt="" />
      </button>
      {open && <ImageViewer title={file.name} src={src} alt={file.name} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * The files sent with the message (STORY-84): its images first, on a row of their own, as thumbnails that open larger;
 * then its other files, by name, on the next. Both line up at the message's end.
 */
function SentFiles({ files, load }: { files: readonly SentAttachment[]; load: LoadImage }) {
  const images = files.filter((f) => f.kind === "image");
  const others = files.filter((f) => f.kind !== "image");
  return (
    <>
      {images.length > 0 && (
        <ul className="chat-user-files" data-row="images" aria-label={ATTACHMENT_COPY.images}>
          {images.map((f) => (
            <li key={f.path} data-kind={f.kind}>
              <SentImage file={f} load={load} />
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <ul className="chat-user-files" aria-label={ATTACHMENT_COPY.attachments}>
          {others.map((f) => (
            <li key={f.path} data-kind={f.kind}>
              <FileChip name={f.name} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * The user's message in the thread (STORY-76, STORY-84): what they typed, the files attached to it, then the
 * screenshots of the annotations sent with it and their chip, whose card is read-only, then the same for its comments
 * on changed lines (STORY-101). The details the agent was given are never shown as text. A story's notice comes this
 * way too: machine detail is left out of it, with Details (STORY-81).
 */
export function UserMessage(props: {
  text: string;
  annotations?: readonly AnnotationSummary[];
  attachments?: readonly SentAttachment[];
  comments?: readonly LineComment[];
  load: LoadImage;
}) {
  const { text, annotations = [], attachments = [], comments = [], load } = props;
  const shots = annotations.flatMap((a) => (a.screenshot ? [{ n: a.number, path: a.screenshot }] : []));
  if (!annotations.length && !attachments.length && !comments.length) {
    return (
      <div className="chat-msg user">
        <ShownParts text={text} />
      </div>
    );
  }
  return (
    <div className="chat-user">
      {text.trim() && (
        <div className="chat-msg user">
          <ShownParts text={text} />
        </div>
      )}
      {attachments.length > 0 && <SentFiles files={attachments} load={load} />}
      {shots.length > 0 && (
        <ul className="chat-user-shots" aria-label={SEND_COPY.screenshots}>
          {shots.map((s) => (
            <li key={s.path}>
              <SavedThumb path={s.path} alt={SEND_COPY.shot(s.n)} load={load} />
            </li>
          ))}
        </ul>
      )}
      {annotations.length > 0 && <AnnotationChip rows={annotations} />}
      <AnnotationChip rows={comments.map((c, i) => commentRow(c, i))} words={COMMENT_WORDS} />
    </div>
  );
}
