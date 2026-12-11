/** A chat's composer controls, the settings it runs with, and its title (STORY-22): the session manager's part. */
import { retitle as retitled, type ProviderId } from "@featra/work-format";
import { configureChat, controlState } from "./chat-composer.ts";
import type { ChatManager, ChatManagerDeps } from "./chat-manager-types.ts";
import type { Chat } from "./chat-state.ts";
import type { ProviderAdapter } from "./provider.ts";

export interface ChatControlDeps {
  chat: (id: string) => Chat;
  open: (id: string) => Promise<void>;
  provider: (id: ProviderId) => ProviderAdapter | undefined;
  roles: ChatManagerDeps["roles"];
  save: () => void;
  listChanged: (dir: string) => void;
}

export function chatControls(deps: ChatControlDeps): Pick<ChatManager, "controls" | "configure" | "retitle"> {
  const { chat, open, provider, roles, save, listChanged } = deps;
  return {
    async controls(id) {
      await open(id);
      const c = chat(id);
      return controlState(c, provider(c.summary.provider));
    },
    async configure(id, change) {
      const c = chat(id);
      // One change at a time: a change made while another waits on its role lookup applies after it, never under it.
      const done = c.changing.then(async () => {
        await open(id);
        const rowChanged = await configureChat(c, provider(c.summary.provider), change, (rid) =>
          roles.get(c.dir, rid, c.summary.story !== undefined),
        );
        save();
        if (rowChanged) listChanged(c.dir);
        return controlState(c, provider(c.summary.provider));
      });
      c.changing = done.catch(() => {});
      return done;
    },
    retitle(id, title, by) {
      const c = chat(id);
      const summary = retitled(c.summary, title, by);
      if (summary === c.summary) return;
      c.summary = summary;
      save();
      listChanged(c.dir);
    },
  };
}
