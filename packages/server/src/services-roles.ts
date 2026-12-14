import { createClaudeReader } from "./claude-reader.ts";
import { createCodexReader } from "./codex-reader.ts";
import { readKnowledge } from "./mcp-enabled.ts";
import { createRoleRegistry, rolesWithHandIn } from "./role-registry.ts";
import type { RoleFs } from "./role-fs.ts";
import { createRoleWatches } from "./role-watch.ts";
import type { ServiceOptions } from "./services-options.ts";

/**
 * The roles as the services use them: the registry Settings shows, raw, with the providers' roles and its watches;
 * the project's knowledge setting; and the roles chats start from, whose Developer ends with the hand-in rule for that
 * setting (STORY-97).
 */
export function createServiceRoles({
  roleFs,
  log,
  roleWatchFolder,
  dataDir,
}: {
  roleFs: RoleFs;
  log: ServiceOptions["log"];
  roleWatchFolder: ServiceOptions["roleWatchFolder"];
  dataDir: ServiceOptions["dataDir"];
}) {
  const roles = createRoleRegistry({
    fs: roleFs,
    readers: [createClaudeReader(roleFs), createCodexReader(roleFs)],
    log,
  });
  const roleWatches = createRoleWatches(roles, log, roleWatchFolder);
  const knowledge = readKnowledge(dataDir);
  const chatRoles = rolesWithHandIn(roles, knowledge);
  return { roles, roleWatches, knowledge, chatRoles };
}
