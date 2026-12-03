import { createContext, use, useState, type RefObject } from "react";
import { DICTATION_COPY, type DictationBridge } from "../../dictation.ts";
import { MicIcon } from "../icons.tsx";
import { Button } from "../controls/Button.tsx";

/** The host's dictation (STORY-85, ADR 0059), for every composer: none where the OS has no dictation. */
export const DictationContext = createContext<DictationBridge | undefined>(undefined);

/**
 * The composer's mic: a click puts the cursor back in the box, where it was, then starts the OS's dictation there, or,
 * where the OS doesn't let an app start it, shows the line saying how. The OS types the words in at the cursor; nothing
 * is sent until Send. The line goes once the text changes, or with Send.
 */
export function useDictation(field: RefObject<HTMLTextAreaElement | null>) {
  const host = use(DictationContext);
  const [hint, setHint] = useState<string | null>(null);
  return {
    available: host !== undefined,
    hint,
    clear: () => setHint(null),
    dictate: () => {
      if (!host) return;
      field.current?.focus();
      if (host.way.kind === "start") host.start();
      else setHint(host.way.hint);
    },
  };
}

/** The mic, before Send in the box's end slot: an icon button whose name is its tooltip. */
export function DictateButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="composer-dictate"
      tipAt="above"
      icon={<MicIcon />}
      label={DICTATION_COPY.dictate}
      onClick={onClick}
    />
  );
}

/**
 * How to start dictating here, in one short line beside the mic, read out as it appears. A polite live region, not a
 * `status`: the chat's status is its own warning, and the line is no second one beside it.
 */
export function DictationHint({ hint }: { hint: string | null }) {
  return (
    <span className="composer-hint" aria-live="polite">
      {hint}
    </span>
  );
}
