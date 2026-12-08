/**
 * STORY-93 AC1: with UAT off nothing changes, so New chat (`chat.roles`) doesn't offer the Tester; with UAT on it does.
 * The real chat API, role registry and UAT service over a real repository (uat-world.ts). Settings > Roles lists the
 * Tester either way (`roles.watch`, ws-roles.test.ts), so it can be edited before UAT is turned on.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BUILT_IN_ROLES, TESTER_ROLE, type Role } from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import { createChatApi } from "../src/api-chat.ts";
import type { Connection } from "../src/api.ts";
import type { ChatManager } from "../src/chat-manager.ts";
import { createRoleRegistry } from "../src/role-registry.ts";
import { uatWorld, type UatWorld } from "./uat-world.ts";

let w: UatWorld;

beforeEach(async () => {
  w = await uatWorld();
});

afterEach(async () => {
  await w.dispose();
});

/** New chat's roles for the world's project, as the socket answers `chat.roles`. */
async function newChat(): Promise<string[]> {
  const allowed = createAllowedProjects();
  allowed.set([w.repo.main]);
  const api = createChatApi({
    // `chat.roles` asks no chat anything.
    chats: {} as ChatManager,
    roles: createRoleRegistry(),
    allowed,
    allow: (dir) => dir,
    project: () => w.repo.main,
    uat: w.uat,
  });
  const roles = (await api("chat.roles", { dir: w.repo.main }, 1, {} as Connection)) as Role[];
  return roles.map((r) => r.id);
}

describe("New chat offers the Tester only while the project has UAT on", () => {
  it("leaves it out with UAT off", async () => {
    await w.start({ yaml: "" });
    expect(await newChat()).toEqual(["researcher", "analyst", "dev-lead", "developer", "qa"]);
  });

  it("offers it with UAT on", async () => {
    await w.start();
    expect(await newChat()).toEqual(["researcher", "analyst", "dev-lead", "developer", "qa", TESTER_ROLE]);
    expect(await newChat()).toEqual(BUILT_IN_ROLES.map((r) => r.id));
  });
});
