import { createContext, use, useState, type RefObject } from "react";
import { DICTATION_COPY, type DictationBridge } from "../../dictation.ts";
import { MicIcon } from "../icons.tsx";
import { Button } from "../controls/Button.tsx";

/** The host's dictation (STORY-85, ADR 0059), for every composer: none where the OS has no dictation. */
export const DictationContext = createContext<DictationBridge | undefined>(undefined);

/** The mic's line, and how many times it has been shown, so each click shows it anew. */
export interface ShownHint {
  text: string;
  shown: number;
}

/**
 * The composer's mic: a click puts the cursor back in the box, where it was, then starts the OS's dictation there
 * where the OS lets an app, and shows the OS's line: how to start it, or where to turn it on if it didn't start. The OS
 * types the words in at the cursor; nothing is sent until Send. The line goes once the text changes, or with Send.
 */
export function useDictation(field: RefObject<HTMLTextAreaElement | null>) {
  const host = use(DictationContext);
  const [hint, setHint] = useState<ShownHint | null>(null);
  return {
    available: host !== undefined,
    hint,
    clear: () => setHint(null),
    dictate: () => {
      if (!host) return;
      field.current?.focus();
      if (host.way.kind === "start") host.start();
      const text = host.way.hint;
      setHint((was) => ({ text, shown: (was?.shown ?? 0) + 1 }));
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
 * The mic's one line beside it, read out as it appears. A polite live region, not a `status`: the chat's status is its
 * own warning, and the line is no second one beside it. Each showing puts in a new node, so a second click reads it
 * out again; its title holds it whole where a narrow box cuts it short.
 */
export function DictationHint({ hint }: { hint: ShownHint | null }) {
  return (
    <span className="composer-hint" aria-live="polite" title={hint?.text}>
      {hint && <span key={hint.shown}>{hint.text}</span>}
    </span>
  );
}
