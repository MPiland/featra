/**
 * The UAT run's Pass or Fail on one scenario (STORY-94, ADR 0063), split from uat-service.ts. A Fail's annotations from
 * the run's preview (STORY-96, ADR 0065) are kept for the failures message and numbered on the scenario.
 */
import {
  atUat,
  errorMessage,
  inRun,
  noteRefusal,
  resultRefusal,
  runFailed,
  runOf,
  scenariosOf,
  serializeCard,
  toIso,
  UAT_BACK_MESSAGES,
  UAT_MESSAGES,
  withUatResult,
  type UatResultAnswer,
  type UatResultParams,
  type Scenario,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { CardLane } from "./card-lane.ts";
import { countedCards } from "./counted-cards.ts";
import { commitFeature, lookAt } from "./feature-look.ts";
import type { MergeGit } from "./merge-git.ts";
import type { UatAnnotations } from "./uat-annotations.ts";
import type { UatBack } from "./uat-back.ts";
import { notAtUat } from "./uat-seen.ts";
import type { Scan } from "./work-scan.ts";

const RESULT = "UAT result";
const ACCEPTED = "UAT passed, accepted by the user";

export interface UatResultDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  lane: CardLane;
  now: () => Date;
  git: MergeGit;
  back: Pick<UatBack, "send">;
  shots: Pick<UatAnnotations, "keep" | "forget">;
}

/**
 * Whether another failure of the run going on has one of `numbers`: the run's failures go in one message that names
 * each annotation by its number, and the number is drawn into its screenshot, so none is renumbered.
 */
const numbersTaken = (scenarios: readonly Scenario[], index: number, numbers: readonly number[]): boolean =>
  inRun(scenarios).some(
    ({ scenario: s, index: i }) =>
      i !== index && s.result === "failed" && (s.annotations ?? []).some((n) => numbers.includes(n)),
  );

export function createUatResult({ scan, read = scan, lane, now, git, back, shots }: UatResultDeps) {
  /**
   * The UAT run's Pass or Fail on one scenario of feature `id` (STORY-94), written into it on the card where its branch
   * has it, and committed there where the branch is checked out (feature-look's `commitFeature`). The click that makes
   * every scenario passed records the user's Accept as well; the merge follows on its own (feature-refresh). Refused
   * when it isn't waiting at UAT, its scenarios aren't ready (a follow-up run's Tester is still picking them), or its
   * scenarios changed since the run showed them.
   *
   * A Fail's annotations are kept before the card names them, so a card never numbers one that wasn't kept; one whose
   * numbers another failure of the run has is refused. The click
   * that ends the run with failures sends them to the Dev Lead. The result stays saved when that send doesn't go: the
   * answer says why (`unsent`), and the run offers the send again (ADR 0064).
   */
  return async function result(p: UatResultParams): Promise<UatResultAnswer> {
    const { dir, id } = p;
    if (p.stop && p.result !== "failed") throw new ApiError(UAT_BACK_MESSAGES.stopOnFail);
    const tooLong = noteRefusal(p.note);
    if (tooLong) throw new ApiError(tooLong);
    const annotations = p.annotations ?? [];
    const over = await lane.exclusive(async () => {
      const fresh = await read(dir);
      const look = await lookAt(git, fresh, id);
      if (!look || !atUat(look.card, countedCards(fresh), look.config)) throw notAtUat(fresh, id);
      const why = resultRefusal(look.card);
      if (why) throw new ApiError(why);
      const numbers = annotations.map((a) => a.number);
      if (p.result === "failed" && numbersTaken(scenariosOf(look.card), p.scenario, numbers)) {
        throw new ApiError(UAT_MESSAGES.annotationsTaken);
      }
      const next = withUatResult(look.card, p.scenario, p.title, p.result, toIso(now()), p.note, numbers);
      if (!next) throw new ApiError(UAT_MESSAGES.changed);
      const at = scenariosOf(look.card)[p.scenario];
      const run = at ? runOf(at) : 0;
      if (at && p.result === "failed") await shots.keep(dir, id, run, p.title, annotations);
      const accepted = next.history.length > look.card.history.length;
      await commitFeature(git, look, serializeCard(next), `${id}: ${accepted ? ACCEPTED : RESULT}`);
      // A Pass drops the scenario's numbers from the card, and the feature accepted sends no more failures: what was
      // kept for them goes too. Forgotten once the card is saved, so a Pass that wasn't saved loses nothing.
      if (accepted) await shots.forget(dir, id).catch(() => {});
      else if (at && p.result === "passed") await shots.forget(dir, id, { run, title: p.title }).catch(() => {});
      return runFailed(scenariosOf(next));
    });
    await scan(dir).catch(() => null);
    // The run is over with failures, or the user stopped it at one: they go to the Dev Lead (STORY-95).
    if (!(over || p.stop)) return null;
    return back.send(dir, id).catch((err: unknown) => ({ unsent: errorMessage(err) }));
  };
}
