/**
 * Calls of one kind in a row read as one line (STORY-81): three Reads that finished are "Read 3 files", one click from
 * each call's own row. Only calls that are over and went well fold: one that waits on the user, failed, was denied or
 * never finished keeps its own row, so nothing that needs the user is hidden.
 */
import type { ChatItem } from "./chat-state.ts";
import { groupLabel, toolLabel } from "./tool-label.ts";

type ToolItem = Extract<ChatItem, { kind: "tool" }>;

/** A run of finished calls of one kind, shown as one line. */
export interface ToolRun {
  kind: "tools";
  key: string;
  label: string;
  items: ToolItem[];
}

export type ShownItem = ChatItem | ToolRun;

/** The group a finished, successful call folds into; undefined for any other item. */
function groupOf(item: ChatItem): string | undefined {
  if (item.kind !== "tool" || item.question || item.approval?.status === "pending") return undefined;
  if (item.denied || item.stopped || item.cancelled || !item.result || item.result.isError) return undefined;
  return toolLabel(item.name, item.input).group;
}

/** The items as shown: each run of two or more finished calls of one group becomes one `ToolRun`. */
export function foldToolRuns(items: readonly ChatItem[]): ShownItem[] {
  const out: ShownItem[] = [];
  let run: ToolItem[] = [];
  let group: string | undefined;
  const flush = () => {
    const first = run[0];
    if (first && run.length > 1 && group) {
      out.push({ kind: "tools", key: `run-${first.key}`, label: groupLabel(group, run.length), items: run });
    } else out.push(...run);
    run = [];
  };
  for (const item of items) {
    const g = groupOf(item);
    if (g !== undefined && g === group && item.kind === "tool") {
      run.push(item);
      continue;
    }
    flush();
    group = g;
    if (g !== undefined && item.kind === "tool") run = [item];
    else out.push(item);
  }
  flush();
  return out;
}
