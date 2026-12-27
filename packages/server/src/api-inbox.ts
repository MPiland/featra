/**
 * The Inbox's watch (STORY-7), with what it tells beside the chats' requests: the features ready to test (STORY-93),
 * those whose Tester couldn't start (BUG-66), the finished work's knowledge to review (STORY-99) and what merges outside
 * Featra left (BUG-94), for one project or every open one. And the knowledge items' Approve and Dismiss, the user's clicks; without the knowledge inbox both are
 * refused.
 */
import {
  inboxParams,
  type Inbox,
  type KnowledgeItem,
  type OutsideItem,
  type ReadyItem,
  type StalledItem,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import type { Connection } from "./api-types.ts";
import type { ChatManager } from "./chat-manager.ts";
import type { KnowledgeInbox } from "./knowledge-inbox.ts";
import type { OutsideMerges } from "./outside-merges.ts";
import type { UatService } from "./uat-service.ts";

export interface InboxWatchDeps {
  chats: Pick<ChatManager, "ready" | "watchInbox">;
  allowed: Pick<AllowedProjects, "has">;
  allow: (dir: string) => string;
  uat?: Pick<UatService, "watch" | "watchStalled">;
  knowledge?: Pick<KnowledgeInbox, "watch">;
  outside?: Pick<OutsideMerges, "watch">;
}

/** A watch of items that each name their project: those the Inbox's watch shows, kept until `stop`. */
function follow<T extends { project: string }>(
  watch: ((listener: (items: T[]) => void) => { now: T[]; stop: () => void }) | undefined,
  mine: (items: readonly T[]) => T[],
  changed: () => void,
) {
  let kept: T[] = [];
  const w = watch?.((next) => {
    const now = mine(next);
    if (JSON.stringify(now) === JSON.stringify(kept)) return;
    kept = now;
    changed();
  });
  kept = mine(w?.now ?? []);
  return { kept: () => kept, stop: () => w?.stop() };
}

/** `inbox.watch`: the Inbox now, and an `inbox.list` push each time it changes until the watch `id` stops. */
export async function watchInbox(
  { chats, allowed, allow, uat, knowledge, outside }: InboxWatchDeps,
  params: unknown,
  id: number,
  connection: Connection,
): Promise<Inbox> {
  const p = inboxParams(params);
  if (!p) throw new ApiError("Expected { dir, waitMs }.");
  const dir = p.dir === undefined ? null : allow(p.dir);
  await chats.ready();
  // Chats of a project that is no longer open are closed with it, so one Inbox over every project never shows them.
  const open = (inbox: Inbox): Inbox =>
    dir === null ? { items: inbox.items.filter((i) => allowed.has(i.project ?? "")) } : inbox;
  const mine = <T extends { project: string }>(items: readonly T[]) =>
    items.filter((i) => (dir === null ? allowed.has(i.project) : i.project === dir));
  const now = (): Inbox => {
    const r = ready.kept();
    const s = stalled.kept();
    const k = known.kept();
    const o = left.kept();
    return {
      ...open(held),
      ...(r.length ? { ready: r } : {}),
      ...(s.length ? { stalled: s } : {}),
      ...(k.length ? { knowledge: k } : {}),
      ...(o.length ? { outside: o } : {}),
    };
  };
  const push = () => {
    if (dir === null || allowed.has(dir)) connection.push("inbox.list", id, now());
  };
  let held: Inbox = { items: [] };
  const ready = follow<ReadyItem>(
    uat &&
      ((listener) => {
        const w = uat.watch(listener);
        return { now: w.ready, stop: w.stop };
      }),
    mine,
    push,
  );
  const stalled = follow<StalledItem>(
    uat &&
      ((listener) => {
        const w = uat.watchStalled(listener);
        return { now: w.stalled, stop: w.stop };
      }),
    mine,
    push,
  );
  const known = follow<KnowledgeItem>(
    knowledge &&
      ((listener) => {
        const w = knowledge.watch(listener);
        return { now: w.items, stop: w.stop };
      }),
    mine,
    push,
  );
  const left = follow<OutsideItem>(
    outside &&
      ((listener) => {
        const w = outside.watch(listener, dir);
        return { now: w.items, stop: w.stop };
      }),
    mine,
    push,
  );
  const chatWatch = chats.watchInbox(dir, p.waitMs, (next) => {
    held = next;
    push();
  });
  held = chatWatch.inbox;
  connection.keep(id, () => {
    chatWatch.stop();
    ready.stop();
    stalled.stop();
    known.stop();
    left.stop();
  });
  return now();
}

/** `knowledge.approve` and `knowledge.dismiss` on card `[dir, id]`. */
export function knowledgeCall(
  knowledge: Pick<KnowledgeInbox, "approve" | "dismiss"> | undefined,
  method: "knowledge.approve" | "knowledge.dismiss",
  [dir, id]: [string, string],
  review: unknown,
) {
  if (!knowledge) throw new ApiError("Reviewing knowledge in the Inbox isn't available.");
  return method === "knowledge.approve" ? knowledge.approve(dir, id, review) : knowledge.dismiss(dir, id);
}
