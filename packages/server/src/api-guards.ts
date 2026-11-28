/** The checks every request about a project goes through: it names an open project, and a card's request its card. */
import { cardParams, dirParams } from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";

export function apiGuards(allowed: AllowedProjects) {
  /** Throws unless `dir` is an open project. */
  const allow = (dir: string) => {
    if (!allowed.has(dir)) throw new ApiError("Not an open project.");
    return dir;
  };
  return {
    allow,
    /** The open project a request's `{ dir }` names. */
    project: (params: unknown): string => {
      const p = dirParams(params);
      if (!p) throw new ApiError("Expected { dir }.");
      return allow(p.dir);
    },
    /** A card's folder, an open project, and its id. */
    card: (params: unknown): [dir: string, id: string] => {
      const p = cardParams(params);
      if (!p) throw new ApiError("Expected { dir, id }.");
      return [allow(p.dir), p.id];
    },
  };
}
