import { useCallback, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { errorMessage } from "@featra/work-format/guards";
import { ATTACHMENT_COPY, type AttachedFile, type AttachmentRules } from "@featra/work-format/attachment-files";
import type { ComposerDraft, DraftFile } from "../../annotation-draft.ts";
import type { AttachmentsBridge } from "../../attachments-bridge.ts";
import { CloseIcon, FileIcon, PlusIcon } from "../icons.tsx";
import { Button } from "../controls/Button.tsx";
import { attachFiles, withoutFile } from "./composer-attach.ts";
import { useSavedImage, type LoadImage } from "./sent-images.ts";
import { Thumb } from "./Thumb.tsx";

/** What a composer needs to attach files (STORY-84): the host that saves them, the provider's rules, and a reader. */
export interface ComposerAttach {
  bridge: AttachmentsBridge;
  rules: AttachmentRules;
  load: LoadImage;
}

type SetDraft = (update: (now: ComposerDraft) => ComposerDraft) => void;

/**
 * Attaching files in a composer: with + (the system picker), by pasting, or by dropping them on it. Each file the
 * provider takes joins the draft; why each other one doesn't is kept, to show before Send, until the next attach.
 */
export function useComposerFiles(attach: ComposerAttach | undefined, draft: ComposerDraft, setDraft: SetDraft) {
  const [refused, setRefused] = useState<string[]>([]);
  const latest = useRef(draft);
  useLayoutEffect(() => {
    latest.current = draft;
  });

  const take = useCallback(
    async (saving: () => Promise<AttachedFile[]>) => {
      if (!attach) return;
      let added: AttachedFile[];
      try {
        added = await saving();
      } catch (err) {
        setRefused([errorMessage(err)]);
        return;
      }
      const { draft: next, refused: why } = attachFiles(latest.current, added, attach.rules);
      setRefused(why);
      const files = next.files ?? [];
      if (files.length !== (latest.current.files?.length ?? 0)) setDraft((now) => ({ ...now, files }));
    },
    [attach, setDraft],
  );

  return {
    refused,
    clearRefused: () => setRefused([]),
    pick: () => void take(() => (attach ? attach.bridge.pick() : Promise.resolve([]))),
    remove: (path: string) => setDraft((now) => withoutFile(now, path)),
    /** Paste: files on the clipboard are attached; anything else pastes as usual. */
    onPaste: (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData.files);
      if (!attach || !files.length) return;
      e.preventDefault();
      void take(() => attach.bridge.add(files));
    },
    onDragOver: (e: DragEvent) => {
      if (!attach || !e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDrop: (e: DragEvent) => {
      const files = Array.from(e.dataTransfer.files);
      if (!attach || !files.length) return;
      e.preventDefault();
      void take(() => attach.bridge.add(files));
    },
  };
}

/** + at the left of the composer's foot: attach files from the system picker. */
export function AttachButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="composer-attach"
      tipAt="above"
      icon={<PlusIcon />}
      label={ATTACHMENT_COPY.attach}
      onClick={onClick}
    />
  );
}

/** An attached image's thumbnail, read from where Featra saved it; nothing while it can't be. */
export function SavedThumb({ path, alt, load }: { path: string; alt: string; load: LoadImage }) {
  const src = useSavedImage(path, load);
  return src ? <Thumb src={src} alt={alt} /> : null;
}

/** The files attached to the draft, each a chip above the text: a thumbnail for an image, its name, and Remove. */
export function AttachmentChips(props: {
  files: readonly DraftFile[];
  load: LoadImage;
  onRemove: (path: string) => void;
}) {
  const { files, load, onRemove } = props;
  if (!files.length) return null;
  return (
    <ul className="composer-files" aria-label={ATTACHMENT_COPY.attachments}>
      {files.map((f) => (
        <li key={f.path} className="file-chip" data-kind={f.kind}>
          {f.kind === "image" ? <SavedThumb path={f.path} alt="" load={load} /> : <FileIcon />}
          <span className="file-chip-name" title={f.name}>
            {f.name}
          </span>
          <Button
            variant="ghost"
            size="sm"
            tipAt="above"
            icon={<CloseIcon />}
            label={ATTACHMENT_COPY.remove(f.name)}
            onClick={() => onRemove(f.path)}
          />
        </li>
      ))}
    </ul>
  );
}
