import { useCallback, useEffect, useRef, useState } from "react";
import type { FeatraBridge } from "../../bridge.ts";
import { SAVE_FAILED_REASONS, saveFailedText, type AppSettings, type AppSettingsSave } from "../../settings.ts";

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
  /** Reads what is stored, for a save that threw instead of answering. */
  reload: () => Promise<A>;
}

export interface Saves {
  /** Why a change wasn't saved, or null. */
  error: string | null;
  save: <A>(change: SettingChange<A>) => Promise<void>;
  /** Forgets the error: the page now shows something else. Saves still running answer as before. */
  clear: () => void;
  /** Starts over on something else (another project): saves still running are ignored when they answer. */
  restart: () => void;
}

/**
 * Settings' saves (BUG-32). A change shows at once; once its save answers, the page shows what is stored, so a control
 * whose save failed goes back to the saved value, and says why until the next change. Only the latest change's answer
 * is shown: an earlier one landing late would put an older value back over it. A save that throws says so and puts
 * back what is stored.
 *
 * Errors: each save of app settings holds every change before it, so the latest answer alone says whether they are
 * saved. A `sticky` page saves one key at a time (a project's overrides), so a failure answering late still says so.
 */
export function useSaves({ sticky = false }: { sticky?: boolean } = {}): Saves {
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  /** The last change before `restart`: it and every change before it are ignored. */
  const since = useRef(0);
  const save = useCallback(
    async <A,>({ show, saving, stored, why, reload }: SettingChange<A>) => {
      const change = ++latest.current;
      const live = () => change > since.current;
      const last = () => live() && change === latest.current;
      setError(null);
      show();
      let answer: { stored: A; failed: string | null } | null;
      try {
        const a = await saving();
        answer = { stored: a, failed: why(a) || null };
      } catch {
        answer = null;
      }
      const failed = answer ? answer.failed : SAVE_FAILED_REASONS.unknown;
      if (sticky ? failed && live() : last()) setError(failed);
      if (!last()) return;
      if (answer) {
        stored(answer.stored);
        return;
      }
      try {
        const now = await reload();
        if (last()) stored(now);
      } catch {
        // Nothing more to show: the error already says the change wasn't saved.
      }
    },
    [sticky],
  );
  const clear = useCallback(() => setError(null), []);
  const restart = useCallback(() => {
    since.current = latest.current;
    setError(null);
  }, []);
  return { error, save, clear, restart };
}

export interface AppSaves {
  /** Why the latest change to app settings wasn't saved, or null. */
  error: string | null;
  /** Shows new app settings at once and saves them. */
  change: (next: AppSettings) => void;
  clear: () => void;
}

/**
 * The app settings' saves, kept by the App (BUG-32): one count of changes across every App page, so a save from one
 * page that answers after a change on another doesn't put its value back.
 */
export function useAppSaves(bridge: FeatraBridge, show: (app: AppSettings) => void): AppSaves {
  const { error, save, clear } = useSaves();
  const change = useCallback(
    (next: AppSettings) =>
      void save<AppSettingsSave>({
        show: () => show(next),
        saving: () => bridge.settings.saveApp(next),
        stored: (answer) => show(answer.app),
        why: (answer) => answer.error,
        reload: async () => ({ app: (await bridge.settings.load()).app, error: null }),
      }),
    [bridge, save, show],
  );
  return { error, change, clear };
}

/** Forgets the error when the page showing it goes. */
export function useClearOnLeave(clear: () => void) {
  useEffect(() => clear, [clear]);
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
