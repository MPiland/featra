/**
 * A story's or bug's hand-in (STORY-97, ADR 0067): the knowledge changes its session submits when the work is done.
 * Who may hand in for a card is `update_card`'s rule (`reportTarget`); what the changes do is work-format's
 * `planHandIn`. Only a card in its own worktree hands in, so nothing lands in the feature's checkout or the user's
 * folder. Under Edit this writes the changes into that worktree (so onto the story's branch), all or none, NOTES.md
 * created if missing; under Propose edits nothing is written yet. Either way the list is kept on the card, for the
 * Accept view (and, later, review: STORY-98, STORY-99). Nothing is committed: the agent commits with its work.
 */
import { randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";
import {
  ADR_DIR,
  ADR_INDEX,
  adrTitle,
  appliedIds,
  errorMessage,
  handInOf,
  isEntryFile,
  nextHandIn,
  parseHandIn,
  planHandIn,
  readKnowledgeTexts,
  reportCardError,
  serializeCard,
  withHandIn,
  type AdrFile,
  type EntryFile,
  type HandInInput,
  type HandInResult,
  type KnowledgePermission,
  type Reporter,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { fileIn, writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { REPORT_MESSAGES, reportTarget, type CardReportDeps } from "./card-report.ts";
import { writeAllOrNone, type PlannedWrite } from "./knowledge-write.ts";
import { nodeLogFs, type LogFs } from "./log-writer.ts";

export const HAND_IN_ERRORS = {
  kind: (id: string) => `${id} isn't a story or a bug: only they hand in knowledge.`,
  refused: (errors: string[]) => `Nothing handed in. ${errors.join(" ")}`,
  changed: (file: string) => `${file} changed while Featra wrote it: hand in again.`,
  noWorktree: (id: string) =>
    `${id} isn't in a worktree of its own, so its changes would land in the feature's checkout or the project's ` +
    "folder. Hand in from the card's worktree once it is started.",
} as const;

export interface KnowledgeHandInDeps extends Pick<CardReportDeps, "scan" | "leads"> {
  now: () => Date;
  /** The project's knowledge setting: Edit writes the changes, Propose edits keeps them for review. */
  knowledge: (dir: string) => Promise<KnowledgePermission>;
  /** The lane every card write goes through, shared with the reports and the card pane's edits. */
  lane?: CardLane;
  fs?: LogFs;
  /** The names of the files in a folder, none when it isn't there. */
  list?: (dir: string) => Promise<string[]>;
  newId?: () => string;
  /** Writes the card's file; atomically, by default. */
  writeCard?: (path: string, text: string) => Promise<void>;
}

const listDir = (dir: string) => readdir(dir).catch(() => [] as string[]);

/** Hands in knowledge for stories and bugs, through the card lane. */
export function createKnowledgeHandIn({
  scan,
  leads,
  now,
  knowledge,
  lane = createCardLane(),
  fs = nodeLogFs,
  list = listDir,
  newId = () => randomBytes(4).toString("hex"),
  writeCard = writeAtomic,
}: KnowledgeHandInDeps) {
  /** Each entry file's name in `root`: the one there whatever its case (context.md stays context.md), else Featra's. */
  async function entryNames(root: string): Promise<(file: EntryFile) => string> {
    const names = await list(root);
    return (file) =>
      names.includes(file) ? file : (names.find((n) => n.toLowerCase() === file.toLowerCase()) ?? file);
  }

  /** The project's ADRs, by their titles, and the ADR index's text. */
  async function adrsIn(root: string): Promise<{ adrs: AdrFile[]; index: string | null }> {
    const dir = fileIn(root, ADR_DIR);
    const names = (await list(dir)).filter((n) => /^\d{4}-.*\.md$/i.test(n));
    const adrs = await Promise.all(
      names.map(async (name) => {
        const text = await fs.read(fileIn(dir, name)).catch(() => null);
        return { name, title: text === null ? null : adrTitle(text) };
      }),
    );
    return { adrs, index: await fs.read(fileIn(dir, ADR_INDEX)).catch(() => null) };
  }

  async function handIn(
    dir: string,
    who: Reporter,
    session: string,
    input: HandInInput,
    cwd: string | undefined,
  ): Promise<HandInResult> {
    const { id, scan: found, found: owned, root } = await reportTarget({ scan, leads }, dir, who, input.card, cwd);
    const card = owned.owned.card;
    if (card.type !== "story" && card.type !== "bug") throw new ApiError(HAND_IN_ERRORS.kind(id));
    if (owned.owned.owner.kind !== "worktree") throw new ApiError(HAND_IN_ERRORS.noWorktree(id));
    const closed = reportCardError(card, found.collected.config);
    if (closed !== null) throw new ApiError(closed);
    const state = (await knowledge(dir)) === "edit" ? "written" : "pending";

    const names = await entryNames(root);
    const files = await readKnowledgeTexts((f) => fs.read(fileIn(root, names(f))));
    const { adrs, index } = await adrsIn(root);
    const before = handInOf(card);
    const plan = planHandIn(files, input.changes, {
      card: id,
      date: now().toISOString().slice(0, 10),
      session,
      newId,
      adrs,
      adrIndex: index,
      applied: appliedIds(before),
    });
    if (!plan.ok) throw new ApiError(HAND_IN_ERRORS.refused(plan.errors));

    const writes: PlannedWrite[] =
      state === "written"
        ? Object.entries(plan.texts).map(([path, text]) => {
            const name = isEntryFile(path) ? names(path) : path;
            const base = isEntryFile(path) ? files[path] : path === `${ADR_DIR}/${ADR_INDEX}` ? index : null;
            return { name, path: fileIn(root, name), text, base };
          })
        : [];
    const undo = await writeAllOrNone(fs, writes, HAND_IN_ERRORS.changed);

    const after = nextHandIn(before, state, plan.records);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      try {
        await writeCard(fileIn(root, owned.owned.path), serializeCard(withHandIn(card, after)));
      } catch (err) {
        await undo().catch(() => undefined);
        throw new ApiError(REPORT_MESSAGES.saveFailed(errorMessage(err)));
      }
      await scan(dir);
    }
    const written = writes.map((w) => w.name);
    return { card: id, state, files: written, kept: plan.kept.length, already: plan.already };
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
