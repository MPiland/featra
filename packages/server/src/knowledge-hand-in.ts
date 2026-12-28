/**
 * A story's or bug's hand-in (STORY-97, ADR 0067): the knowledge changes its session submits when the work is done.
 * Who may hand in for a card is `update_card`'s rule (`reportCard`); what the changes do is work-format's `planHandIn`.
 * Nothing ever lands in the user's folder or another checkout: a card in its own worktree writes there (so onto its
 * branch, and the agent commits with its work), all or none; a card on a branch nobody has checked out (a bug filed on
 * a feature, say) gets one commit on that branch, made by plumbing, with the files and the card or nothing. A card on
 * a branch that is checked out is refused. Under Propose edits and Read only no file changes. Either way the list is
 * kept on the card, for the Accept view and review at Accept (STORY-98), or for the Inbox once the work is finished
 * (Read only, or Propose edits with acceptance off: STORY-99).
 */
import { randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";
import {
  appliedIds,
  handedIn,
  handInOf,
  nextHandIn,
  parseHandIn,
  planHandIn,
  readOnlyReason,
  reportCardError,
  serializeCard,
  type HandInInput,
  type HandInResult,
  type HandInState,
  type KnowledgePermission,
  type Reporter,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { fileIn, writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { REPORT_MESSAGES, reportCard, type CardReportDeps } from "./card-report.ts";
import { locationKey } from "./collect.ts";
import type { runGit } from "./git-run.ts";
import { diskCopy, readKnowledge, treeCopy } from "./knowledge-copy.ts";
import { writeAllOrNone, type PlannedWrite } from "./knowledge-write.ts";
import { nodeLogFs, type LogFs } from "./log-writer.ts";
import { createMergeGit } from "./merge-git.ts";
import { plainError } from "./plain-error.ts";
import { samePath } from "./same-path.ts";

export const HAND_IN_ERRORS = {
  kind: (id: string) => `${id} isn't a story or a bug: only they hand in knowledge.`,
  refused: (errors: string[]) => `Nothing handed in. ${errors.join(" ")}`,
  changed: (file: string) => `${file} changed while Featra wrote it: hand in again.`,
  outside: (file: string) =>
    `${file} is a link to a file that isn't one of the project's knowledge files. Nothing handed in.`,
  checkedOut: (id: string, branch: string, path: string) =>
    `${id} is on ${branch}, which is checked out at ${path}, and Featra doesn't write a hand-in into a checkout. ` +
    `Switch that folder to another branch, or start ${id} in a worktree of its own, then hand in again.`,
  bugCheckedOut: (id: string, branch: string, path: string) =>
    `${id} is on ${branch}, which is checked out at ${path}, and Featra doesn't write a hand-in into a checkout. ` +
    `Switch that folder to another branch, then hand in again.`,
  bugOnBase: (id: string, branch: string) =>
    `${id} is on ${branch}, which the project's own folder has checked out. Featra doesn't write a hand-in there, ` +
    `and a bug has no worktree of its own to take one, so nothing was handed in.`,
  noBranch: (branch: string) => `The branch ${branch} is gone, so nothing was handed in.`,
  moved: (branch: string) => `The branch ${branch} changed while Featra wrote the hand-in: hand in again.`,
} as const;

/**
 * The refusal for a card whose branch is checked out at `path`: a story may start in a worktree of its own; a bug never
 * does, so it may only have that folder switched, and not at all when it is the project's own folder on the base branch.
 */
function checkedOutError(id: string, bug: boolean, projectFolder: boolean, branch: string, path: string): string {
  if (!bug) return HAND_IN_ERRORS.checkedOut(id, branch, path);
  return projectFolder ? HAND_IN_ERRORS.bugOnBase(id, branch) : HAND_IN_ERRORS.bugCheckedOut(id, branch, path);
}

/**
 * Where a hand-in's changes go under the project's knowledge setting: written under Edit; reviewed at Accept under
 * Propose edits with acceptance on; else, once the work is finished, in the Inbox (STORY-99, ADR 0067).
 */
export function handInState(knowledge: KnowledgePermission, requireAccept: boolean): HandInState {
  if (knowledge === "edit") return "written";
  return knowledge === "propose" && requireAccept ? "pending" : "inbox";
}

/** The hand-in's commit, on a branch nobody has checked out. */
export const handInMessage = (id: string) => `${id}: knowledge handed in`;

export interface KnowledgeHandInDeps extends Pick<CardReportDeps, "scan" | "read" | "leads"> {
  now: () => Date;
  /** The project's knowledge setting: Edit writes the changes, Propose edits and Read only keep them for review. */
  knowledge: (dir: string) => Promise<KnowledgePermission>;
  /** The lane every card write goes through, shared with the reports and the card pane's edits. */
  lane?: CardLane;
  fs?: LogFs;
  /** The names of the files in a folder, none when it isn't there. */
  list?: (dir: string) => Promise<string[]>;
  newId?: () => string;
  /** Writes the card's file; atomically, by default. */
  writeCard?: (path: string, text: string) => Promise<void>;
  gitCommand?: string;
  /** The platform's git, which a test may stand in for. */
  gitRun?: typeof runGit;
}

const listDir = (dir: string) => readdir(dir).catch(() => [] as string[]);

/** What a hand-in commits onto a branch: the card, and the files written with it. */
interface BranchHandIn {
  id: string;
  path: string;
  text: string;
  writes: PlannedWrite[];
  /** The refusal when the branch turns out to be checked out at a path. */
  refusal: (path: string) => string;
}

/** Hands in knowledge for stories and bugs, through the card lane. */
export function createKnowledgeHandIn({
  scan,
  read: readDir = scan,
  leads,
  now,
  knowledge,
  lane = createCardLane(),
  fs = nodeLogFs,
  list = listDir,
  newId = () => randomBytes(4).toString("hex"),
  writeCard = writeAtomic,
  gitCommand,
  gitRun,
}: KnowledgeHandInDeps) {
  const git = createMergeGit(gitCommand, gitRun);

  async function handIn(
    dir: string,
    who: Reporter,
    session: string,
    input: HandInInput,
    cwd: string | undefined,
  ): Promise<HandInResult> {
    const { id, scan: found, found: owned } = await reportCard({ scan: readDir, leads }, dir, who, input.card, cwd);
    const { card, owner, path: cardPath } = owned.owned;
    if (card.type !== "story" && card.type !== "bug") throw new ApiError(HAND_IN_ERRORS.kind(id));
    const closed = reportCardError(card, found.collected.config);
    if (closed !== null) throw new ApiError(closed);

    // Where it lands: the card's own worktree, or else a commit on its branch, which no checkout may have.
    const top = found.collected.paths.top;
    const branch = owner.kind === "main" ? found.collected.git.baseBranch : owner.branch;
    const root = owner.kind === "worktree" ? owned.root : null;
    const noCopy = readOnlyReason(owned.owned, true, found.collected.git.baseBranch);
    if (noCopy !== null || (owner.kind === "worktree" && !root)) throw new ApiError(REPORT_MESSAGES.noCopy(id));
    const refusal = (path: string) =>
      checkedOutError(id, card.type === "bug", owner.kind === "main" && samePath(path, top), branch, path);
    let at: { root: string } | { commit: string };
    if (root) at = { root };
    else {
      const checkout = owned.root ?? (await git.checkoutOf(top, branch));
      if (checkout) throw new ApiError(refusal(checkout));
      const parent = found.collected.heads.get(locationKey(owner));
      if (!parent) throw new ApiError(REPORT_MESSAGES.noCopy(id));
      at = { commit: parent };
    }

    const state = handInState(await knowledge(dir), found.collected.config.requireAccept);
    const copy =
      "root" in at ? diskCopy(at.root, (f) => fs.read(f), list) : treeCopy(git, top, at.commit, HAND_IN_ERRORS.outside);
    const read = await readKnowledge(copy);
    const before = handInOf(card);
    const plan = planHandIn(read.files, input.changes, {
      card: id,
      date: now().toISOString().slice(0, 10),
      session,
      newId,
      adrs: read.adrs,
      adrIndex: read.index,
      applied: appliedIds(before),
    });
    if (!plan.ok) throw new ApiError(HAND_IN_ERRORS.refused(plan.errors));

    const writes: PlannedWrite[] =
      state === "written"
        ? Object.entries(plan.texts).map(([planned, text]) => {
            const file = read.place(planned);
            return { name: file.path, path: root ? fileIn(root, file.path) : file.path, text, base: file.base };
          })
        : [];
    // A commit can't write under a link it has: refused before anything is made.
    for (const w of writes) await copy.guard?.(w.path);
    const after = nextHandIn(before, state, plan.records, session);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      const text = serializeCard(handedIn(card, after, now().toISOString()));
      if ("root" in at) await writeIn(at.root, cardPath, text, writes);
      else await commitOn(top, branch, at.commit, { id, path: cardPath, text, writes, refusal });
      await scan(dir);
    }
    return { card: id, state, files: writes.map((w) => w.name), kept: plan.kept.length, already: plan.already };
  }

  /** Writes the files into the worktree at `root`, then the card; all or none. */
  async function writeIn(root: string, cardPath: string, text: string, writes: PlannedWrite[]) {
    const undo = await writeAllOrNone(fs, root, writes, HAND_IN_ERRORS);
    try {
      await writeCard(fileIn(root, cardPath), text);
    } catch (err) {
      await undo().catch(() => undefined);
      const why = plainError(err);
      throw new ApiError(REPORT_MESSAGES.saveFailed(why.message), why.detail);
    }
  }

  /** One commit on `branch`, on the commit the scan read: the files and the card, or nothing. */
  async function commitOn(
    top: string,
    branch: string,
    parent: string,
    { id, path, text, writes, refusal }: BranchHandIn,
  ) {
    const files = writes.map((w) => ({ path: w.path, text: w.text }));
    const input = { path, text, message: handInMessage(id), files };
    const done = await git.commitCardOn(top, branch, input, { parent, bare: true });
    if (done === "missing") throw new ApiError(HAND_IN_ERRORS.noBranch(branch));
    if (done === "moved" || done === "busy") throw new ApiError(HAND_IN_ERRORS.moved(branch));
    if (done === "checkedOut") {
      throw new ApiError(refusal((await git.checkoutOf(top, branch)) ?? branch));
    }
  }

  return {
    /**
     * Hands in `params` for the chat `who` (labelled `session` in the entries, working in `cwd`): checked, then applied
     * in the card lane, so no other write to the card gets between.
     */
    async handIn(dir: string, who: Reporter, session: string, params: unknown, cwd?: string) {
      const input = parseHandIn(params);
      if (!input.ok) throw new ApiError(input.error);
      return lane.exclusive(() => handIn(dir, who, session, input.value, cwd));
    },
  };
}

export type KnowledgeHandIn = ReturnType<typeof createKnowledgeHandIn>;
