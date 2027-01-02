import {
  askedParams,
  assertNever,
  CHAT_MESSAGES,
  chatAnswerParams,
  chatApproveParams,
  chatConfigureParams,
  chatSendParams,
  chatSnapshot,
  chatStartParams,
  chatUndoParams,
  newChatRoles,
  type NeedsList,
  type ServerMethod,
  type ServerMethods,
} from "@featra/work-format";
import { ATTACHMENT_LIMITS } from "@featra/work-format/attachments";
import { isRecord } from "@featra/work-format/guards";
import type { AllowedProjects } from "./allowed-projects.ts";
import type { AgentBridge } from "./agent-bridge.ts";
import { ApiError } from "./api-error.ts";
import { chatGuard } from "./api-guards.ts";
import { readFiles, type SentFile } from "./chat-files.ts";
import { readAttachments, readImage } from "./chat-images.ts";
import type { ChatManager } from "./chat-manager.ts";
import type { AttachmentRules } from "@featra/work-format/attachment-files";
import type { ImageAttachment, ImageLimits } from "./provider.ts";
import type { RoleRegistry } from "./role-registry.ts";
import type { Connection } from "./api.ts";
import type { UatService } from "./uat-service.ts";
import { watchInbox, type InboxWatchDeps } from "./api-inbox.ts";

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
  /** Why the story's session takes no message any more (STORY-101): it is merged or cancelled. Null when it does. */
  ended?: (dir: string, id: string) => Promise<string | null>;
  /** Watches what every open project needs (STORY-66). Without it `needs.watch` is refused. */
  needs?: (listener: (needs: NeedsList) => void) => Promise<{ needs: NeedsList; stop: () => void }>;
  /**
   * The features ready to test (STORY-93), told in the Inbox beside the requests; and whether a project has UAT on, which
   * New chat offers the Tester with. Without it the Tester isn't offered.
   */
  uat?: Pick<UatService, "watch" | "watchStalled" | "on">;
  /** The finished work's knowledge to review, told in the Inbox beside the requests (STORY-99). */
  knowledge?: InboxWatchDeps["knowledge"];
  /** What merges outside Featra left to say in the Inbox (BUG-94). */
  outside?: InboxWatchDeps["outside"];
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
  ended = async () => null,
  needs,
  uat,
  knowledge,
  outside,
  images = (paths, takes) => readAttachments(undefined, paths, takes),
  image = (path) => readImage(undefined, path),
  files = (paths, rules, takes) => readFiles(undefined, paths, rules, takes),
}: ChatApiDeps) {
  /** A chat in an open project, by the `{ id }` its method was sent. */
  const named = chatGuard(chats, allow);
  const chat = (params: unknown): string => named(params).id;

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
        if (!p) throw new ApiError("Expected { id, text, annotations?, attachments?, comments? }.");
        const chatId = chat(params);
        await chats.open(chatId);
        const story = chats.info(chatId)?.storyId;
        const dir = chats.dirOf(chatId) ?? "";
        const merging = () => (story ? busy(dir, story) : null);
        const now = merging();
        if (now !== null) throw new ApiError(now);
        const sent = p.annotations ?? [];
        const shots = sent.flatMap((a) => (a.screenshot === null ? [] : [a.screenshot]));
        const takes = chats.imageLimits(chatId);
        const attached = await files(p.attachments ?? [], chats.attachmentRules(chatId), takes);
        const pictures = await images(shots, takes);
        // Asked again last: nothing waits between this and the send, so a merge that began meanwhile isn't missed.
        const ending = (story ? await ended(dir, story) : null) ?? merging();
        if (ending !== null) throw new ApiError(ending);
        chats.send(chatId, p.text, pictures, sent, attached, p.comments);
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
      case "inbox.watch":
        return watchInbox({ chats, allowed, allow, uat, knowledge, outside }, params, id, connection);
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
