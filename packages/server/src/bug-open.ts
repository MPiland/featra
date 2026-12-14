/**
 * Which Done bugs are still read from CI (PR #140 re-review). A bug Done on this computer's verdict is read until CI's
 * for that commit replaces it (a pass settles it, a failure reopens it), but only while its feature can still wait on
 * it. Kept apart from the plan so evidence and planning share it.
 */
import {
  CANCELLED,
  checksWhere,
  doneWaitsOnCi,
  type GithubDetection,
  type OwnedCard,
  type ProjectConfig,
} from "@featra/work-format";
import type { CheckSettings } from "./check-settings.ts";
import type { Scan } from "./work-scan.ts";

/**
 * Whether bug `owned` is in a feature that isn't merged or Done (PR #140 re-review): only then can anything still wait
 * on it, so only then is a Done bug reopened, or read from CI at all. A project bug, or one whose feature merged (its
 * card is on the base branch then), never is. A feature whose PR merged on GitHub, before Featra records that, isn't
 * open either: GitHub says so in the read itself (`planFor`), and the bug checks remember it.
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
 * resolved): until CI gives a finished verdict on that code, while its feature is open. A commit GitHub doesn't have
 * yet, or CI not reporting yet, means only "not yet".
 */
export const doneReadFromCi = (scan: Scan, owned: Pick<OwnedCard, "card" | "owner">, ci: boolean): boolean =>
  ci && doneWaitsOnCi(owned.card, scan.collected.config) && inOpenFeature(scan, owned);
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
    /** Forgets what was found in project `dir`, closed. */
    forget: (dir: string) => found.delete(dir),
    /** Whether project `dir`'s checks run in CI, as resolved: GitHub read now. */
    inCi: async (dir: string, config: ProjectConfig) => checksWhere(config, await learn(dir)) === "ci",
    /** As `inCi`, from what was last read: a project not read yet runs in CI only when its config says so. */
    knownInCi: (dir: string, config: ProjectConfig) => {
      const detection = found.get(dir);
      return (detection ? checksWhere(config, detection) : config.checksWhere) === "ci";
    },
  };
}
