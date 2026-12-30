/**
 * "Mark done anyway" (BUG-133, ADR 0076): the user finishes a story they accepted that is merged, but isn't Verified as
 * its checks failed or can't run any more. Its card offers it only when that is known: not while they run, nor while
 * GitHub or where they run couldn't be read. A click reads it again first, and when CI has passed meanwhile the story
 * becomes Verified and Done as any other. Only the window's API reaches this: no agent's tool does, and Featra never
 * does it by itself. While the story's folder outlived the merge, it is written as an Accept is then (BUG-136): the
 * folder's card joined with the one on the feature's branch, there first and then in the folder.
 */
import { readFile } from "node:fs/promises";
import {
  checksFailedLast,
  checksWhere,
  doneAnywayMessage,
  doneStage,
  errorMessage,
  MARK_DONE_MESSAGES,
  markDoneRefusal,
  markedDoneAnyway,
  offerMarkDone,
  parseCard,
  serializeCard,
  toIso,
  whyUnverified,
  type Card,
  type CardView,
  type ChecksWhere,
  type OwnedCard,
  type ProjectConfig,
  type PrChecks,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { awayFor, fileIn, ownedIn, writeAtomic } from "./card-actions.ts";
import type { CardLane } from "./card-lane.ts";
import { recordEvidence, recordOnBranch } from "./check-evidence.ts";
import type { CheckSettings } from "./check-settings.ts";
import { locationKey } from "./collect.ts";
import { readPrAt, type GithubPrDeps } from "./github-prs.ts";
import { cardTip, joinedCard, keptAfterMerge, writeKept } from "./kept-folder.ts";
import { createMergeGit } from "./merge-git.ts";
import { ciRead } from "./pr-ci.ts";
import type { StoryPrs } from "./story-prs.ts";
import type { WorkChecks } from "./work-checks.ts";
import type { Scan } from "./work-scan.ts";

export interface MarkDoneDeps extends GithubPrDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan it decides on, which throws why the project can't be read (BUG-115). */
  read: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  lane: CardLane;
  settings: Pick<CheckSettings, "github">;
  checks: Pick<WorkChecks, "checksFor">;
  prs: Pick<StoryPrs, "verdictOf">;
  /** Sends `dir`'s cards to the window again. */
  repush: (dir: string) => void;
  log: (message: string) => void;
  /** How a card reaches disk. Default: atomically. */
  write?: (file: string, text: string) => Promise<void>;
}

/** How often a mark is tried again when the feature's branch moved, or was checked out, while it was written. */
const TRIES = 3;

