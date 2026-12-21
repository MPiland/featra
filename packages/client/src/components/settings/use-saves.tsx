import { useCallback, useRef, useState } from "react";
import { saveFailedText } from "../../settings.ts";

/** One change on a Settings page, and how its save answers. */
export interface SettingChange<A> {
  /** Shows the change at once, before its save answers. */
  show: () => void;
  /** Saves it; the host answers with what is stored. */
  saving: () => Promise<A>;
  /** Shows what the answer says is stored: on a failed save, the value as it was. */
  stored: (answer: A) => void;
  /** Why the save failed, or nothing. */
  why: (answer: A) => string | null | undefined;
}

export interface Saves {
  /** Why the last change wasn't saved, or null. */
  error: string | null;
  save: <A>(change: SettingChange<A>) => Promise<void>;
  /** Forgets the error: the page now shows something else. */
  clear: () => void;
}

/**
 * A Settings page's saves (BUG-32). A change shows at once; once its save answers, the page shows what is stored, so a
 * control whose save failed goes back to the saved value, and says why until the next change. An answer that lands
 * after a later change has started doesn't put the earlier value back over it.
 */
export function useSaves(): Saves {
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const save = useCallback(async <A,>({ show, saving, stored, why }: SettingChange<A>) => {
    const change = ++latest.current;
    setError(null);
    show();
    const answer = await saving();
    if (change === latest.current) stored(answer);
    const failed = why(answer);
    if (failed) setError(failed);
  }, []);
  const clear = useCallback(() => setError(null), []);
  return { error, save, clear };
}

/** Says, over the page, why a change wasn't saved. */
export function SaveError({ error }: { error: string | null }) {
  return (
    error && (
      <p role="alert" className="setting-error">
        {saveFailedText(error)}
      </p>
    )
  );
}
