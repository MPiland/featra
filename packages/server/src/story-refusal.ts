/**
 * Why a story's merge doesn't happen (STORY-12, STORY-60): its own refusals, which stand until another commit, and the
 * waits on its PR, which pass without one. story-merge.ts throws them; auto-merge.ts sorts them.
 */
import { MERGE_FOR_AGENT, MERGE_MESSAGES, MERGE_RETRYING } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { FoundPr } from "./github-prs.ts";
import { BaseWait, FolderWait, GithubWait } from "./merge-route.ts";

/**
 * Auto-merge's try of a story held since it was picked (STORY-61): a race, not the story's own failure, so it is
 * neither recorded on the card nor told to the Dev Lead. Its `kind` says so to whoever sorts merge errors.
 */
export class HeldRefusal extends ApiError {
  readonly kind = "held";
}

/** What about the story, at the commit it is at, refused its merge (STORY-60). */
export type StoryRefusalKind =
  | "conflict"
  | "conflictUnknown"
  | "dirty"
  | "github"
  | "prClosed"
  | "prElsewhere"
  | "noPr";

/**
 * A merge refused for the story's own reason at its commit: a conflict, work left uncommitted, or its PR (none, closed,
 * or GitHub refusing it). Auto-merge records these and tells the Dev Lead; any other refusal is a race or a passing
 * failure, which it looks at again later.
 */
export class StoryRefusal extends ApiError {
  readonly kind: StoryRefusalKind;
  /** Why, as the story's card records it: the message, or for GitHub only its own reason (`githubReason`). */
  readonly reason: string;
  override readonly forAgent: string | null;
  constructor(message: string, kind: StoryRefusalKind, reason = message, forAgent: string | null = null) {
    super(message);
    this.kind = kind;
    this.reason = reason;
    this.forAgent = forAgent;
  }
}

/** Story `id`'s merge waits for `what`, said to a click and to a merge Featra tries again itself. */
export const waits = (what: Exclude<keyof typeof MERGE_RETRYING, "prBase" | "prQueued" | "incomplete">, id: string) =>
  new GithubWait(MERGE_MESSAGES[what](id), MERGE_RETRYING[what](id));

/** Why story `id`'s PR, which isn't merged, can't merge into `into`: closed, or its base isn't known or isn't `into`. */
export function prStops(id: string, pr: FoundPr, into: string): ApiError | null {
  if (pr.status.state === "closed") return new StoryRefusal(MERGE_MESSAGES.prClosed(id), "prClosed");
  const { base } = pr;
  if (base === undefined) return waits("prUnread", id);
  if (base === into) return null;
  const said = (m: { prBase: typeof MERGE_MESSAGES.prBase }) => m.prBase(id, base, into);
  return new BaseWait(said(MERGE_MESSAGES), said(MERGE_RETRYING), said(MERGE_FOR_AGENT));
}

/** The wait for files of the story's commit that its folder doesn't have (BUG-118). One that lasts is put on its card. */
export class IncompleteWait extends FolderWait {}

/** Story `id`'s folder is without `files` of its commit: it waits, as the folder may be only partly back (BUG-118). */
export const incomplete = (id: string, files: string[]) =>
  new IncompleteWait(
    MERGE_MESSAGES.incomplete(id, files),
    MERGE_MESSAGES.incompleteAgent(id, files),
    MERGE_RETRYING.incomplete(id),
  );
