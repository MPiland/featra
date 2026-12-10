import {
  askedParams,
  assertNever,
  CHAT_MESSAGES,
  chatAnswerParams,
  chatApproveParams,
  chatConfigureParams,
  chatParams,
  chatSendParams,
  chatSnapshot,
  chatStartParams,
  chatUndoParams,
  inboxParams,
  newChatRoles,
  type Inbox,
  type NeedsList,
  type ReadyItem,
  type ServerMethod,
  type ServerMethods,
} from "@featra/work-format";
import { ATTACHMENT_LIMITS } from "@featra/work-format/attachments";
import { isRecord } from "@featra/work-format/guards";
import type { AllowedProjects } from "./allowed-projects.ts";
import type { AgentBridge } from "./agent-bridge.ts";
import { ApiError } from "./api-error.ts";
import { readFiles, type SentFile } from "./chat-files.ts";
import { readAttachments, readImage } from "./chat-images.ts";
import type { ChatManager } from "./chat-manager.ts";
import type { AttachmentRules } from "@featra/work-format/attachment-files";
import type { ImageAttachment, ImageLimits } from "./provider.ts";
import type { RoleRegistry } from "./role-registry.ts";
import type { Connection } from "./api.ts";
import type { UatService } from "./uat-service.ts";

const NEEDS_UNAVAILABLE = "Project needs aren't available.";

/**
 * The methods about chats, the Inbox and what each project needs: a session's own requests, answered apart from the
 * project and card ones.
 */
export type ChatApiMethod = Extract<ServerMethod, `chat.${string}` | `inbox.${string}` | "needs.watch">;

export interface ChatApiDeps {
  chats: ChatManager;
  roles: RoleRegistry;
  allowed: AllowedProjects;
  /** Takes back what an agent logged; without it there is nothing to take back. */
  agents?: Pick<AgentBridge, "undo" | "browserTools">;
  /** Throws unless `dir` is an open project. */
  allow: (dir: string) => string;
  /** The open project a request's `{ dir }` names. */
  project: (params: unknown) => string;
  /** Why the story takes no message from the user now (STORY-12, STORY-58): it is merging or being abandoned, so its session is about to end. Null when it does. */
  busy?: (dir: string, id: string) => string | null;
  /** Watches what every open project needs (STORY-66). Without it `needs.watch` is refused. */
  needs?: (listener: (needs: NeedsList) => void) => Promise<{ needs: NeedsList; stop: () => void }>;
  /**
   * The features ready to test (STORY-93), told in the Inbox beside the requests; and whether a project has UAT on, which
   * New chat offers the Tester with. Without it the Tester isn't offered.
   */
  uat?: Pick<UatService, "watch" | "on">;
  /** Reads the images a message is sent with (STORY-76), from the attachments folder; by default the temp folder's. */
  images?: (paths: readonly string[], takes: ImageLimits | undefined) => Promise<ImageAttachment[]>;
  /** A sent screenshot as a data URL for the thread (STORY-76), from the attachments folder; by default the temp folder's. */
  image?: (path: string) => Promise<string | null>;
  /** Reads the files a message is sent with (STORY-84), from the attachments folder; by default the temp folder's. */
  files?: (
    paths: readonly string[],
    rules: AttachmentRules | undefined,
    takes: ImageLimits | undefined,
  ) => Promise<SentFile[]>;
}

