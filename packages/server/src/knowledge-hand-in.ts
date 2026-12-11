/**
 * A story's or bug's hand-in (STORY-97, ADR 0067): the knowledge changes its session submits when the work is done.
 * Who may hand in for a card is `update_card`'s rule (`reportTarget`); what the changes do is work-format's
 * `planHandIn`. Under Edit this writes them into the card's working copy (the story's worktree, so onto its branch),
 * NOTES.md created if missing; under Propose edits nothing is written yet. Either way the list is kept on the card, for
 * the Accept view (and, later, review: STORY-98, STORY-99). Nothing is committed: the agent commits with its work.
 */
import { randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";
import {
  ADR_DIR,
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
  type HandInInput,
  type HandInResult,
  type KnowledgePermission,
  type Reporter,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { fileIn, writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { REPORT_MESSAGES, reportTarget, type CardReportDeps } from "./card-report.ts";
import { nodeLogFs, type LogFs } from "./log-writer.ts";

export const HAND_IN_ERRORS = {
  kind: (id: string) => `${id} isn't a story or a bug: only they hand in knowledge.`,
  refused: (errors: string[]) => `Nothing handed in. ${errors.join(" ")}`,
  changed: (file: string) => `${file} changed while Featra wrote it: hand in again.`,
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
}: KnowledgeHandInDeps) {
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
    const closed = reportCardError(card, found.collected.config);
    if (closed !== null) throw new ApiError(closed);
    const state = (await knowledge(dir)) === "edit" ? "written" : "pending";

    const files = await readKnowledgeTexts((f) => fs.read(fileIn(root, f)));
    const plan = planHandIn(files, input.changes, {
      card: id,
      date: now().toISOString().slice(0, 10),
      session,
      newId,
      adrs: await list(fileIn(root, ADR_DIR)),
    });
    if (!plan.ok) throw new ApiError(HAND_IN_ERRORS.refused(plan.errors));

    const written = state === "written" ? Object.keys(plan.texts) : [];
    for (const path of written) {
      const base = isEntryFile(path) ? files[path] : null;
      const result = await fs.write(fileIn(root, path), plan.texts[path] ?? "", base);
      if (result === "changed") throw new ApiError(HAND_IN_ERRORS.changed(path));
    }

    const before = handInOf(card);
    const after = nextHandIn(before, state, plan.kept);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      try {
        await writeAtomic(fileIn(root, owned.owned.path), serializeCard(withHandIn(card, after)));
      } catch (err) {
        throw new ApiError(REPORT_MESSAGES.saveFailed(errorMessage(err)));
      }
      await scan(dir);
    }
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
