import { useEffect, useState } from "react";

/** A section's view: the server's answer, with why a change was refused (`error`). */
interface Answer {
  error: string | null;
}

interface Loaded<V> {
  dir: string;
  /** What the section shows: the last good answer, a choice shown before its save answers, and a section error. */
  view: V;
  /** The last answer that wasn't a refusal: a refused save answers with an empty view, so it is never shown. */
  good: V;
}

export interface Section<V> {
  /** The folder's section, or null until it loads (or while another folder's loads). */
  view: V | null;
  /** Shows a choice at once, before its save answers. */
  show: (view: V) => void;
  /** A section-wide change (a choice, a switch, Confirm): a refusal puts back the last good view, with why over it. */
  change: (save: Promise<V>) => Promise<void>;
  /** A field's save: a refusal changes nothing in the section, and comes back for the field to show beside it. */
  saveField: (save: Promise<V>) => Promise<string | null>;
}

/**
 * Project settings' Checks, Proof and Pull requests sections (STORY-80): each loads its view for the folder, and keeps
 * its last good view when a save is refused. The bridge answers a refusal with an empty view and why (checks-bridge,
 * proof-bridge), which would blank every field and lose the text being typed (PR #107 review).
 */
export function useSection<B, V extends Answer>(
  bridge: B,
  dir: string,
  load: (bridge: B, dir: string) => Promise<V>,
): Section<V> {
  // The section is kept with the folder it was read from, so switching folders shows nothing until the new one loads.
  const [loaded, setLoaded] = useState<Loaded<V> | null>(null);

  useEffect(() => {
    let live = true;
    void load(bridge, dir).then((view) => {
      if (live) setLoaded({ dir, view, good: view });
    });
    return () => {
      live = false;
    };
  }, [bridge, dir, load]);

  /** Applies to this folder's section only: an answer that lands after a switch is dropped. */
  const update = (next: (now: Loaded<V>) => Loaded<V>) =>
    setLoaded((now) => (now && now.dir === dir ? next(now) : now));

  return {
    view: loaded && loaded.dir === dir ? loaded.view : null,
    show: (view) => update((now) => ({ ...now, view })),
    change: async (save) => {
      const answer = await save;
      update((now) =>
        answer.error ? { ...now, view: { ...now.good, error: answer.error } } : { ...now, view: answer, good: answer },
      );
    },
    saveField: async (save) => {
      const answer = await save;
      if (answer.error) return answer.error;
      // Only the field's own note changes: an error over the section stays until a section change answers.
      update((now) => ({ ...now, view: { ...answer, error: now.view.error }, good: answer }));
      return null;
    },
  };
}
