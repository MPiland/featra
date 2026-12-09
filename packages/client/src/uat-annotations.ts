/**
 * Annotations in a UAT run's preview (STORY-96, ADR 0065): each belongs to the scenario that was open when it was made,
 * and goes with that scenario's Fail or with feedback left while it is open, never with another's. The pane's list is
 * the main process's (ADR 0048); the run only keeps which scenario each one in it belongs to.
 */
import type { SentAnnotation } from "@featra/work-format/annotations";
import { runOf, type Scenario } from "@featra/work-format/uat";
import { draftAnnotations, sentAnnotations } from "./annotation-draft.ts";
import type { TakenAnnotations } from "./annotations.ts";

/** Which scenario each annotation in the pane belongs to, by its id: a scenario's key, or null when none was open. */
export type Owners = ReadonlyMap<string, string | null>;

/** What names a scenario in the run: its run and its title. */
export const scenarioKey = (s: Pick<Scenario, "title" | "run">): string => `${runOf(s)}\u0000${s.title}`;

/**
 * The owners once the pane's list holds `ids`: one new to it belongs to the scenario `open` now, one removed is
 * forgotten, and the rest keep the scenario they were made in, whichever is open now.
 */
export function tracked(owners: Owners, ids: readonly string[], open: string | null): Map<string, string | null> {
  return new Map(ids.map((id) => [id, owners.has(id) ? (owners.get(id) ?? null) : open]));
}

/** What a Fail or feedback takes from the pane: the annotations' ids, in the pane's order, and the first one's number. */
export interface Attach {
  ids: string[];
  first: number;
}

/** What was taken before for a call that didn't go: sent again with the next, before any taken then. */
export interface Numbered {
  /** The run's highest annotation number on its failures so far. */
  highest: number;
  /** The annotations taken for the call before, which didn't go. */
  held: readonly SentAnnotation[];
}

/**
 * What goes with a Fail of the scenario `open`, or with feedback left while it is open: the annotations made while it
 * was open, in the pane's order (`ids`). Feedback with no scenario open takes those made with none open; a Fail always
 * has one. A Fail's annotations number on past the run's `highest`, as all its failures go to the Dev Lead in one
 * message; feedback is a message of its own, numbered from 1. Either numbers on past what it `held` from a call that
 * didn't go.
 */
export function attachFor(
  owners: Owners,
  ids: readonly string[],
  kind: "fail" | "feedback",
  open: string | null,
  { highest, held }: Numbered,
): Attach {
  const before = Math.max(0, ...held.map((a) => a.number));
  const first = (kind === "fail" ? Math.max(highest, before) : before) + 1;
  if (kind === "fail" && open === null) return { ids: [], first };
  return { ids: ids.filter((id) => owners.has(id) && owners.get(id) === open), first };
}
/** Annotations taken from the pane as a run's call sends them: numbered on from `first`, each shot by its path. */
export const sentOf = (taken: TakenAnnotations, first: number): SentAnnotation[] =>
  sentAnnotations({ text: "", annotations: draftAnnotations(taken, first) });
