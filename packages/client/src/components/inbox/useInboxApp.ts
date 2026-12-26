import { waitMs } from "@featra/work-format/inbox";
import type { FeatraBridge } from "../../bridge.ts";
import { useProjectNeeds } from "../useProjectNeeds.ts";
import { useInbox, useNotifications } from "./useInbox.ts";
import { useOpenChatIn } from "./useOpenChatIn.ts";

/**
 * The app's Inbox (STORY-7): the waiting requests of every open project, their notifications, and opening a chat; and
 * what each project needs from the user, for the project switcher (STORY-66). `view` is the Inbox view's lists.
 */
export function useInboxApp(
  bridge: FeatraBridge,
  inboxWaitMinutes: number,
  projectDir: string | null,
  switchTo: (dir: string) => void,
  openChat: (chat: string) => void,
) {
  const openChatIn = useOpenChatIn(projectDir, switchTo, openChat);
  const inbox = useInbox(bridge.inbox, projectDir !== null, waitMs(inboxWaitMinutes));
  useNotifications(bridge.inbox, bridge.notifications, projectDir !== null, openChatIn);
  const needs = useProjectNeeds(bridge.needs);
  const ready = inbox.ready ?? [];
  const stalled = inbox.stalled ?? [];
  const knowledge = inbox.knowledge ?? [];
  const outside = inbox.outside ?? [];
  // What the Inbox view lists, and acts on (STORY-99: finished work's knowledge; BUG-66: a Tester's Try again;
  // BUG-94: what a merge on GitHub left), and how many that is.
  const view = {
    items: inbox.items,
    ready,
    stalled,
    onTryStart: bridge.work.writeScenarios,
    knowledge,
    knowledgeActions: bridge.inbox,
    outside,
    onDismissOutside: bridge.inbox.dismissOutside,
  };
  const count = inbox.items.length + ready.length + stalled.length + knowledge.length + outside.length;
  return { view, count, openChatIn, needs };
}
