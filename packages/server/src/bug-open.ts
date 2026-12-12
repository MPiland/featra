/**
 * Which Done bugs are still read from CI (PR #140 re-review). A bug Done on this computer's verdict is read until CI's
 * for that commit replaces it, and reopened when CI fails it; but only while its feature can still wait on it, and
 * never once its card says CI won't speak for the commit. Kept apart from the plan so evidence and planning share it.
 */
import {
  CANCELLED,
  checksWhere,
  ciQuiet,
  doneOnLocal,
  type GithubDetection,
  type OwnedCard,
  type ProjectConfig,
} from "@featra/work-format";
import type { CheckSettings } from "./check-settings.ts";
import type { Scan } from "./work-scan.ts";

/**
 * Whether bug `owned` is in a feature that isn't merged or Done (PR #140 re-review): only then can anything still wait
 * on it, so only then is a Done bug reopened, or read from CI at all. A project bug, or one whose feature merged (its
 * card is on the base branch then), never is.
 */
export function inOpenFeature(scan: Scan, { owner }: Pick<OwnedCard, "owner">): boolean {
  if (owner.kind !== "feature") return false;
  const { features } = scan.collected.state;
  return scan.resolution.cards.some(
    ({ card, owner: on }) =>
      card.type === "feature" &&
      on.kind === "feature" &&
      on.branch === owner.branch &&
      card.status !== "done" &&
      card.status !== CANCELLED &&
      !features[card.id]?.merged,
  );
}

/**
 * Whether bug `owned`, Done on this computer's verdict, is still read from CI (`ci`: its project's checks run there, as
 * resolved). Not once its card says CI won't speak for the commit, unless the user `asked` (Run checks).
 */
export const doneReadFromCi = (
  scan: Scan,
  owned: Pick<OwnedCard, "card" | "owner">,
  ci: boolean,
  asked = false,
): boolean =>
  ci && doneOnLocal(owned.card, scan.collected.config) && (asked || !ciQuiet(owned.card)) && inOpenFeature(scan, owned);

/** Where each project's checks run, as resolved from its config and what Featra last found about GitHub there. */
export function checksPlaces(settings: Pick<CheckSettings, "github">) {
  const found = new Map<string, GithubDetection>();
  /** What Featra finds about GitHub in project `dir` now, kept for `knownInCi`. */
  const learn = async (dir: string) => {
    const detection = await settings.github(dir);
    found.set(dir, detection);
    return detection;
  };
  return {
    learn,
    /** Whether project `dir`'s checks run in CI, as resolved: GitHub read now. */
    inCi: async (dir: string, config: ProjectConfig) => checksWhere(config, await learn(dir)) === "ci",
    /** As `inCi`, from what was last read: a project not read yet runs in CI only when its config says so. */
    knownInCi: (dir: string, config: ProjectConfig) => {
      const detection = found.get(dir);
      return (detection ? checksWhere(config, detection) : config.checksWhere) === "ci";
    },
  };
}