export function createMarkDone(deps: MarkDoneDeps) {
  const { scan: scanDir, read, now, lane, settings, checks, prs, repush, log, write = writeAtomic } = deps;
  const git = createMergeGit(deps.gitCommand);
  /** Where each project's checks run by default, as last found. */
  const places = new Map<string, ChecksWhere | null>();
  let closed = false;

  /** Stops a mark that waited while Featra closed: a scan now would open the project's index again. */
  function goOn(id: string) {
    if (closed) throw new ApiError(MARK_DONE_MESSAGES.closing(id));
  }

  /** Finds out where `dir`'s checks run, and shows its cards again when that is news. */
  async function learn(dir: string, config: ProjectConfig) {
    const where = checksWhere(config, await settings.github(dir));
    if (places.get(dir) === where) return;
    places.set(dir, where);
    repush(dir);
  }

  /** Why the story of `owned` isn't Verified, its checks being over; null while they may still pass. */
  const whyOf = (dir: string, { card, owner }: OwnedCard, where: ChecksWhere | null, verdict?: PrChecks | null) =>
    whyUnverified({
      where,
      hasPr: card.pr !== null,
      verdict,
      checks: checks.checksFor(dir, card.id),
      folder: owner.kind === "worktree",
      failedLast: checksFailedLast(card),
    });

  /** The story as it is now with its config; throws why it can't be marked done. */
  async function fresh(dir: string, id: string) {
    const scan = await read(dir);
    const found = ownedIn(scan, id);
    const config = scan?.collected.config;
    const why =
      awayFor(scan, id) ?? (config ? markDoneRefusal(found?.owned.card, id, config) : MARK_DONE_MESSAGES.gone);
    if (why !== null) throw new ApiError(why);
    if (!scan || !found || !config || found.owned.ownerUnread) throw new ApiError(MARK_DONE_MESSAGES.readOnly);
    return { scan, config, ...found };
  }

  /** Why the story isn't Verified, as read just now, or null when CI's pass was read and recorded instead. */
  async function reason(dir: string, id: string): Promise<string | null> {
    const { owned, config } = await fresh(dir, id);
    const { card } = owned;
    const where = checksWhere(config, await settings.github(dir));
    goOn(id);
    if (where === null) throw new ApiError(MARK_DONE_MESSAGES.unknown(id));
    if (where === "local" || card.pr === null) {
      const why = whyOf(dir, owned, where);
      if (why !== null) return why;
      const running = checks.checksFor(dir, id)?.running === true;
      throw new ApiError(running ? MARK_DONE_MESSAGES.running(id) : MARK_DONE_MESSAGES.notOver(id));
    }
    const pr = await readPrAt(dir, card.pr, deps);
    const ci = pr && (await ciRead(dir, card, pr, undefined, deps));
    goOn(id);
    if (ci?.outcome.passed === true) {
      const readAt = pr?.status.state === "merged" ? null : undefined;
      if (!(await recordEvidence({ ...deps, git }, dir, id, ci.outcome, readAt)))
        throw new ApiError(MARK_DONE_MESSAGES.moved(id));
      return null;
    }
    const why = whyOf(dir, owned, where, ci?.verdict);
    if (why !== null) return why;
    throw new ApiError(ci?.verdict === "pending" ? MARK_DONE_MESSAGES.running(id) : MARK_DONE_MESSAGES.unread(id));
  }

  /**
   * Writes `change` of the card of `owned` to that copy: in its checkout, or as a commit of the card alone on its
   * feature's branch where no checkout has it. False when it can't be, "again" when the branch moved meanwhile.
   */
  async function writeOwn(
    scan: Scan,
    owned: OwnedCard,
    change: (card: Card) => Card | null,
  ): Promise<boolean | "again"> {
    const root = scan.collected.roots.get(locationKey(owned.owner));
    if (root) {
      const file = fileIn(root, owned.path);
      const next = change(parseCard(await readFile(file, "utf8")));
      if (next) await write(file, serializeCard(next));
      return next !== null;
    }
    return owned.owner.kind === "feature" ? recordOnBranch(git, scan, owned, change, doneAnywayMessage) : false;
  }

  /**
   * Writes `change` of the card in `file`, the folder that outlived the merge, joined with the one on the branch of
   * `landed`, there first: so an Accept only that folder has gets there too, and what was committed there stays. One that
   * is Done there already, as `file` couldn't be written then, gets there as it is. As `writeOwn` answers.
   */
  async function writeBoth(
    scan: Scan,
    landed: OwnedCard,
    file: string,
    change: (card: Card) => Card | null,
    isDone: (card: Card) => boolean,
  ) {
    const { id } = landed.card;
    const here = parseCard(await readFile(file, "utf8"));
    if (change(here) === null) return false;
    const at = await cardTip(git, scan, landed, MARK_DONE_MESSAGES);
    const card = await joinedCard(git, at, here, MARK_DONE_MESSAGES);
    const next = isDone(card) ? card : change(card);
    if (next === null) return false;
    const text = serializeCard(next);
    const input = { path: at.path, text, message: doneAnywayMessage(id) };
    const made = await git.commitCardOn(at.top, at.branch, input, { parent: at.tip });
    if (made !== "made" && made !== "same") return "again";
    await writeKept(file, text, MARK_DONE_MESSAGES.savedInFeature(id), write);
    return true;
  }

  return {
    /** `view` of a story of `scan` with Mark done anyway offered, when its checks are known to be over without a pass. */
    decorate(dir: string, scan: Scan | null, view: CardView | null): CardView | null {
      const owned = view && ownedIn(scan, view.id)?.owned;
      if (!scan || !owned || owned.ownerUnread || awayFor(scan, owned.card.id) !== null) return view;
      const { config } = scan.collected;
      if (markDoneRefusal(owned.card, owned.card.id, config) !== null) return view;
      if (config.checksWhere === null)
        void learn(dir, config).catch((err: unknown) =>
          log(`Where the checks of ${dir} run couldn't be told: ${errorMessage(err)}`),
        );
      const { id, pr } = owned.card;
      const verdict = pr === null ? undefined : prs.verdictOf(dir, id, pr);
      const why = whyOf(dir, owned, config.checksWhere ?? places.get(dir) ?? null, verdict);
      return why === null ? view : offerMarkDone(view, why);
    },

    /** The user's own decision: story `id` is Done though it isn't Verified, which its history says with why. */
    async mark(dir: string, id: string): Promise<null> {
      // Outside the lane, as it asks GitHub.
      const why = await reason(dir, id);
      if (why !== null)
        await lane.exclusive(async () => {
          for (let i = 0; i < TRIES; i++) {
            goOn(id);
            const { scan, owned, root, config } = await fresh(dir, id);
            const kept = keptAfterMerge({ owned, root });
            const at = toIso(now());
            const change = (card: Card) =>
              markDoneRefusal(card, id, config) === null ? markedDoneAnyway(card, config, why, at) : null;
            const made = kept
              ? await writeBoth(scan, kept.landed, kept.file, change, (card) => card.status === doneStage(config))
              : await writeOwn(scan, owned, change);
            if (made === true) return;
            if (made === false) throw new ApiError(MARK_DONE_MESSAGES.readOnly);
          }
          throw new ApiError(MARK_DONE_MESSAGES.moved(id));
        });
      if (!closed) await scanDir(dir);
      return null;
    },

    /** A mark still waiting for GitHub then stops. */
    close: () => void (closed = true),
  };
}

export type MarkDone = ReturnType<typeof createMarkDone>;