export function createChatApi({
  chats,
  roles,
  allowed,
  agents,
  allow,
  project,
  busy = () => null,
  needs,
  uat,
  images = (paths, takes) => readAttachments(undefined, paths, takes),
  image = (path) => readImage(undefined, path),
  files = (paths, rules, takes) => readFiles(undefined, paths, rules, takes),
}: ChatApiDeps) {
  /** A chat in an open project, by the `{ id }` its method was sent. */
  const chat = (params: unknown): string => {
    const p = chatParams(params);
    if (!p) throw new ApiError("Expected { id }.");
    const dir = chats.dirOf(p.id);
    if (dir === null) throw new ApiError(CHAT_MESSAGES.noChat);
    allow(dir);
    return p.id;
  };

  return async (
    method: ChatApiMethod,
    params: unknown,
    id: number,
    connection: Connection,
  ): Promise<ServerMethods[ChatApiMethod]["result"]> => {
    switch (method) {
      case "chat.roles": {
        const dir = project(params);
        return newChatRoles(await roles.list(dir), (await uat?.on(dir)) === true);
      }
      case "chat.start": {
        const p = chatStartParams(params);
        if (!p) throw new ApiError("Expected { dir, role, card? }.");
        return { id: await chats.start(allow(p.dir), p.role, p.card) };
      }
      case "chat.watch": {
        const chatId = chat(params);
        await chats.open(chatId);
        const dir = chats.dirOf(chatId) ?? "";
        const { events, mode, note, stop } = chats.watch(chatId, (event) => {
          // A project closed since: say nothing more about it (its chats end with it, in services).
          if (allowed.has(dir)) connection.push("chat.event", id, event);
        });
        connection.keep(id, stop);
        return chatSnapshot(events, mode, note);
      }
      case "chat.controls":
        return chats.controls(chat(params));
      case "chat.configure": {
        const p = chatConfigureParams(params);
        if (!p) throw new ApiError("Expected { id, change }.");
        return chats.configure(chat(params), p.change);
      }
      case "chat.send": {
        const p = chatSendParams(params);
        if (!p) throw new ApiError("Expected { id, text, annotations?, attachments? }.");
        const chatId = chat(params);
        await chats.open(chatId);
        const story = chats.info(chatId)?.storyId;
        const ending = story ? busy(chats.dirOf(chatId) ?? "", story) : null;
        if (ending !== null) throw new ApiError(ending);
        const sent = p.annotations ?? [];
        const shots = sent.flatMap((a) => (a.screenshot === null ? [] : [a.screenshot]));
        const takes = chats.imageLimits(chatId);
        const attached = await files(p.attachments ?? [], chats.attachmentRules(chatId), takes);
        chats.send(chatId, p.text, await images(shots, takes), sent, attached);
        return null;
      }
      case "chat.image": {
        const path = isRecord(params) ? params.path : undefined;
        if (typeof path !== "string" || !path || path.length > ATTACHMENT_LIMITS.path)
          throw new ApiError("Expected { path }.");
        return image(path);
      }
      case "chat.stop":
        await chats.stop(chat(params));
        return null;
      case "chat.archive":
        chats.archive(chat(params));
        return null;
      case "chat.approve": {
        const p = chatApproveParams(params);
        if (!p) throw new ApiError("Expected { id, tool, choice, reason? }.");
        chats.approve(chat(params), p.tool, p.answer);
        return null;
      }
      case "chat.answer": {
        const p = chatAnswerParams(params);
        if (!p) throw new ApiError("Expected { id, tool, answers }.");
        chats.answer(chat(params), p.tool, p.answers);
        return null;
      }
      case "chat.undoLog": {
        const p = chatUndoParams(params);
        if (!p) throw new ApiError("Expected { id, entry }.");
        if (!agents) throw new ApiError(CHAT_MESSAGES.noEntry);
        await agents.undo(chat(params), p.entry);
        return null;
      }
      case "chat.browserTools": {
        const on = isRecord(params) ? params.on : undefined;
        if (on !== undefined && typeof on !== "boolean") throw new ApiError("Expected { id, on? }.");
        return agents ? agents.browserTools(chat(params), on) : { on: false };
      }
      case "chat.list": {
        const dir = project(params);
        await chats.ready();
        const providers = await chats.providers();
        // Each push looks for the providers again, so one installed or removed while the app runs shows. Only the
        // newest push is sent: a slower lookup for an older one must not overwrite it.
        let latest = 0;
        const { chats: now, stop } = chats.watchList(dir, (next) => {
          const mine = ++latest;
          void chats.providers().then((found) => {
            if (mine === latest && allowed.has(dir))
              connection.push("chat.list", id, { providers: found, chats: next });
          });
        });
        connection.keep(id, () => {
          latest = -1; // a lookup still running when the watch ends sends nothing
          stop();
        });
        return { providers, chats: now };
      }
      case "chat.working": {
        await chats.ready();
        const { count, stop } = chats.watchWorking((next) => connection.push("chat.working", id, { count: next }));
        connection.keep(id, stop);
        return { count };
      }
      case "inbox.watch": {
        const p = inboxParams(params);
        if (!p) throw new ApiError("Expected { dir, waitMs }.");
        const dir = p.dir === undefined ? null : allow(p.dir);
        await chats.ready();
        // Chats of a project that is no longer open are closed with it, so one Inbox over every project never shows them.
        const open = (inbox: Inbox): Inbox =>
          dir === null ? { items: inbox.items.filter((i) => allowed.has(i.project ?? "")) } : inbox;
        // Features ready to test (STORY-93) are told beside the requests, for this project or every open one.
        const mine = (items: readonly ReadyItem[]) =>
          items.filter((i) => (dir === null ? allowed.has(i.project) : i.project === dir));
        const both = (inbox: Inbox, ready: ReadyItem[]): Inbox =>
          ready.length ? { ...open(inbox), ready } : open(inbox);
        const push = () => {
          if (dir === null || allowed.has(dir)) connection.push("inbox.list", id, both(held, ready));
        };
        let ready: ReadyItem[] = [];
        let held: Inbox = { items: [] };
        const chatWatch = chats.watchInbox(dir, p.waitMs, (next) => {
          held = next;
          push();
        });
        held = chatWatch.inbox;
        const readyWatch = uat?.watch((next) => {
          const kept = mine(next);
          if (JSON.stringify(kept) === JSON.stringify(ready)) return;
          ready = kept;
          push();
        });
        ready = mine(readyWatch?.ready ?? []);
        connection.keep(id, () => {
          chatWatch.stop();
          readyWatch?.stop();
        });
        return both(held, ready);
      }
      case "inbox.asked": {
        const p = askedParams(params);
        if (!p) throw new ApiError("Expected { dir } or nothing.");
        const dir = p.dir === undefined ? null : allow(p.dir);
        connection.keep(
          id,
          chats.watchAsked(dir, (item) => {
            if (allowed.has(dir ?? item.project ?? "")) connection.push("inbox.asked", id, item);
          }),
        );
        return null;
      }
      case "needs.watch": {
        if (!needs) throw new ApiError(NEEDS_UNAVAILABLE);
        await chats.ready();
        const { needs: now, stop } = await needs((next) => connection.push("needs.list", id, next));
        connection.keep(id, stop);
        return now;
      }
      default:
        return assertNever(method);
    }
  };
}
