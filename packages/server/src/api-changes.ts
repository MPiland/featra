/** The Changes pane's requests (STORY-26): the list a chat's folder changed, followed, and one file's lines. */
import { changesFileParams, type ChangesMethods } from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import type { Connection } from "./api-types.ts";
import type { FolderChangesService } from "./folder-changes.ts";

export interface ChangesApiDeps {
  /** Without it both are refused. */
  folders?: Pick<FolderChangesService, "watch" | "file">;
  allowed: Pick<AllowedProjects, "has">;
  /** The chat a request's `{ id }` names, in an open project, and that project's folder; throws otherwise. */
  chat: (params: unknown) => { id: string; dir: string };
}

export function createChangesApi({ folders, allowed, chat }: ChangesApiDeps) {
  return async (
    method: keyof ChangesMethods,
    params: unknown,
    watch: number,
    connection: Connection,
  ): Promise<ChangesMethods[keyof ChangesMethods]["result"]> => {
    const { id, dir } = chat(params);
    if (!folders) throw new ApiError("Changes aren't available.");
    if (method === "changes.file") {
      const p = changesFileParams(params);
      if (!p) throw new ApiError("Expected { id, path }.");
      return folders.file(id, p.path);
    }
    const { value } = await folders.watch(
      id,
      (next) => {
        if (allowed.has(dir)) connection.push("changes.view", watch, next);
      },
      (stop) => connection.keep(watch, stop),
    );
    return value;
  };
}
